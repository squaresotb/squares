// A game's score while it is played, for the games card: /api/live/<board>/<game>. Read from the same ESPN pages a
// settlement is proven from, by the Worker, so a visitor's browser never contacts ESPN. Unofficial: only a proof pays.
import practice from "../../boards/practice.json";
import xmas26 from "../../boards/xmas26.json";
import type { Ctx } from "./types";

type Game = { espnEvent: number; espnHome: number; espnAway: number; kickoff: number };
const BOARDS: Record<string, { games: Game[] }> = { practice, xmas26 };

/** How long one answer is reused, in seconds. Every visitor in that time shares a single read of ESPN. */
const KEEP = 60;
/** A final score no longer changes. */
const KEEP_FINAL = 3_600;

export interface LiveScore {
  /** "pre" before kickoff, "in" while it is played, "post" once it is final. */
  state: string;
  /** Where the game is, as ESPN words it: "14:12 - 4th Quarter", "Halftime", "Final". */
  detail: string;
  /** How many of the four payouts are decided: the first quarter, the half, the third quarter, the final. */
  decided: number;
  /** Each team's running total at the end of each period so far; the last one is the score now. */
  home: number[];
  away: number[];
}

declare const caches: { default: { match: (key: string) => Promise<Response | undefined>; put: (key: string, res: Response) => Promise<void> } };

const page = async (event: number, tail: string): Promise<any> => {
  const res = await fetch(`https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/events/${event}/competitions/${event}/${tail}`, {
    headers: { accept: "application/json" },
  });
  if (!res.ok) throw new Error(`ESPN ${res.status}`);
  return res.json();
};

const totals = (lines: any): number[] => {
  let sum = 0;
  return (lines.items as { value: number }[]).map((it) => (sum += Math.round(it.value)));
};

async function read(g: Game): Promise<LiveScore> {
  const [status, home, away] = await Promise.all([page(g.espnEvent, "status"), page(g.espnEvent, `competitors/${g.espnHome}/linescores`), page(g.espnEvent, `competitors/${g.espnAway}/linescores`)]);
  const state = String(status.type?.state ?? "pre");
  const period = Number(status.period ?? 0);
  // A period is over once the next has begun, or at the break after it. The final waits for the game to be final,
  // since a tie after four quarters goes to overtime.
  const atBreak = status.type?.name === "STATUS_END_PERIOD" || status.type?.name === "STATUS_HALFTIME";
  const decided = state === "post" ? 4 : state === "in" ? Math.max(0, Math.min(3, atBreak ? period : period - 1)) : 0;
  return { state, detail: String(status.type?.detail ?? ""), decided, home: state === "pre" ? [] : totals(home), away: state === "pre" ? [] : totals(away) };
}

export async function live(path: string, origin: string, ctx: Ctx): Promise<Response> {
  const [, , , board, index] = path.split("/");
  const g = BOARDS[board]?.games[Number(index)];
  if (!g || !/^[0-9]$/.test(index)) return new Response("Not found", { status: 404 });
  const key = `${origin}/api/live/${board}/${index}`;
  const kept = await caches.default.match(key);
  if (kept) return kept;
  try {
    const score = await read(g);
    const res = Response.json(score, { headers: { "cache-control": `public, max-age=${score.state === "post" ? KEEP_FINAL : KEEP}` } });
    ctx.waitUntil(caches.default.put(key, res.clone()));
    return res;
  } catch {
    return new Response("unavailable", { status: 502, headers: { "cache-control": "no-store" } });
  }
}
