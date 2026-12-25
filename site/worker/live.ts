// A game's score while it is played, for the games card: /api/live/<board>/<game>. Read from BALLDONTLIE, one of the
// two sources a settlement is proven from, by the Worker with the project's key (wrangler secret put BDL_KEY), so a
// visitor's browser never contacts it. ESPN, the other source, refuses requests from Cloudflare. Unofficial: only a
// proof pays.
import practice from "../../boards/practice.json";
import xmas26 from "../../boards/xmas26.json";
import type { Ctx } from "./types";

type Game = { bdlGame: number; kickoff: number };
const BOARDS: Record<string, { games: Game[] }> = { practice, xmas26 };

/** How long one answer is reused, in seconds. Every visitor in that time shares a single read. */
const KEEP = 60;
/** A final score no longer changes. */
const KEEP_FINAL = 3_600;

export interface LiveScore {
  /** "pre" before kickoff, "in" while it is played, "post" once it is final. */
  state: string;
  /** Where the game is, as the source words it: "0:46 - 4th", "Halftime", "Final". */
  detail: string;
  /** How many of the four payouts are decided: the first quarter, the half, the third quarter, the final. */
  decided: number;
  /** Each team's running total at the end of each period so far; the last one is the score now. */
  home: number[];
  away: number[];
}

declare const caches: { default: { match: (key: string) => Promise<Response | undefined>; put: (key: string, res: Response) => Promise<void> } };

const QUARTERS = ["q1", "q2", "q3", "q4", "ot"] as const;

async function read(g: Game, key: string): Promise<LiveScore> {
  const res = await fetch(`https://api.balldontlie.io/nfl/v1/games/${g.bdlGame}`, { headers: { accept: "application/json", authorization: key } });
  if (!res.ok) throw new Error(`source ${res.status}`);
  const d = ((await res.json()) as { data: Record<string, unknown> }).data;
  const detail = String(d.status ?? "");
  const state = d.status_state === "final" ? "post" : d.status_state === "in_progress" ? "in" : "pre";
  // The period is read from the status text ("0:46 - 4th", "End of 1st", "Halftime"): a scoreless quarter is written
  // as null, so the quarters themselves don't say how far the game is.
  const half = /half/i.test(detail);
  const period = half ? 2 : /OT|overtime/i.test(detail) ? 5 : Number(/([1-4])(?:st|nd|rd|th)/.exec(detail)?.[1] ?? 0);
  // A period is over once the next has begun, or at the break after it. The final waits for the game to be final,
  // since a tie after four quarters goes to overtime.
  const atBreak = half || /^end/i.test(detail);
  const decided = state === "post" ? 4 : state === "in" ? Math.max(0, Math.min(3, atBreak ? period : period - 1)) : 0;
  const totals = (side: string): number[] => {
    if (state === "pre") return [];
    const shown = state === "post" ? (d.home_team_ot == null && d.visitor_team_ot == null ? 4 : 5) : Math.max(1, period);
    let sum = 0;
    const out = QUARTERS.slice(0, shown).map((q) => (sum += Number(d[`${side}_${q}`] ?? 0)));
    // The total is the score now, whatever the quarters add up to.
    if (typeof d[`${side}_score`] === "number") out[out.length - 1] = d[`${side}_score`] as number;
    return out;
  };
  return { state, detail, decided, home: totals("home_team"), away: totals("visitor_team") };
}

export async function live(path: string, origin: string, ctx: Ctx, bdlKey: string | undefined): Promise<Response> {
  const [, , , board, index] = path.split("/");
  const g = BOARDS[board]?.games[Number(index)];
  if (!g || !bdlKey || !/^[0-9]$/.test(index)) return new Response("Not found", { status: 404 });
  const key = `${origin}/api/live/${board}/${index}`;
  // The kept copy carries how long it is good for; what goes to the browser is never stored there, since the zone
  // would otherwise have browsers hold on to it for hours.
  const send = (body: string): Response => new Response(body, { headers: { "content-type": "application/json", "cache-control": "no-store" } });
  const kept = await caches.default.match(key);
  if (kept) return send(await kept.text());
  try {
    const score = await read(g, bdlKey);
    const body = JSON.stringify(score);
    ctx.waitUntil(caches.default.put(key, new Response(body, { headers: { "content-type": "application/json", "cache-control": `public, max-age=${score.state === "post" ? KEEP_FINAL : KEEP}` } })));
    return send(body);
  } catch (e) {
    console.error("live score", String(e));
    return new Response("unavailable", { status: 502, headers: { "cache-control": "no-store" } });
  }
}
