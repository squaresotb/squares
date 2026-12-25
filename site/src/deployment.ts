// Where the contracts are. `base.json` is the real deployment; a build in "localchain" mode reads `local.json`,
// which scripts/local.ts writes for a test chain on this machine.
import base from "./deployments/base.json";

type Address = `0x${string}`;

export interface BoardAddress {
  board: Address;
  /** The block the board was deployed in: where the bid history starts. */
  deployBlock: number;
  /** Set once a board is finished: the block of its last payout, so its history is read once and no further. */
  endBlock?: number;
  /** Set only on a test chain, where the board's times are moved: when bidding closes and each kickoff. */
  opens?: number;
  closes?: number;
  kickoffs?: number[];
}

export interface Deployment {
  /** The node the site reads from. */
  rpc: string;
  /** Other nodes, tried in order when the first one fails. */
  rpcFallback?: string[];
  /**
   * Nodes that can serve the bid history, tried in order, each with the most blocks it takes in one request. Few free
   * nodes serve history in useful sizes, so these are listed apart. `together` is how many requests the node takes at
   * once before it starts refusing them (8 if not given). Without the list, `rpc` is asked 50,000 blocks at a time.
   */
  history?: { rpc: string; window: number; together?: number }[];
  usdc: Address;
  /** Deployed boards by the name of their config file in boards/ (such as "xmas26"). */
  boards: Record<string, BoardAddress>;
}

const local = import.meta.glob<Deployment>("./deployments/local.json", { eager: true, import: "default" });

export const deployment: Deployment =
  (import.meta.env.MODE === "localchain" ? Object.values(local)[0] : undefined) ?? (base as unknown as Deployment);
