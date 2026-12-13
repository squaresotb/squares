// The transactions a visitor sends: a bid, and taking out money the board could not send. The visitor's own wallet sends each one and
// pays its network fee; the site only builds them.
import { type Address, createWalletClient, custom, encodeFunctionData } from "viem";
import { base } from "viem/chains";
import { boardAbi, erc20Abi } from "./abi";
import { type Money, client } from "./data";
import { deployment } from "./deployment";
import type { Provider } from "./wallet";

export type Step = "approve" | "send" | "wait";

export interface Sender {
  provider: Provider;
  account: Address;
  /** True for a wallet that can approve and bid in one confirmation (the passkey wallet). */
  batch: boolean;
}

const walletFor = (s: Sender) => createWalletClient({ account: s.account, chain: base, transport: custom(s.provider as never) });

/**
 * Bids `price` on a square. The board takes `fromWallet` from the wallet (the price, or the difference when raising
 * a bid), which approves that amount first if it has to.
 */
export async function placeBid(s: Sender, board: Address, square: number, price: bigint, fromWallet: bigint, money: Money, onStep: (step: Step) => void): Promise<void> {
  const wallet = walletFor(s);
  const approved = money.allowance >= fromWallet;
  const args = [square, price] as const;
  if (s.batch) {
    onStep("send");
    const { id } = await wallet.sendCalls({
      forceAtomic: true,
      calls: [
        ...(approved ? [] : [{ to: deployment.usdc, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [board, fromWallet] }) }]),
        { to: board, data: encodeFunctionData({ abi: boardAbi, functionName: "bid", args }) },
      ],
    });
    onStep("wait");
    const status = await wallet.waitForCallsStatus({ id, timeout: 120_000 });
    if (status.status !== "success") throw new Error("The transaction did not go through.");
    return;
  }
  if (!approved) {
    onStep("approve");
    const hash = await wallet.writeContract({ address: deployment.usdc, abi: erc20Abi, functionName: "approve", args: [board, fromWallet] });
    await client.waitForTransactionReceipt({ hash });
  }
  onStep("send");
  // Simulating first turns a refusal by the contract into an error before the wallet opens.
  const { request } = await client.simulateContract({ account: s.account, address: board, abi: boardAbi, functionName: "bid", args });
  const hash = await wallet.writeContract(request);
  onStep("wait");
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error("The transaction did not go through.");
}

/** Takes out `amount` the board is holding for the wallet because it could not be sent. */
export async function withdraw(s: Sender, board: Address, amount: bigint, onStep: (step: Step) => void): Promise<void> {
  onStep("send");
  const { request } = await client.simulateContract({ account: s.account, address: board, abi: boardAbi, functionName: "withdraw", args: [amount] });
  const hash = await walletFor(s).writeContract(request);
  onStep("wait");
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error("The transaction did not go through.");
}

/** What to tell the visitor when a transaction fails. Null when they closed the wallet's prompt themselves. */
export function failureText(err: unknown): string | null {
  const e = err as { code?: number; shortMessage?: string; message?: string; details?: string; cause?: { message?: string } } | null;
  const all = `${e?.shortMessage ?? e?.message ?? String(err)} ${e?.details ?? ""} ${e?.cause?.message ?? ""}`;
  if (e?.code === 4001 || /user rejected|user denied|rejected the request/i.test(all)) return null;
  if (/BiddingNotOpen/.test(all)) return "Bidding hasn't opened yet.";
  if (/BiddingClosed/.test(all)) return "Bidding has closed.";
  if (/BadAmount/.test(all)) return "Someone bid higher first. Check the new price.";
  if (/Sanctioned/.test(all)) return "This wallet can't bid.";
  if (/Insufficient/.test(all)) return "That is more than your balance on the board.";
  if (/insufficient funds|gas required exceeds/i.test(all)) return "This wallet can't pay the network fee. Add a little more USDC, or a little ETH, on Base.";
  if (/transfer amount exceeds (balance|allowance)/i.test(all)) return "This wallet doesn't have enough USDC on Base.";
  return "That didn't go through. Try again.";
}
