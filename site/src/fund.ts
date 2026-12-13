/** Where a passkey wallet can buy USDC and ETH on Base. The site sells nothing: this is the wallet's own page, run by Coinbase. */
export const PASSKEY_BUY = "https://wallet.coinbase.com/coins";

/**
 * Opens the passkey wallet's page in a small window over the site, the way the wallet's own prompts open, so the
 * board stays in view behind it. As a link's click handler, pass the event: where a window can't be opened (a
 * blocked popup, most phones) the link itself still opens the page in a new tab. From a button, pass nothing.
 */
export function openPasskeyBuy(e?: { preventDefault: () => void }): void {
  const w = 440;
  const h = 760;
  const left = Math.max(0, window.screenX + (window.outerWidth - w) / 2);
  const top = Math.max(0, window.screenY + (window.outerHeight - h) / 2);
  const win = window.open(PASSKEY_BUY, "sotb-passkey-wallet", `popup,width=${w},height=${h},left=${left},top=${top}`);
  if (!win) {
    if (!e) window.open(PASSKEY_BUY, "_blank", "noopener");
    return;
  }
  // The page it opens gets no handle on this one.
  win.opener = null;
  e?.preventDefault();
}
