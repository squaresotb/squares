// Reads from the board contract. Everything the site shows comes from here, straight from a node.
import { type Address, type Hex, createPublicClient, fallback, http } from "viem";
import { base } from "viem/chains";
import { boardAbi, erc20Abi } from "./abi";
import { deployment } from "./deployment";

// Reads made together go out as one multicall. If the first node fails, the next one is asked.
export const client = createPublicClient({
  chain: base,
  transport: fallback([deployment.rpc, ...(deployment.rpcFallback ?? [])].map((url) => http(url, { batch: { batchSize: 40 } }))),
  batch: { multicall: { batchSize: 32_768 } },
});

// The nodes that serve history, in the order they are tried. Their requests go out one by one, never batched: a node
// answers a batch of them far more slowly.
const sources = (deployment.history ?? [{ rpc: deployment.rpc, window: 50_000 }]).map((s) => ({
  window: BigInt(s.window),
  // How many requests are out at once. A first visit late in a board's week covers a hundred windows or more.
  together: s.together ?? 8,
  client: createPublicClient({ chain: base, transport: http(s.rpc) }),
}));

const NOBODY = "0x0000000000000000000000000000000000000000";

export interface SquareState {
  /** Lower case, or null for a square nobody has bid on. */
  holder: string | null;
  price: bigint;
}

export type GameState = "pending" | "settled" | "voided";
const GAME_STATES: GameState[] = ["pending", "settled", "voided"];

export interface BoardState {
  squares: SquareState[];
  pot: bigint;
  /** Unsold payouts waiting for the next payout. */
  carry: bigint;
  nextGame: number;
  games: { state: GameState; winners: number[] }[];
  /** The block these numbers were read at. */
  block: bigint;
}

export async function loadBoard(address: Address, gameCount: number): Promise<BoardState> {
  const block = await client.getBlockNumber();
  const at = { address, abi: boardAbi, blockNumber: block } as const;
  const idx = Array.from({ length: gameCount }, (_, i) => BigInt(i));
  const [squares, pot, carry, nextGame, states, winners] = await Promise.all([
    client.readContract({ ...at, functionName: "squares" }),
    client.readContract({ ...at, functionName: "pot" }),
    client.readContract({ ...at, functionName: "carry" }),
    client.readContract({ ...at, functionName: "nextGame" }),
    Promise.all(idx.map((i) => client.readContract({ ...at, functionName: "state", args: [i] }))),
    Promise.all(idx.map((i) => client.readContract({ ...at, functionName: "winners", args: [i] }))),
  ]);
  return {
    // The type of a 100-item array is too long for the ABI's types to spell out.
    squares: (squares as readonly { holder: Address; price: bigint }[]).map((s) => ({ holder: s.holder === NOBODY ? null : s.holder.toLowerCase(), price: s.price })),
    pot,
    carry,
    nextGame: Number(nextGame),
    games: idx.map((_, i) => ({ state: GAME_STATES[states[i]] ?? "pending", winners: [...winners[i]] })),
    block,
  };
}

export interface Money {
  /** Held for this wallet by the board: refunds from being outbid, and payouts that could not be sent. */
  balance: bigint;
  /** USDC in the wallet. */
  usdc: bigint;
  /** How much USDC the board may take from the wallet. */
  allowance: bigint;
  /** For network fees. */
  eth: bigint;
}

/** The wallet's money. Before a board is deployed there is no board balance or allowance to read. */
export async function loadMoney(account: Address, address: Address | null): Promise<Money> {
  const [balance, usdc, allowance, eth] = await Promise.all([
    address ? client.readContract({ address, abi: boardAbi, functionName: "balanceOf", args: [account] }) : 0n,
    client.readContract({ address: deployment.usdc, abi: erc20Abi, functionName: "balanceOf", args: [account] }),
    address ? client.readContract({ address: deployment.usdc, abi: erc20Abi, functionName: "allowance", args: [account, address] }) : 0n,
    client.getBalance({ address: account }),
  ]);
  return { balance, usdc, allowance, eth };
}

/** One thing that happened on the board, from its event log. */
export type Item = { tx: Hex; block: bigint; index: number } & (
  | { kind: "bid"; square: number; who: string; price: bigint; outbid: string | null }
  | { kind: "settled"; game: number; home: number[]; away: number[]; squares: number[] }
  | { kind: "paid"; game: number; payout: number; square: number; who: string; amount: bigint; credited: boolean }
  | { kind: "rolled"; game: number; payout: number; square: number; amount: bigint }
  | { kind: "voided"; game: number; amount: bigint }
);


/** The board's raw events from one node, in windows of the size it takes. */
async function readEvents({ client: node, window, together }: (typeof sources)[number], address: Address, from: bigint, to: bigint) {
  const starts: bigint[] = [];
  for (let start = from; start <= to; start += window) starts.push(start);
  let next = 0;
  const parts = await Promise.all(
    Array.from({ length: Math.min(together, starts.length) }, async () => {
      const mine = [];
      while (next < starts.length) {
        const start = starts[next++];
        const end = start + window - 1n < to ? start + window - 1n : to;
        mine.push(...(await node.getContractEvents({ address, abi: boardAbi, fromBlock: start, toBlock: end })));
      }
      return mine;
    }),
  );
  return parts.flat();
}

/** The board's events from block `from` to block `to`, oldest first. If a node fails, the next one is asked for all of it. */
export async function loadHistory(address: Address, from: bigint, to: bigint): Promise<Item[]> {
  const out: Item[] = [];
  let found: Awaited<ReturnType<typeof readEvents>> | null = null;
  let failure: unknown;
  for (const source of sources) {
    try {
      found = await readEvents(source, address, from, to);
      break;
    } catch (e) {
      failure = e;
    }
  }
  if (!found) throw failure;
  {
    for (const l of found) {
      const at = { tx: l.transactionHash, block: l.blockNumber, index: l.logIndex };
      if (l.eventName === "Bid") {
        out.push({ ...at, kind: "bid", square: l.args.square!, who: l.args.bidder!.toLowerCase(), price: l.args.price!, outbid: l.args.outbid === NOBODY ? null : l.args.outbid!.toLowerCase() });
      } else if (l.eventName === "Settled") {
        out.push({ ...at, kind: "settled", game: Number(l.args.game), home: [...l.args.home!], away: [...l.args.away!], squares: [...l.args.squares!] });
      } else if (l.eventName === "Paid") {
        out.push({ ...at, kind: "paid", game: Number(l.args.game), payout: l.args.payout!, square: l.args.square!, who: l.args.to!.toLowerCase(), amount: l.args.amount!, credited: l.args.credited! });
      } else if (l.eventName === "RolledOver") {
        out.push({ ...at, kind: "rolled", game: Number(l.args.game), payout: l.args.payout!, square: l.args.square!, amount: l.args.carry! });
      } else if (l.eventName === "Voided") {
        out.push({ ...at, kind: "voided", game: Number(l.args.game), amount: l.args.refunded! });
      }
    }
  }
  return out.sort((x, y) => (x.block === y.block ? x.index - y.index : x.block < y.block ? -1 : 1));
}
