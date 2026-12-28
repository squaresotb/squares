/**
 * The site's own visit counting (src/track.ts sends it), without cookies and without keeping anything that identifies a
 * visitor. Each page opened adds a view; the first of a visit also records the referring site (domain only), device
 * type and country. To count people rather than views, a visitor becomes a scrambled code: a hash of this month's
 * random salt, their IP address and browser string. The code is kept only while its day or month is open (so each
 * person counts once), then rollUp() deletes it, and the salt goes when the month ends, so a code can't be recreated or
 * traced back. Connecting a wallet and placing a bid are counted as plain totals. Nothing here is ever stored with a
 * wallet address. Bots that identify themselves are skipped.
 */
import type { D1 } from "./types";
import { visitorCountry, visitorIp } from "./visitor";

const PAGES = new Set(["board", "activity", "rules", "terms", "privacy", "history", "shares"]);
const STEPS = new Set(["connect", "bid"]);
const device = (ua: string) => (/iPad|Tablet/i.test(ua) ? "tablet" : /Mobi|Android|iPhone/i.test(ua) ? "phone" : "desktop");
const BOT = /bot|crawl|spider|slurp|headless|preview|scan|monitor|curl|wget|python|httpclient|lighthouse/i;
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (s: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))).slice(0, 16);
let saltCache: { month: string; salt: string } | null = null;

/** This month's salt, made the first time it's needed. */
async function monthSalt(db: D1, month: string): Promise<string> {
  if (saltCache?.month === month) return saltCache.salt;
  await db.prepare("INSERT OR IGNORE INTO salts (month, salt) VALUES (?, ?)").bind(month, hex(crypto.getRandomValues(new Uint8Array(16)).buffer)).run();
  const { results } = await db.prepare("SELECT salt FROM salts WHERE month = ?").bind(month).all<{ salt: string }>();
  saltCache = { month, salt: results[0].salt };
  return saltCache.salt;
}

export async function countHit(db: D1, req: Request, raw: string): Promise<void> {
  const ua = req.headers.get("user-agent") ?? "";
  if (!ua || BOT.test(ua)) return;
  let b: { v?: unknown; r?: unknown; land?: unknown; step?: unknown };
  try {
    b = JSON.parse(raw);
  } catch {
    return;
  }
  const day = new Date().toISOString().slice(0, 10);
  const add = (kind: string, key: string) =>
    db.prepare("INSERT INTO hits (day, kind, key, n) VALUES (?, ?, ?, 1) ON CONFLICT (day, kind, key) DO UPDATE SET n = n + 1").bind(day, kind, key);
  if (typeof b.step === "string" && STEPS.has(b.step)) {
    await add("step", b.step).run();
    return;
  }
  if (typeof b.v !== "string" || !PAGES.has(b.v)) return;
  const month = day.slice(0, 7);
  const salt = await monthSalt(db, month);
  const who = await sha(`${salt}|${visitorIp(req)}|${ua}`);
  const seen = (period: string) => db.prepare("INSERT OR IGNORE INTO uniq (period, h) VALUES (?, ?)").bind(period, who);
  const stmts = [add("view", b.v), seen(`d:${day}`), seen(`m:${month}`)];
  if (b.land === true) {
    const ref = typeof b.r === "string" && /^[a-z0-9.-]{3,80}$/.test(b.r) ? b.r : "direct";
    const country = visitorCountry(req);
    stmts.push(add("visit", ""), add("ref", ref), add("device", device(ua)), add("country", country));
  }
  await db.batch(stmts);
}

/** Closed days and months: their counts move to uniq_totals, their visitor codes and old salts are deleted. */
export async function rollUp(db: D1): Promise<void> {
  const day = new Date().toISOString().slice(0, 10);
  const month = day.slice(0, 7);
  const closed = "(period LIKE 'd:%' AND period < ?) OR (period LIKE 'm:%' AND period < ?)";
  const args = [`d:${day}`, `m:${month}`];
  await db.batch([
    db.prepare(`INSERT OR REPLACE INTO uniq_totals (period, n) SELECT period, COUNT(*) FROM uniq WHERE ${closed} GROUP BY period`).bind(...args),
    db.prepare(`DELETE FROM uniq WHERE ${closed}`).bind(...args),
    db.prepare("DELETE FROM salts WHERE month < ?").bind(month),
  ]);
}

/** Everything the stats page shows, for the last `days` days (UTC). */
export async function readStats(db: D1, days: number) {
  const n = Math.min(366, Math.max(1, Math.round(days)));
  const since = new Date(Date.now() - (n - 1) * 86400e3).toISOString().slice(0, 10);
  const [daily, totals, open, breakdown] = await Promise.all([
    db
      .prepare("SELECT day, kind, SUM(n) AS n FROM hits WHERE day >= ? AND kind IN ('view', 'visit') GROUP BY day, kind")
      .bind(since)
      .all<{ day: string; kind: string; n: number }>(),
    db.prepare("SELECT period, n FROM uniq_totals").all<{ period: string; n: number }>(),
    db.prepare("SELECT period, COUNT(*) AS n FROM uniq GROUP BY period").all<{ period: string; n: number }>(),
    db
      .prepare("SELECT kind, key, SUM(n) AS n FROM hits WHERE day >= ? AND kind IN ('view', 'ref', 'device', 'country', 'step') GROUP BY kind, key ORDER BY n DESC")
      .bind(since)
      .all<{ kind: string; key: string; n: number }>(),
  ]);
  const uniq = [...totals.results, ...open.results];
  const of = (p: string) =>
    uniq
      .filter((u) => u.period.startsWith(p))
      .map((u) => ({ period: u.period.slice(2), n: u.n }))
      .sort((a, b) => a.period.localeCompare(b.period));
  const byDay = new Map<string, { day: string; views: number; visits: number; visitors: number }>();
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.parse(since) + i * 86400e3).toISOString().slice(0, 10);
    byDay.set(d, { day: d, views: 0, visits: 0, visitors: 0 });
  }
  for (const r of daily.results) {
    const d = byDay.get(r.day);
    if (d) d[r.kind === "view" ? "views" : "visits"] = r.n;
  }
  for (const u of of("d:")) {
    const d = byDay.get(u.period);
    if (d) d.visitors = u.n;
  }
  const group = (kind: string) => breakdown.results.filter((r) => r.kind === kind).map((r) => ({ key: r.key, n: r.n }));
  return {
    since,
    days: [...byDay.values()],
    months: of("m:").map((m) => ({ month: m.period, visitors: m.n })),
    views: group("view"),
    refs: group("ref"),
    devices: group("device"),
    countries: group("country"),
    steps: group("step"),
  };
}
