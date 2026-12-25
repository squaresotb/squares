/**
 * The site's Worker: the built site (static files) plus a few routes.
 * - www goes to the bare name.
 * - POST /api/hit: the site's own visit counting, totals only (count.ts).
 * - GET /api/stats: the counts for the private stats page (src/Stats.tsx), with a key.
 * - GET /api/live/<board>/<game>: a game's score while it is played (live.ts).
 * A daily run closes finished counting periods.
 * Nothing about visitors is logged: an IP address is used only, scrambled, for counting.
 */
import { countHit, readStats, rollUp } from "./count";
import { live } from "./live";
import type { Ctx, D1 } from "./types";

interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> };
  DB?: D1;
  /** key for /api/stats (wrangler secret put STATS_KEY; .dev.vars locally) */
  STATS_KEY?: string;
  /** BALLDONTLIE key for live scores (wrangler secret put BDL_KEY) */
  BDL_KEY?: string;
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export default {
  async fetch(req: Request, env: Env, ctx: Ctx): Promise<Response> {
    const url = new URL(req.url);
    if (url.hostname.startsWith("www.")) {
      url.hostname = url.hostname.slice(4);
      return Response.redirect(url.toString(), 301);
    }
    const path = url.pathname;
    if (path === "/api/hit" && req.method === "POST" && env.DB) {
      const db = env.DB;
      const body = (await req.text()).slice(0, 2_000);
      ctx.waitUntil(countHit(db, req, body).catch(() => {}));
      return new Response(null, { status: 204 });
    }
    if (path === "/api/stats") {
      const sent = req.headers.get("authorization") ?? "";
      if (!env.DB || !env.STATS_KEY || !sameText(sent, `Bearer ${env.STATS_KEY}`)) return new Response("unauthorized", { status: 401 });
      return Response.json(await readStats(env.DB, Number(url.searchParams.get("days")) || 30), { headers: { "cache-control": "no-store" } });
    }
    if (path.startsWith("/api/live/") && req.method === "GET") return live(path, url.origin, ctx, env.BDL_KEY);
    if (path.startsWith("/api/")) return new Response("Not found", { status: 404 });
    return env.ASSETS.fetch(req);
  },

  async scheduled(_event: unknown, env: Env, ctx: Ctx): Promise<void> {
    if (env.DB) ctx.waitUntil(rollUp(env.DB).catch(() => {}));
  },
};
