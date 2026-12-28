import { useEffect, useRef, useState } from "react";
import { chain } from "./chain";
import type { Money } from "./data";
import { PASSKEY_BUY, openPasskeyBuy } from "./fund";
import { usd } from "./squares";
import { PASSKEY, PASSKEY_NAME, short, useWallet, type WalletInfo } from "./wallet";

/** The header's wallet button: sign in with an email (Coinbase Wallet) or connect a wallet the visitor already has; then the address. */
export function WalletButton({ money }: { money: Money | null }) {
  const { wallets, account, walletName, wrongChain, connect, disconnect, switchChain, panel: open, setPanel: setOpen } = useWallet();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open, setOpen]);

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key);
    setError(null);
    try {
      await fn();
      setOpen(false);
    } catch (err) {
      // 4001: the visitor closed the wallet's prompt. That isn't an error worth showing.
      if ((err as { code?: number }).code !== 4001) setError("That didn't go through. Try again.");
    } finally {
      setBusy(null);
    }
  }
  const pick = (w: WalletInfo) => run(w.uuid, () => connect(w));
  const others = wallets.filter((w) => w.uuid !== PASSKEY);
  const passkey = wallets.find((w) => w.uuid === PASSKEY);

  return (
    <div className="wallet-wrap" ref={root}>
      <button type="button" className={wrongChain ? "wallet warn" : "wallet"} aria-expanded={open} aria-controls="wallet-panel" onClick={() => setOpen(!open)}>
        {account ? `${short(account)}${money ? ` · ${usd(money.usdc)}` : ""}` : "Sign in"}
      </button>
      {open && (
        <div id="wallet-panel" className="wallet-panel">
          {account ? (
            <>
              <p className="label">{walletName}</p>
              <p className="wallet-address">{account}</p>
              {wrongChain && (
                <button type="button" className="btn line" disabled={!!busy} onClick={() => run("switch", switchChain)}>
                  Switch to {chain.name}
                </button>
              )}
              {!wrongChain && (
                <>
                  {money && (
                    <p className="small">
                      {usd(money.usdc)} USDC in this wallet.
                    </p>
                  )}
                  <p className="small muted">
                    {walletName === PASSKEY_NAME ? (
                      <>
                        Buy USDC or ETH on {chain.name} at{" "}
                        <a href={PASSKEY_BUY} target="_blank" rel="noreferrer" onClick={openPasskeyBuy}>
                          wallet.coinbase.com
                        </a>
                        , or send it to this address from any exchange.
                      </>
                    ) : (
                      <>Send USDC or ETH on {chain.name} to this address from any exchange or wallet.</>
                    )}
                  </p>
                  <button type="button" className="link small" onClick={() => void navigator.clipboard.writeText(account).then(() => setCopied(true), () => {})}>
                    {copied ? "Copied" : "Copy address"}
                  </button>
                </>
              )}
              <a className="small" href={`${chain.explorer}/address/${account}`} target="_blank" rel="noreferrer">
                See it on Basescan
              </a>
              <button
                type="button"
                className="btn line"
                onClick={() => {
                  disconnect();
                  setOpen(false);
                }}
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              {passkey && (
                <>
                  <p className="label">With an email</p>
                  <button type="button" className="wallet-choice" disabled={!!busy} onClick={() => pick(passkey)}>
                    <b>{busy === PASSKEY ? "Opening…" : PASSKEY_NAME}</b>
                    <span>Sign in or sign up with an email. No app to install.</span>
                  </button>
                </>
              )}
              <p className="label">Already have a wallet?</p>
              {others.length ? (
                others.map((w) => (
                  <button key={w.uuid} type="button" className="wallet-choice" disabled={!!busy} onClick={() => pick(w)}>
                    <b>
                      {w.icon && <img src={w.icon} alt="" width="22" height="22" />}
                      {busy === w.uuid ? "Opening…" : w.name}
                    </b>
                  </button>
                ))
              ) : (
                <p className="small muted">None found in this browser.</p>
              )}
            </>
          )}
          {error && (
            <p role="status" className="error small">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
