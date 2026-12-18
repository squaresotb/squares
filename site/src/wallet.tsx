// Wallet connection. Two kinds of wallet work the same way everywhere on the site:
// - A wallet the visitor already has (a browser extension or a wallet app's browser). These announce themselves
//   through EIP-6963; window.ethereum is the fallback for older ones.
// - Coinbase Wallet (called Base Account until late 2026, and "passkey" in this code), the smart wallet Coinbase runs
//   at keys.coinbase.com. A new visitor makes one with an email and a one-time code and can add a passkey later;
//   older ones sign in with their passkey. The same wallet works on any device and site, and money can be
//   added to it from a Coinbase account or a card. Its code loads, and Coinbase is contacted, only when the visitor
//   chooses it. The site sponsors nothing: every wallet pays its own network fees.
// The site never holds a key and never sends a transaction for anyone.
import { step } from "./track";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { chain } from "./chain";

export interface Provider {
  request: (args: { method: string; params?: unknown }) => Promise<unknown>;
  on?: (event: string, fn: (...args: never[]) => void) => void;
  removeListener?: (event: string, fn: (...args: never[]) => void) => void;
}

export interface WalletInfo {
  uuid: string;
  name: string;
  icon: string;
  /** The wallet's provider, or a function that loads it the first time it is needed. */
  provider: Provider | (() => Promise<Provider>);
}

export interface WalletState {
  wallets: WalletInfo[];
  account: string | null;
  walletName: string | null;
  wrongChain: boolean;
  provider: Provider | null;
  /** Whether the header's wallet panel is open. A page that needs a wallet opens it. */
  panel: boolean;
  setPanel: (open: boolean) => void;
  connect: (w: WalletInfo) => Promise<void>;
  disconnect: () => void;
  switchChain: () => Promise<void>;
}

export const PASSKEY = "passkey";
export const PASSKEY_NAME = "Coinbase Wallet";
/** Raised when a returning visitor should be asked to connect again. */
export const TERMS_VERSION = 1;
// The wallet connected last time and the version it was connected under. Kept in this browser only.
const LAST = "sotb.wallet";

export const short = (a: string): string => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** Adds a wallet to the list unless it is already there. The passkey wallet stays first. */
export function withWallet(list: WalletInfo[], w: WalletInfo): WalletInfo[] {
  if (list.some((x) => x.uuid === w.uuid)) return list;
  return w.uuid === PASSKEY ? [w, ...list] : [...list, w];
}

/** The wallet connected last time, if that was under the current version. */
export function lastWallet(raw: string | null): string | null {
  try {
    const saved = JSON.parse(raw ?? "null") as { wallet?: unknown; terms?: unknown } | null;
    const name = saved && saved.terms === TERMS_VERSION && typeof saved.wallet === "string" ? saved.wallet : null;
    // The name this wallet was saved under before it was renamed.
    return name === "Passkey wallet" ? PASSKEY_NAME : name;
  } catch {
    return null;
  }
}

let passkeyProvider: Promise<Provider> | null = null;
/** The passkey wallet, loaded on first use. Coinbase's usage reporting is off: the site has no third-party analytics. */
export const passkeyWallet = (): WalletInfo => ({
  uuid: PASSKEY,
  name: PASSKEY_NAME,
  icon: "",
  provider: () =>
    (passkeyProvider ??= import("@base-org/account").then(
      ({ createBaseAccountSDK }) => createBaseAccountSDK({ appName: "Squares on the Block", appChainIds: [chain.id], preference: { telemetry: false } }).getProvider() as unknown as Provider,
    )),
});

const resolve = (w: WalletInfo): Promise<Provider> => (typeof w.provider === "function" ? w.provider() : Promise.resolve(w.provider));

function store(value: string | null) {
  try {
    if (value === null) localStorage.removeItem(LAST);
    else localStorage.setItem(LAST, value);
  } catch {
    /* storage can be unavailable; the wallet still works for this visit */
  }
}

const Ctx = createContext<WalletState | null>(null);

export function WalletProvider({ children }: { children: ReactNode }) {
  const [wallets, setWallets] = useState<WalletInfo[]>(() => [passkeyWallet()]);
  const [active, setActive] = useState<{ info: WalletInfo; provider: Provider } | null>(null);
  const [account, setAccount] = useState<string | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [panel, setPanel] = useState(false);

  useEffect(() => {
    const onAnnounce = (e: Event) => {
      const { info, provider } = (e as CustomEvent<{ info: Omit<WalletInfo, "provider">; provider: Provider }>).detail;
      setWallets((ws) => withWallet(ws, { ...info, provider }));
    };
    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    const t = setTimeout(() => {
      const eth = (window as unknown as { ethereum?: Provider }).ethereum;
      setWallets((ws) => (!eth || ws.some((w) => w.uuid !== PASSKEY) ? ws : withWallet(ws, { uuid: "injected", name: "Browser wallet", icon: "", provider: eth })));
    }, 400);
    return () => {
      window.removeEventListener("eip6963:announceProvider", onAnnounce);
      clearTimeout(t);
    };
  }, []);

  const attach = useCallback(async (w: WalletInfo, ask: boolean) => {
    const provider = await resolve(w);
    const accounts = (await provider.request({ method: ask ? "eth_requestAccounts" : "eth_accounts" })) as string[];
    if (!accounts.length) return false;
    setActive({ info: w, provider });
    setAccount(accounts[0]);
    setChainId(Number(await provider.request({ method: "eth_chainId" })));
    store(JSON.stringify({ wallet: w.name, terms: TERMS_VERSION }));
    return true;
  }, []);

  // A returning visitor stays connected: reconnect quietly to the wallet used last time, if it still approves this
  // site. A browser wallet answers without a prompt; the passkey wallet's code loads only for someone who used it.
  useEffect(() => {
    if (active) return;
    let last: string | null = null;
    try {
      last = lastWallet(localStorage.getItem(LAST));
    } catch {
      /* ignore */
    }
    const w = wallets.find((x) => x.name === last);
    if (w) attach(w, false).catch(() => {});
  }, [wallets, active, attach]);

  useEffect(() => {
    if (!active) return;
    const p = active.provider;
    const onAccounts = (a: string[]) => setAccount(a[0] ?? null);
    const onChain = (id: string) => setChainId(Number(id));
    p.on?.("accountsChanged", onAccounts as never);
    p.on?.("chainChanged", onChain as never);
    return () => {
      p.removeListener?.("accountsChanged", onAccounts as never);
      p.removeListener?.("chainChanged", onChain as never);
    };
  }, [active]);

  const switchChain = useCallback(async () => {
    if (!active) return;
    const p = active.provider;
    try {
      await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chain.hex }] });
    } catch (err) {
      if ((err as { code?: number }).code !== 4902) throw err;
      await p.request({
        method: "wallet_addEthereumChain",
        params: [{ chainId: chain.hex, chainName: chain.walletName, nativeCurrency: chain.nativeCurrency, rpcUrls: chain.rpcUrls, blockExplorerUrls: [chain.explorer] }],
      });
    }
    setChainId(Number(await p.request({ method: "eth_chainId" })));
  }, [active]);

  const value: WalletState = {
    wallets,
    account,
    walletName: account && active ? active.info.name : null,
    wrongChain: !!account && chainId !== chain.id,
    provider: account && active ? active.provider : null,
    panel,
    setPanel,
    connect: async (w) => {
      await attach(w, true);
      step("connect");
    },
    disconnect: () => {
      const p = active?.provider;
      setActive(null);
      setAccount(null);
      store(null);
      // Tell the wallet too, where it supports that, so it forgets this site.
      p?.request({ method: "wallet_revokePermissions", params: [{ eth_accounts: {} }] }).catch(() => {});
    },
    switchChain,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet(): WalletState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWallet outside WalletProvider");
  return v;
}
