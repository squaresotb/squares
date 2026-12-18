// What the board shows about a square, worked out from the chain's numbers. A square's id is its home digit times
// ten plus its away digit, as in the contract. Money is in USDC's smallest unit (six decimals) unless it says dollars.
import table from "./shares.json";

export const SHARES: readonly number[] = table.shares;
export const SHARE_GAMES = table.games;

export const ONE = 1_000_000n;

export const homeDigit = (id: number): number => Math.floor(id / 10);
export const awayDigit = (id: number): number => id % 10;
/** "0-7": away digit, then home digit, the order a game is written in (away @ home). */
export const pair = (id: number): string => `${awayDigit(id)}-${homeDigit(id)}`;

/** The combined share of past payouts of the squares that are sold. */
export const soldShare = (squares: readonly { holder: string | null }[]): number => squares.reduce((a, s, id) => (s.holder ? a + SHARES[id] : a), 0);

/**
 * A square's fair price. A payout that lands on an unsold square rolls on to the next one, so the whole pot goes to
 * the squares that are sold: a sold square's fair price is the pot times its share of past payouts among the sold
 * squares. For an open square pass `open`, the least bid it takes, and the price is worked out as if it sold at that.
 */
export function fair(id: number, pot: bigint, sold: number, open: bigint | null = null): bigint {
  const share = BigInt(Math.round(SHARES[id] * 1e6));
  const among = BigInt(Math.round(sold * 1e6)) + (open === null ? 0n : share);
  return among === 0n ? 0n : ((pot + (open ?? 0n)) * share) / among;
}

/** How strongly a square is tinted: 2 for the squares that win most, 1 for the middle, 0 for the rest. */
export const heat = (id: number): 0 | 1 | 2 => (SHARES[id] >= 0.025 ? 2 : SHARES[id] >= 0.01 ? 1 : 0);

/** The lowest bid the contract takes on a square: $1 on an open one, $1 over the current price otherwise. */
export const nextBid = (price: bigint): bigint => price + ONE;

/** A bid typed as whole dollars, or null if it isn't a whole number of dollars at or above the least allowed. */
export function parseBid(text: string, least: bigint): bigint | null {
  const t = text.trim().replace(/^\$/, "");
  if (!/^\d{1,7}$/.test(t)) return null;
  const v = BigInt(t) * ONE;
  return v >= least ? v : null;
}

/** "$34" for whole dollars, "$34.50" otherwise. */
export function usd(units: bigint): string {
  const cents = (units + 5_000n) / 10_000n;
  const whole = cents / 100n;
  const rest = cents % 100n;
  return `$${whole.toLocaleString("en-US")}${rest === 0n ? "" : `.${rest.toString().padStart(2, "0")}`}`;
}

/** A fair price for a small cell: "$37", or cents ("40¢") for less than a dollar. */
export const fairText = (units: bigint): string => (units < ONE ? (units < 10_000n ? "<1¢" : `${units >= 990_000n ? 99n : (units + 5_000n) / 10_000n}¢`) : `$${((units + ONE / 2n) / ONE).toLocaleString("en-US")}`);

/** A share as a percentage: "5.4%". */
export const pct = (share: number): string => `${(share * 100).toFixed(share < 0.001 ? 2 : 1)}%`;

/** What a bid of `price` takes from the wallet: all of it, or the difference when raising a square held at `held`. */
export const due = (price: bigint, held: bigint): bigint => price - held;

/** Time left as "1d 04:12:09", or "04:12:09" under a day. */
export function countdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  const two = (n: number) => String(n).padStart(2, "0");
  const clock = `${two(Math.floor((s % 86400) / 3600))}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`;
  return d > 0 ? `${d}d ${clock}` : clock;
}

/** A day and time in US Eastern, as "Thu Dec 17, 8:10 pm ET". */
export function whenDate(unix: number): string {
  const d = new Date(unix * 1000);
  const day = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/New_York" }).replace(",", "");
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).toLowerCase();
  return `${day}, ${time} ET`;
}

/** A time in US Eastern, as "Thu 8:15 pm ET". */
export function when(unix: number): string {
  const d = new Date(unix * 1000);
  const day = d.toLocaleDateString("en-US", { weekday: "short", timeZone: "America/New_York" });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).toLowerCase();
  return `${day} ${time} ET`;
}
