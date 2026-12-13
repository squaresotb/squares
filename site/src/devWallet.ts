// A test wallet for the local test chain (scripts/local.ts). It is loaded only by a build in "localchain" mode and never
// reaches the real site. It signs with one of anvil's well-known keys and approves everything without asking.
import { type Hex, createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { TEST_WALLETS } from "../scripts/local-wallets.ts";
import { chain } from "./chain";
import { deployment } from "./deployment";
import type { Provider } from "./wallet";

export function announceTestWallet(): void {
  const account = privateKeyToAccount(TEST_WALLETS[0].key);
  const wallet = createWalletClient({ account, chain: base, transport: http(deployment.rpc) });
  const provider: Provider = {
    request: async ({ method, params }) => {
      switch (method) {
        case "eth_requestAccounts":
        case "eth_accounts":
          return [account.address];
        case "eth_chainId":
          return chain.hex;
        case "wallet_switchEthereumChain":
        case "wallet_revokePermissions":
          return null;
        case "eth_sendTransaction": {
          const [tx] = params as [{ to: Hex; data?: Hex; value?: Hex }];
          return wallet.sendTransaction({ to: tx.to, data: tx.data, value: tx.value ? BigInt(tx.value) : undefined });
        }
        default:
          return wallet.request({ method, params } as never);
      }
    },
  };
  const announce = () =>
    window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: { info: { uuid: "local-test", name: "Test wallet", icon: "", rdns: "local.test" }, provider } }));
  window.addEventListener("eip6963:requestProvider", announce);
  announce();
}
