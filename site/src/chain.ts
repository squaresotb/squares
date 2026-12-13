/** The network the contests run on: Base (chain 8453). Money is USDC there; network fees are paid in ETH. */
export const chain = {
  id: 8453,
  hex: "0x2105",
  name: "Base",
  /** The network's registered name, which a wallet expects when it is asked to add the network. */
  walletName: "Base",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: ["https://mainnet.base.org"],
  explorer: "https://basescan.org",
  /** Sourcify's page for a contract on Base: its published source, checked against the deployed code. */
  sources: "https://repo.sourcify.dev/8453",
} as const;
