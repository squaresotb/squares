// The private stats page (/stats, not linked from anywhere). Two kinds of numbers:
// - Visits: the site's own counts (worker/count.ts), totals only, read through /api/stats with a key.
// - Boards: worked out here from the boards' public events on the blockchain, the same ones the board page reads.
import { useEffect, useState } from "react";
import { chain } from "./chain";
import { type BoardInfo, boards } from "./config";
import { pair, usd } from "./squares";
import { useBoard } from "./useBoard";

type Count = { key: string; n: number };
interface Counts {
  since: string;
  days: { day: string; views: number; visits: number; visitors: number }[];
  months: { month: string; visitors: number }[];
  views: Count[];
  refs: Count[];
  devices: Count[];
  countries: Count[];
  steps: Count[];
}

const RANGES = [7, 30, 90, 365] as const;
const n = (x: number) => x.toLocaleString("en-US");
const PAGE: Record<string, string> = { board: "Board", activity: "Activity", rules: "Rules", terms: "Terms", privacy: "Privacy", history: "Past boards" };
const STEP: Record<string, string> = { connect: "Wallets connected (with a click)", bid: "Bids placed" };
const regions = (() => {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" });
  } catch {
    return null;
  }
})();
const country = (c: string) => {
  try {
    return (c.length === 2 && regions?.of(c)) || c;
  } catch {
    return c;
  }
};

/** A row of bars, one a day, scaled to the largest. */
function Bars({ rows }: { rows: { label: string; value: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="bars">
      {rows.map((r) => (
        <div key={r.label} className="bar" title={`${r.label}: ${n(r.value)}`}>
          <i style={{ height: `${Math.max(2, (r.value / max) * 100)}%` }} />
        </div>
      ))}
    </div>
  );
}

function List({ title, items, label = (k) => k }: { title: string; items: Count[]; label?: (k: string) => string }) {
  const total = items.reduce((a, x) => a + x.n, 0);
  return (
    <div>
      <p className="small muted">{title}</p>
      {items.length === 0 ? (
        <p className="small muted">Nothing yet.</p>
      ) : (
        <table className="stats-table">
          <tbody>
            {items.slice(0, 12).map((x) => (
              <tr key={x.key}>
                <td>{label(x.key)}</td>
                <td className="num">{n(x.n)}</td>
                <td className="num">{total ? Math.round((x.n / total) * 100) : 0}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function TrafficCard({ k }: { k: string }) {
  const [days, setDays] = useState<number>(30);
  const [d, setD] = useState<Counts | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let dead = false;
    setError(null);
    fetch(`/api/stats?days=${days}`, { headers: { authorization: `Bearer ${k}` } })
      .then(async (res) => {
        if (dead) return;
        if (res.status === 401) {
          forget();
          return setError("That key isn't right. Reload to enter it again.");
        }
        if (!res.ok) return setError(`The stats could not be read (${res.status}).`);
        setD((await res.json()) as Counts);
      })
      .catch(() => !dead && setError("The stats could not be read."));
    return () => {
      dead = true;
    };
  }, [k, days]);
  const sum = (f: (x: Counts["days"][number]) => number) => (d ? d.days.reduce((a, x) => a + f(x), 0) : 0);
  const month = new Date().toISOString().slice(0, 7);
  const today = d?.days[d.days.length - 1];
  return (
    <section className="card stats-card">
      <div className="row">
        <h2>visits</h2>
        <span className="seg">
          {RANGES.map((r) => (
            <button key={r} type="button" className={r === days ? "on" : ""} onClick={() => setDays(r)}>
              {r === 365 ? "1 year" : `${r} days`}
            </button>
          ))}
        </span>
      </div>
      {error && <p className="small error">{error}</p>}
      {d && (
        <>
          <div className="tiles">
            <div className="tile">
              <div className="k">visitors this month</div>
              <div className="v">{n(d.months.find((m) => m.month === month)?.visitors ?? 0)}</div>
            </div>
            <div className="tile">
              <div className="k">visitors today (UTC)</div>
              <div className="v">
                {n(today?.visitors ?? 0)} <small>{n(today?.views ?? 0)} views</small>
              </div>
            </div>
            <div className="tile">
              <div className="k">visits · {days} days</div>
              <div className="v">
                {n(sum((x) => x.visits))} <small>{n(sum((x) => x.views))} views</small>
              </div>
            </div>
          </div>
          <p className="small muted">visitors a day since {d.since}</p>
          <Bars rows={d.days.map((x) => ({ label: x.day, value: x.visitors }))} />
          <p className="small muted">views a day</p>
          <Bars rows={d.days.map((x) => ({ label: x.day, value: x.views }))} />
          <div className="stats-grid">
            <List title="connect and bid" items={Object.keys(STEP).map((key) => ({ key, n: d.steps.find((s) => s.key === key)?.n ?? 0 }))} label={(key) => STEP[key]} />
            <List title="pages viewed" items={d.views} label={(key) => PAGE[key] ?? key} />
            <List title="where visits come from" items={d.refs} label={(key) => (key === "direct" ? "Direct, or a link with no referrer (texts, most apps)" : key)} />
            <List title="devices" items={d.devices} />
            <List title="countries" items={d.countries} label={country} />
            <List title="visitors by month" items={[...d.months].reverse().map((m) => ({ key: m.month, n: m.visitors }))} />
          </div>
          <p className="small muted">
            Counted by the site itself, with no cookies or outside scripts, and never alongside a wallet address. Days and months are UTC. A visitor is counted once a day and once a month from a code that's deleted when the period ends, so a person on two devices counts twice. Bots that identify themselves are skipped. Bids
            placed without the site aren't in "bids placed"; the boards below have every bid. Open the site with ?count=off to leave your own browser out.
          </p>
        </>
      )}
    </section>
  );
}

function BoardCard({ board }: { board: BoardInfo }) {
  const live = useBoard(board, null);
  const s = live.state;
  if (!board.address) return null;
  const bids = live.history.filter((it) => it.kind === "bid");
  const paid = live.history.filter((it) => it.kind === "paid");
  // A block's day, from Base's two-second blocks counted back from the latest one read.
  const dayOf = (block: bigint) => (s ? new Date(Date.now() - Number(s.block - block) * 2000).toISOString().slice(0, 10) : "");
  const perDay = new Map<string, number>();
  for (const b of bids) perDay.set(dayOf(b.block), (perDay.get(dayOf(b.block)) ?? 0) + 1);
  const people = new Map<string, { bids: number; held: number; stake: bigint; won: bigint }>();
  const person = (who: string) => {
    if (!people.has(who)) people.set(who, { bids: 0, held: 0, stake: 0n, won: 0n });
    return people.get(who)!;
  };
  for (const b of bids) person(b.who).bids++;
  for (const p of paid) person(p.who).won += p.amount;
  const sold = s ? s.squares.filter((q) => q.holder) : [];
  for (const q of sold) {
    const p = person(q.holder!);
    p.held++;
    p.stake += q.price;
  }
  const top = s ? s.squares.map((q, id) => ({ id, ...q })).filter((q) => q.holder).sort((a, b) => (b.price > a.price ? 1 : b.price < a.price ? -1 : 0)).slice(0, 5) : [];
  return (
    <section className="card stats-card">
      <div className="row">
        <h2>{board.name}</h2>
        <a className="small" href={`${chain.explorer}/address/${board.address}`} target="_blank" rel="noreferrer">
          {board.address}
        </a>
      </div>
      {!s ? (
        <p className="small muted">Reading the board…</p>
      ) : (
        <>
          <div className="tiles">
            <div className="tile">
              <div className="k">pot</div>
              <div className="v">{usd(s.pot)}</div>
            </div>
            <div className="tile">
              <div className="k">squares sold</div>
              <div className="v">
                {sold.length} <small>of 100</small>
              </div>
            </div>
            <div className="tile">
              <div className="k">bids</div>
              <div className="v">{n(bids.length)}</div>
            </div>
            <div className="tile">
              <div className="k">wallets that bid</div>
              <div className="v">
                {people.size} <small>{new Set(sold.map((q) => q.holder)).size} holding</small>
              </div>
            </div>
          </div>
          {bids.length > 0 && (
            <>
              <p className="small muted">bids a day (UTC, approximate)</p>
              <Bars rows={[...perDay].sort().map(([label, value]) => ({ label, value }))} />
              <p className="small muted">
                highest squares: {top.map((q) => `${pair(q.id)} ${usd(q.price)}`).join(" · ")}
              </p>
              <table className="stats-table">
                <thead>
                  <tr>
                    <th>wallet</th>
                    <th className="num">bids</th>
                    <th className="num">holds</th>
                    <th className="num">at stake</th>
                    <th className="num">paid out</th>
                  </tr>
                </thead>
                <tbody>
                  {[...people]
                    .sort((a, b) => (b[1].stake > a[1].stake ? 1 : b[1].stake < a[1].stake ? -1 : b[1].bids - a[1].bids))
                    .map(([who, p]) => (
                      <tr key={who}>
                        <td>
                          <a href={`${chain.explorer}/address/${who}`} target="_blank" rel="noreferrer">
                            {who}
                          </a>
                        </td>
                        <td className="num">{p.bids}</td>
                        <td className="num">{p.held}</td>
                        <td className="num">{usd(p.stake)}</td>
                        <td className="num">{usd(p.won)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </>
          )}
          <p className="small muted">
            games: {s.games.map((g, i) => `${i + 1} ${g.state}`).join(" · ")}
            {live.stale ? " · the last read failed; these are the last good numbers" : ""}
          </p>
        </>
      )}
    </section>
  );
}

// The key is kept in this browser once entered, so the page opens without it next time. A wrong key is forgotten.
const KEPT = "squares.statsKey";
const kept = (): string => {
  try {
    return window.localStorage.getItem(KEPT) ?? "";
  } catch {
    return "";
  }
};
const keep = (k: string): void => {
  try {
    window.localStorage.setItem(KEPT, k);
  } catch {
    // Private windows may refuse: the key then lasts for this visit only.
  }
};
const forget = (): void => {
  try {
    window.localStorage.removeItem(KEPT);
  } catch {
    // Nothing was kept.
  }
};

/** The key can also ride in the address after "#", which browsers never send to a server, so a bookmark opens the page. */
export function Stats() {
  const [k, setK] = useState(() => {
    const fromLink = decodeURIComponent(window.location.hash.slice(1));
    if (fromLink) keep(fromLink);
    return fromLink || kept();
  });
  const [text, setText] = useState("");
  if (!k)
    return (
      <section className="card stats-card">
        <h2>stats</h2>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            keep(text.trim());
            setK(text.trim());
          }}
        >
          <input type="password" autoComplete="off" placeholder="key" value={text} onChange={(e) => setText(e.target.value)} />
          <button type="submit" className="btn mini">
            Open
          </button>
        </form>
      </section>
    );
  return (
    <div className="stats">
      <TrafficCard k={k} />
      {[...boards].reverse().map((b) => (
        <BoardCard key={b.key} board={b} />
      ))}
    </div>
  );
}
