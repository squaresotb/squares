// Deploys a board to a test chain on this machine and points a "localchain" build of the site at it.
//
// The chain is a private copy of Base, so USDC and the sanctions list are the real contracts with their real
// state, and nothing done here leaves this machine.
//
//   1. anvil --fork-url https://base-rpc.publicnode.com     (leave it running)
//   2. npm run local -- [seconds until bidding closes, default 3600] [seed]
//   3. npm run dev -- --mode localchain
//
// With "seed" the two test wallets also place some bids. They are anvil's own well-known wallets; each gets
// 10,000 USDC on the test chain.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createTestClient, createWalletClient, encodeAbiParameters, http, keccak256, parseAbi, publicActions, toHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { TEST_WALLETS } from "./local-wallets.ts";

const RPC = "http://127.0.0.1:8545";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const DEPLOYER_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function approve(address, uint256) returns (bool)"]);
const boardAbi = parseAbi(["function bid(uint8 square, uint256 price)", "function pot() view returns (uint256)", "function balanceOf(address) view returns (uint256)"]);

const closeIn = Number(process.argv[2] ?? 3600);
const seed = process.argv.includes("seed");
const chain = createTestClient({ chain: base, mode: "anvil", transport: http(RPC) }).extend(publicActions);

// Give the test wallets USDC by writing their balances (slot 9 of the token's storage).
for (const w of TEST_WALLETS) {
  const slot = keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [w.address, 9n]));
  await chain.setStorageAt({ address: USDC, index: slot, value: toHex(10_000n * 10n ** 6n, { size: 32 }) });
  const balance = await chain.readContract({ address: USDC, abi: erc20, functionName: "balanceOf", args: [w.address] });
  if (balance !== 10_000n * 10n ** 6n) throw new Error("could not set a test USDC balance; the token's storage layout may have changed");
}

// The Christmas board's games, moved so that bidding closes `closeIn` seconds from now and the games follow.
const real = JSON.parse(readFileSync("../boards/xmas26.json", "utf8")) as { name: string; biddingCloses: number; resultWait: number; games: { kickoff: number }[] };
const block = await chain.getBlock();
const shift = Number(block.timestamp) + closeIn - real.biddingCloses;
const cfg = { ...real, biddingOpens: Number(block.timestamp) - 60, biddingCloses: real.biddingCloses + shift, games: real.games.map((g) => ({ ...g, kickoff: g.kickoff + shift })) };
writeFileSync("../boards/local.json", `${JSON.stringify(cfg, null, 1)}\n`);

execFileSync("forge", ["script", "script/Deploy.s.sol", "--rpc-url", RPC, "--broadcast", "--private-key", DEPLOYER_KEY], {
  cwd: "..",
  env: { ...process.env, BOARD: "boards/local.json" },
  stdio: ["ignore", "ignore", "inherit"],
});
const run = JSON.parse(readFileSync("../broadcast/Deploy.s.sol/8453/run-latest.json", "utf8")) as {
  transactions: { contractName: string; contractAddress: `0x${string}` }[];
  receipts: { contractAddress: string | null; blockNumber: string }[];
};
const made = run.transactions.find((t) => t.contractName === "Board");
if (!made) throw new Error("the deployment did not create a board");
const receipt = run.receipts.find((r) => r.contractAddress?.toLowerCase() === made.contractAddress.toLowerCase());
const deployment = {
  rpc: RPC,
  usdc: USDC,
  boards: { xmas26: { board: made.contractAddress, deployBlock: Number(receipt?.blockNumber ?? block.number), opens: cfg.biddingOpens, closes: cfg.biddingCloses, kickoffs: cfg.games.map((g) => g.kickoff) } },
};
writeFileSync("src/deployments/local.json", `${JSON.stringify(deployment, null, 2)}\n`);
console.log(`Board ${made.contractAddress}. Bidding closes at ${new Date(cfg.biddingCloses * 1000).toISOString()} (in ${closeIn} seconds).`);

if (seed) {
  // [wallet, square, dollars]: wallet 0 is the site's test wallet.
  const bids: [number, number, number][] = [[1, 70, 30], [0, 70, 34], [1, 7, 31], [0, 34, 9], [1, 33, 12], [1, 3, 14], [0, 47, 11], [1, 77, 16], [0, 13, 4], [1, 40, 10], [1, 4, 9], [0, 0, 18], [1, 0, 19], [1, 30, 13], [1, 73, 12], [1, 37, 12], [1, 14, 5], [1, 41, 6], [1, 60, 5], [1, 6, 4], [1, 10, 6], [1, 1, 2], [1, 62, 1]];
  for (const [w, square, dollars] of bids) {
    const account = privateKeyToAccount(TEST_WALLETS[w].key);
    const wallet = createWalletClient({ account, chain: base, transport: http(RPC) });
    await chain.waitForTransactionReceipt({ hash: await wallet.writeContract({ address: USDC, abi: erc20, functionName: "approve", args: [made.contractAddress, BigInt(dollars) * 10n ** 6n] }) });
    await chain.waitForTransactionReceipt({ hash: await wallet.writeContract({ address: made.contractAddress, abi: boardAbi, functionName: "bid", args: [square, BigInt(dollars) * 10n ** 6n] }) });
  }
  const pot = await chain.readContract({ address: made.contractAddress, abi: boardAbi, functionName: "pot" });
  const held = await chain.readContract({ address: made.contractAddress, abi: boardAbi, functionName: "balanceOf", args: [TEST_WALLETS[1].address] });
  const [inBoard, w0, w1] = await Promise.all([made.contractAddress, TEST_WALLETS[0].address, TEST_WALLETS[1].address].map((a) => chain.readContract({ address: USDC, abi: erc20, functionName: "balanceOf", args: [a] })));
  if (held !== 0n || inBoard !== pot || w0 + w1 + pot !== 20_000n * 10n ** 6n) throw new Error("the board holds something other than the pot, or an outbid bid was not sent back");
  console.log(`Seeded ${bids.length} bids. Pot $${Number(pot) / 1e6}; the board holds exactly the pot and the outbid money is back in its wallet.`);
}
console.log("Wrote src/deployments/local.json");
