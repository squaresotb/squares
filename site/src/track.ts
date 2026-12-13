/**
 * The site's own visit counting: tells the site's Worker which page was opened, nothing more. No cookies, and nothing
 * about the visitor is sent: never a wallet address. The first page of a visit also says which site linked here (its
 * domain only); the Worker adds device type and country and keeps only totals (worker/count.ts). Connecting a wallet
 * and placing a bid are counted as plain totals (step()).
 *
 * The site's owner can leave their own browsers out: opening any page with ?count=off remembers that in this browser
 * (localStorage, never sent anywhere), and ?count=on undoes it. Local development never counts.
 */
const isLocal = typeof location === "undefined" || location.hostname === "localhost" || location.hostname === "127.0.0.1";

let landed = false;

const OFF = "squares.noCount";
function initOff(): boolean {
  if (isLocal) return true;
  try {
    const q = new URLSearchParams(location.search);
    const c = q.get("count");
    if (c === "off") localStorage.setItem(OFF, "1");
    if (c === "on") localStorage.removeItem(OFF);
    if (c) {
      q.delete("count");
      history.replaceState(history.state, "", location.pathname + (q.size ? `?${q}` : "") + location.hash);
    }
    return localStorage.getItem(OFF) === "1";
  } catch {
    return false;
  }
}
const notCounted = initOff();

function send(body: Record<string, string | boolean>) {
  if (notCounted) return;
  const data = JSON.stringify(body);
  if (!navigator.sendBeacon?.("/api/hit", new Blob([data], { type: "application/json" }))) {
    fetch("/api/hit", { method: "POST", body: data, keepalive: true }).catch(() => {});
  }
}

/** The referring site's domain, when it's another site. */
function referrer(): string | undefined {
  try {
    const host = new URL(document.referrer).hostname.toLowerCase().replace(/^(www|m|l|lm)\./, "");
    return host && host !== location.hostname.replace(/^www\./, "") ? host : undefined;
  } catch {
    return undefined;
  }
}

let current = "";

/** A page was opened. */
export function track(page: string) {
  if (page === current) return;
  current = page;
  try {
    const body: Record<string, string | boolean> = { v: page };
    if (!landed) {
      landed = true;
      body.land = true;
      const r = referrer();
      if (r) body.r = r;
    }
    send(body);
  } catch {
    /* counting never gets in the way */
  }
}

/** A wallet was connected with a click, or a bid went through. Totals only. */
export function step(s: "connect" | "bid") {
  try {
    send({ step: s });
  } catch {
    /* counting never gets in the way */
  }
}
