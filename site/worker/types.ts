// The few Cloudflare binding shapes the Worker uses, so it doesn't depend on the full Workers type library.

export interface D1Statement {
  bind: (...values: unknown[]) => D1Statement;
  all: <T>() => Promise<{ results: T[] }>;
  run: () => Promise<unknown>;
}
export type D1 = { prepare: (sql: string) => D1Statement; batch: (stmts: D1Statement[]) => Promise<unknown> };
export type Limiter = { limit: (opts: { key: string }) => Promise<{ success: boolean }> };
export type Ctx = { waitUntil: (p: Promise<unknown>) => void };
