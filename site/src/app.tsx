import { Fragment, useEffect, useMemo, useState } from "react";
import type { Address } from "viem";
import { WalletButton } from "./WalletButton";
import { chain } from "./chain";
import { Privacy, Rules, Terms } from "./Legal";
import { PAYOUT_NAMES, WEIGHTS, boardFor, current, past, type BoardInfo, type GameInfo } from "./config";
import type { BoardState, Item, Money, SquareState } from "./data";
import { openPasskeyBuy } from "./fund";
import { Link, usePath } from "./route";
import { type Step, failureText, placeBid, withdraw } from "./send";
import { Stats } from "./Stats";
import { step as countStep, track } from "./track";
import { ONE, SHARES, SHARE_GAMES, awayDigit, countdown, heat, homeDigit, nextBid, pair, parseBid, pct, due, usd, whenDate } from "./squares";
import { type Live, type LiveScore, useBoard, useLiveScore, useNow } from "./useBoard";
import { PASSKEY_NAME, WalletProvider, short, useWallet } from "./wallet";

type Phase = "preview" | "bidding" | "playing" | "done";

const EMPTY: SquareState[] = Array.from({ length: 100 }, () => ({ holder: null, price: 0n }));
const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const STEP_TEXT: Record<Step, string> = { approve: "Approve the USDC in your wallet…", send: "Confirm in your wallet…", wait: "Waiting for the network…" };

export function App() {
  return (
    <WalletProvider>
      <Shell />
    </WalletProvider>
  );
}

function Logo() {
  return (
    <svg aria-hidden="true" width="36" height="36" viewBox="0 0 28 28">
      <rect x="1" y="1" width="12" height="12" fill="#0052ff" />
      <rect x="15" y="1" width="12" height="12" fill="none" stroke="#0c1424" strokeWidth="2" />
      <rect x="1" y="15" width="12" height="12" fill="none" stroke="#0c1424" strokeWidth="2" />
      <rect x="15" y="15" width="12" height="12" fill="#0a7d4f" />
    </svg>
  );
}

function Shell() {
  const wallet = useWallet();
  const path = usePath();
  const named = path.match(/^\/board\/([a-z0-9]+)(\/activity)?$/);
  const me = wallet.account?.toLowerCase() ?? null;
  const activity = path === "/activity" || Boolean(named?.[2]);
  const board = (named && boardFor(named[1])) || current;
  const live = useBoard(board, wallet.account);
  // The site's own visit counting: the kind of page, never which board or wallet (track.ts).
  const counted = path === "/stats" ? null : path === "/rules" || path === "/terms" || path === "/privacy" || path === "/history" || path === "/shares" ? path.slice(1) : activity ? "activity" : "board";
  useEffect(() => {
    if (counted) track(counted);
  }, [counted]);
  const page =
    path === "/stats" ? <Stats /> : path === "/rules" ? <Rules /> : path === "/terms" ? <Terms /> : path === "/privacy" ? <Privacy /> : path === "/shares" ? <Shares /> : path === "/history" ? <History /> : activity ? <Feed all history={live.history} who={(a) => (a === null ? "nobody yet" : a === me ? "you" : short(a))} info={board} /> : <BoardPage key={board.key} board={board} live={live} />;
  return (
    <div className="page">
      <header className="top">
        <div className="brand">
          <Link to="/" className="home">
            <Logo />
            <span className="name">squares on the block</span>
          </Link>
          {board.address && (
            <a className="pill" href={`${chain.explorer}/address/${board.address}`} target="_blank" rel="noreferrer">
              board {short(board.address)}
            </a>
          )}
          {board.address && (
            <a className="pill" href={`${chain.sources}/${board.address}`} target="_blank" rel="noreferrer">
              verified source
            </a>
          )}
        </div>
        <WalletButton money={live.money} />
      </header>
      {page}
      <footer className="foot">
        <Link to="/">Board</Link>
        {current.address && <Link to="/activity">Activity</Link>}
        <Link to="/rules">Rules</Link>
        <Link to="/history">Past boards</Link>
        <Link to="/terms">Terms</Link>
        <Link to="/privacy">Privacy</Link>
        <span className="muted">No fee. No admin key. A game among friends.</span>
        <span className="muted copy">© 2026 Squares on the Block</span>
      </footer>
    </div>
  );
}

/** Why prices differ: how often each pair of last digits has won, as a board pays. */
function Shares() {
  return (
    <section className="card legal">
      <h1>Why prices differ</h1>
      <p>
        Some pairs of last digits come up far more often than others. Each number here is a square's share of all payouts across {SHARE_GAMES.toLocaleString("en-US")} regular-season games, 2015 to 2025, paid the way a board pays: 10% after the first quarter, 20% at the half, 20% after the third quarter and 50% at
        the final. Opening bids follow these shares.
      </p>
      <p>Past results, not a prediction.</p>
      <div className="axes">away team's last digit →</div>
      <div className="board">
        <div className="home-axis">
          <span className="turn">home team's last digit</span>
          <span aria-hidden="true">↓</span>
        </div>
        <div className="grid shares" role="table" aria-label="Each square's share of past payouts">
          <div />
          {DIGITS.map((a) => (
            <div key={a} className="axis">
              {a}
            </div>
          ))}
          {DIGITS.map((h) => (
            <Fragment key={h}>
              <div className="axis">{h}</div>
              {DIGITS.map((a) => (
                <div key={a} className={`cell heat${heat(h * 10 + a)}`} aria-label={`Away ${a}, home ${h}: ${pct(SHARES[h * 10 + a])}`}>
                  <span>{pct(SHARES[h * 10 + a])}</span>
                </div>
              ))}
            </Fragment>
          ))}
        </div>
      </div>
    </section>
  );
}

function History() {
  return (
    <section className="card legal">
      <h1>Past boards</h1>
      {past.length === 0 && <p>{current.name} is the first board. Each finished board will be listed here with its squares, every bid, the results and the payouts, read from the blockchain.</p>}
      {past.length > 0 && <p>Each finished board keeps its squares, every bid, the results and the payouts, read from the blockchain.</p>}
      <ul>
        {past.map((b) => (
          <li key={b.key}>
            <Link to={`/board/${b.key}`}>{b.name}</Link> · {b.games.map((g) => `${g.away} @ ${g.home}`).join(", ")}
          </li>
        ))}
      </ul>
    </section>
  );
}

function BoardPage({ board, live }: { board: BoardInfo; live: Live }) {
  const wallet = useWallet();
  const me = wallet.account?.toLowerCase() ?? null;
  const now = useNow();
  const [sel, setSel] = useState(70);

  const state = live.state;
  const squares = state?.squares ?? EMPTY;
  const pot = state?.pot ?? 0n;
  const phase: Phase = !board.address || now < board.opens ? "preview" : now < board.closes ? "bidding" : state && state.nextGame >= board.games.length ? "done" : "playing";
  const sold = squares.filter((s) => s.holder).length;
  const mine = squares.map((s, id) => ({ ...s, id })).filter((s) => me && s.holder === me);
  const won = useMemo(() => {
    const by = new Map<number, bigint>();
    let mineTotal = 0n;
    for (const it of live.history) {
      if (it.kind !== "paid") continue;
      if (it.payout < 4) by.set(it.square, (by.get(it.square) ?? 0n) + it.amount);
      if (me && it.who === me) mineTotal += it.amount;
    }
    return { by, mineTotal };
  }, [live.history, me]);
  // The game being played: the next one to settle, from its kickoff until it settles or is voided.
  const next = state && now >= board.closes && state.nextGame < board.games.length && now >= board.games[state.nextGame].kickoff ? state.nextGame : -1;
  const score = useLiveScore(board.key, Math.max(next, 0), next >= 0);
  const pending = useMemo(
    () => (state && score && next >= 0 && score.state !== "pre" ? pendingPayouts(score, state, next, board.games.length) : []),
    [state, score, next, board.games.length],
  );
  // Squares this wallet bid on and no longer holds.
  const outbid = useMemo(() => {
    const out = new Set<number>();
    if (!me) return out;
    for (const it of live.history) if (it.kind === "bid" && it.who === me && squares[it.square].holder !== me) out.add(it.square);
    return out;
  }, [live.history, me, squares]);
  const who = (a: string | null): string => (a === null ? "nobody yet" : a === me ? "you" : short(a));

  // A board announced before its games are set has no closing time yet.
  const closesAt = board.closes ? whenDate(board.closes) : "10 minutes before the first kickoff";
  return (
    <>
      {(phase === "bidding" || phase === "preview") && <Funds money={live.money} />}
      <div className="strip">
        <div className="hash" />
        <div className="tag">
          {phase === "preview" ? "opening soon" : phase === "bidding" ? "going once" : phase === "playing" ? "sold" : "settled"} · {board.name} · {board.games.length} NFL {board.games.length === 1 ? "game" : "games"}
        </div>
        <div className="hash" />
      </div>

      <section className="tiles">
        <div className="tile">
          <div className="k">{phase === "preview" ? "bidding opens" : phase === "bidding" ? "auction ends - bidding closes in" : phase === "playing" ? "bidding closed" : "board settled"}</div>
          <div className={phase === "preview" ? "v date" : "v"}>{phase === "preview" ? whenDate(board.opens) : phase === "bidding" ? countdown(board.closes - now) : phase === "playing" ? gameName(board, state?.nextGame ?? 0) : "all paid"}</div>
          <div className="k">{phase === "preview" ? `auction ends - bidding closes ${closesAt}` : phase === "bidding" ? `${whenDate(board.closes)} · no extensions` : phase === "playing" ? "next game to settle" : "thanks for playing"}</div>
        </div>
        <div className="tile">
          <div className="k">pot, held by the contract</div>
          <div className="v">
            {usd(pot)} <small>USDC</small>
          </div>
          <div className="k">no fee · no admin key</div>
        </div>
        <div className="tile">
          <div className="k">squares sold</div>
          <div className="v">
            {sold} <small>of 100</small>
          </div>
          <div className="k">{phase === "bidding" || phase === "preview" ? Math.max(...board.minimums) > 1 ? `opening bids $1 to $${Math.max(...board.minimums)}` : "open squares start at $1" : "bidding is closed"}</div>
        </div>
        <div className="tile">
          <div className="k">you hold</div>
          <div className="v blue">
            {mine.length} <small>{mine.length === 1 ? "square" : "squares"}{mine.length ? ` · ${usd(mine.reduce((a, s) => a + s.price, 0n))}` : ""}</small>
          </div>
          <div className="k">
            {!me ? "sign in to bid" : phase === "bidding" && outbid.size > 0 ? `outbid on ${outbid.size}: ${[...outbid].map(pair).join(", ")}` : phase === "preview" ? "bidding opens soon" : phase === "bidding" ? (mine.length ? "nobody has outbid you" : "pick a square to bid") : `paid to you so far ${usd(won.mineTotal)}`}
          </div>
        </div>
      </section>

      {live.stale && <p className="notice">Can't reach the network right now. These numbers may be out of date.</p>}

      <main className="layout">
        <div className="left">
        <section className="card grid-card">
          <div className="axes">away team's last digit →</div>
          <div className="board">
          <div className="home-axis">
            <span className="turn">home team's last digit</span>
            <span aria-hidden="true">↓</span>
          </div>
          <div className="grid" role="group" aria-label="The board">
            <div />
            {DIGITS.map((a) => (
              <div key={a} className="axis">
                {a}
              </div>
            ))}
            {DIGITS.map((h) => (
              <Row key={h} h={h} squares={squares} mins={board.minimums} me={me} sel={sel} phase={phase} won={won.by} outbid={outbid} onPick={setSel} />
            ))}
          </div>
          </div>
          <div className="legend">
            <span>
              <i className="sw you" /> yours
            </span>
            <span>
              <i className="sw outbid" /> you were outbid
            </span>
            <span>
              <i className="sw sold" /> sold: price to beat
            </span>
            <span>
              <i className="sw open" /> open: opening bid
            </span>
            {won.by.size > 0 && (
              <span>
                <i className="sw won" /> won a payout
              </span>
            )}
            <span>
              deeper blue: wins more often · <Link to="/shares">why prices differ</Link>
            </span>
          </div>
        </section>

      {mine.length > 0 && <Mine info={board} mine={mine} history={live.history} pending={pending} phase={phase} next={state?.nextGame ?? 0} total={won.mineTotal} sel={sel} onPick={setSel} />}
      <section className="card how">
          <h2>how it works</h2>
          <ol>
            <li>Sign in with an email, or connect your own wallet. Then add USDC on Base. The (i) by your USDC balance says how.</li>
            <li>The board is 100 squares: every pair of last digits, away team by home team. There is no random draw. You bid on the pairs you want.{board.games.length > 1 && <> The one board is used for all {board.games.length} games: a square you win plays in every game.</>}</li>
            <li>Every bid is public. A first bid is at least the square's opening bid{Math.max(...board.minimums) > 1 ? `, $1 to $${Math.max(...board.minimums)} here` : " of $1"}, and each later bid at least $1 more. If you are outbid, your money goes straight back to your wallet. You can raise your own bid. <Link to="/shares">Why opening bids differ.</Link></li>
            <li>Bidding opens {whenDate(board.opens)} and closes {closesAt}, with no extensions. The last bid on the chain before then wins the square.</li>
            <li>The pot is everything the winning bids paid{board.games.length > 1 && <>, split equally between the {board.games.length} games</>}. Each game pays 10% after the first quarter, 20% at the half, 20% after the third quarter and 50% at the final score, overtime included.</li>
            <li>If a payout lands on a square nobody bought, it rolls into the next payout{board.games.length > 1 && <>: the next one in the same game, or the first-quarter payout of the next game</>}. If the last game's final lands on one, that payout is refunded to every sold square in proportion to what it paid.</li>
          </ol>
          <p className="small muted">Money is USDC on Base, held by a contract nobody controls{board.address && <>, whose <a href={`${chain.sources}/${board.address}`} target="_blank" rel="noreferrer">source code is public and verified</a></>}. Results are proven from two score sources that must agree. Network fees are paid by your wallet: under a cent to about 10 cents a bid, depending on the wallet. The full <Link to="/rules">rules</Link> are short.</p>
        </section>
        </div>
        <aside className="side">
          <SquarePanel key={`${sel}-${squares[sel].price}-${squares[sel].holder}`} board={board} outbid={phase === "bidding" && outbid.has(sel)} id={sel} square={squares[sel]} phase={phase} me={me} money={live.money} who={who} won={won.by.get(sel) ?? 0n} reload={live.reload} />
          {me && live.money && live.money.balance > 0n && board.address && <Balance money={live.money} address={board.address} reload={live.reload} />}
          <Games info={board} state={state} history={live.history} pot={pot} who={who} live={next >= 0 && score && score.state !== "pre" ? { game: next, score, pending } : null} />
          <Feed history={live.history} who={who} info={board} />
        </aside>
      </main>
    </>
  );
}

/** Whole dollars, rounded: for where there is no room for cents. */
const dollars = (units: bigint): string => ((units + 500_000n) / 1_000_000n).toString();

/** A score with its last digit, the one that picks the square, in bold. */
function Score({ team, points }: { team: string; points: number }) {
  const text = String(points);
  return (
    <>
      {team} {text.slice(0, -1)}
      <b>{text.slice(-1)}</b>
    </>
  );
}

const gameName = (info: BoardInfo, i: number): string => (info.games[i] ? `${info.games[i].away} @ ${info.games[i].home}` : "");

function Row({ h, squares, mins, me, sel, phase, won, outbid, onPick }: { h: number; squares: SquareState[]; mins: number[]; me: string | null; sel: number; phase: Phase; won: Map<number, bigint>; outbid: Set<number>; onPick: (id: number) => void }) {
  return (
    <>
      <div className="axis">{h}</div>
      {DIGITS.map((a) => {
        const id = h * 10 + a;
        const s = squares[id];
        const preview = phase === "preview";
        const cls = ["cell", `heat${heat(id)}`, preview || s.holder ? "" : "open", me && s.holder === me ? "you" : "", outbid.has(id) ? (phase === "bidding" ? "outbid" : "missed") : "", id === sel ? "sel" : "", won.has(id) ? "won" : ""].join(" ");
        const main = s.holder ? usd(s.price) : preview || phase === "bidding" ? `$${mins[id]}` : "–";
        const lost = phase === "bidding" && outbid.has(id);
        const sub = lost ? "outbid" : won.has(id) ? "won" : "";
        return (
          <button key={id} type="button" className={cls} aria-pressed={id === sel} aria-label={`Away ${a}, home ${h}: ${s.holder ? usd(s.price) : `open at $${mins[id]}`}${me && s.holder === me ? ", yours" : outbid.has(id) ? ", you were outbid" : ""}`} onClick={() => onPick(id)}>
            <span>{main}</span>
            {sub && (
              <small>
                {sub === "won" ? (
                  <>
                    <em>won </em>
                    <b className="full">{usd(won.get(id)!)}</b>
                    <b className="short">${dollars(won.get(id)!)}</b>
                  </>
                ) : (
                  sub
                )}
              </small>
            )}
          </button>
        );
      })}
    </>
  );
}

function SquarePanel({ board, outbid, id, square, phase, me, money, who, won, reload }: { board: BoardInfo; outbid: boolean; id: number; square: SquareState; phase: Phase; me: string | null; money: Money | null; who: (a: string | null) => string; won: bigint; reload: () => void }) {
  const wallet = useWallet();
  const opening = BigInt(board.minimums[id]) * ONE;
  const least = square.holder ? nextBid(square.price) : opening;
  const [text, setText] = useState(() => String(least / ONE));
  const [step, setStep] = useState<Step | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const own = !!me && square.holder === me;
  const price = parseBid(text, least);
  const short_ = price !== null ? due(price, own ? square.price : 0n) : 0n;
  const lacking = money && short_ > money.usdc ? short_ - money.usdc : 0n;
  // Coinbase Wallet takes its network fee from the wallet's USDC, so a bid of everything in it would fail there.
  const noFee = wallet.walletName === PASSKEY_NAME && !!money && short_ > 0n && lacking === 0n && money.usdc < short_ + FEE_ROOM;

  async function send() {
    if (!board.address || price === null) return;
    if (!wallet.account || !wallet.provider) {
      wallet.setPanel(true);
      window.scrollTo(0, 0);
      return;
    }
    if (wallet.wrongChain) return void wallet.switchChain().catch(() => {});
    if (!money) return;
    setError(null);
    setDone(false);
    try {
      await placeBid({ provider: wallet.provider, account: wallet.account as Address, batch: wallet.walletName === PASSKEY_NAME }, board.address, id, price, short_, money, setStep);
      setDone(true);
      countStep("bid");
    } catch (err) {
      setError(failureText(err));
    } finally {
      setStep(null);
      reload();
    }
  }

  return (
    <section className="card panel">
      <div className="row muted small">
        <span>square #{String(id + 1).padStart(2, "0")}</span>
        <span>{phase === "bidding" ? "live auction" : phase === "preview" ? "not open yet" : "sold"}</span>
      </div>
      <h1>
        away {awayDigit(id)} : home {homeDigit(id)}
      </h1>
      {own && phase === "bidding" && <p className="flag yours">This square is yours.</p>}
      {outbid && <p className="flag lost">You were outbid on this square. Your money went back to your wallet.</p>}
      <div className="rows">
        {phase !== "preview" && (
          <>
            <div className="row">
              <span className="muted">{phase === "bidding" ? "current bid" : "sold for"}</span>
              <span>{square.holder ? usd(square.price) : phase === "bidding" ? `open at ${usd(opening)}` : "not sold"}</span>
            </div>
            <div className="row">
              <span className="muted">holder</span>
              <span>{who(square.holder)}</span>
            </div>
          </>
        )}
        {phase === "preview" && (
          <div className="row">
            <span className="muted">opening bid</span>
            <span>{usd(opening)}</span>
          </div>
        )}
        {won > 0n && (
          <div className="row">
            <span className="muted">won so far</span>
            <span className="green">{usd(won)}</span>
          </div>
        )}
      </div>

      {phase === "preview" && <p className="small muted">Bidding opens {whenDate(board.opens)}.</p>}

      {phase === "bidding" && (
        <>
          <div className="bid-line">
            <label htmlFor="bid">your bid</label>
            <div className="money">
              <span>$</span>
              <input id="bid" inputMode="numeric" autoComplete="off" value={text} disabled={!!step} onChange={(e) => setText(e.target.value)} />
            </div>
            <button type="button" className="chip" disabled={!!step} onClick={() => setText(String(least / ONE))}>
              least {usd(least)}
            </button>
          </div>
          <button type="button" className="btn go" disabled={!!step || price === null || (!!me && !wallet.wrongChain && (!money || lacking > 0n || noFee))} onClick={() => void send()}>
            {step ? STEP_TEXT[step] : !me ? "Sign in to bid" : wallet.wrongChain ? `Switch to ${chain.name}` : price === null ? `Bid at least ${usd(least)}` : `${own ? "Raise to" : "Bid"} ${usd(price)}`}
          </button>
          <p className="small muted" role="status">
            {error ? (
              <span className="error">{error}</span>
            ) : done ? (
              "Your bid is in."
            ) : price === null ? (
              "Whole dollars only."
            ) : lacking > 0n ? (
              <span className="error">This wallet needs {usd(lacking)} more USDC on Base.</span>
            ) : noFee ? (
              <span className="error">This wallet needs about a cent more USDC for the network fee.</span>
            ) : me && money ? (
              payText(own ? square.price : 0n, short_)
            ) : (
              "Paid at once in USDC. If you are outbid, it goes straight back to your wallet."
            )}
          </p>
        </>
      )}
    </section>
  );
}

/** Where a bid's money comes from, in a sentence. */
function payText(held: bigint, fromWallet: bigint): string {
  return `${held > 0n ? "Raising costs the difference: " : "Takes "}${usd(fromWallet)} from your wallet. If you are outbid, it goes straight back to your wallet.`;
}

function Balance({ money, address, reload }: { money: Money; address: Address; reload: () => void }) {
  const wallet = useWallet();
  const [step, setStep] = useState<Step | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function take() {
    if (!wallet.account || !wallet.provider) return;
    if (wallet.wrongChain) return void wallet.switchChain().catch(() => {});
    setError(null);
    try {
      await withdraw({ provider: wallet.provider, account: wallet.account as Address, batch: false }, address, money.balance, setStep);
    } catch (err) {
      setError(failureText(err));
    } finally {
      setStep(null);
      reload();
    }
  }
  return (
    <section className="card">
      <div className="row">
        <span className="muted small">held for you by the board</span>
        <b>{usd(money.balance)}</b>
      </div>
      <p className="small muted">This could not be sent to your wallet. It is yours to take out.</p>
      <button type="button" className="btn line" disabled={!!step} onClick={() => void take()}>
        {step ? STEP_TEXT[step] : `Withdraw ${usd(money.balance)}`}
      </button>
      {error && (
        <p className="small error" role="status">
          {error}
        </p>
      )}
    </section>
  );
}

/** What a Coinbase Wallet must hold beyond a bid for its network fee: a cent, about three times the fee. */
const FEE_ROOM = 10_000n;

/** How to get USDC into the wallet, and what network fees take. The site sells nothing. */
function Funds({ money }: { money: Money | null }) {
  const wallet = useWallet();
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const account = wallet.account;
  const passkey = wallet.walletName === PASSKEY_NAME;
  return (
    <section className="card funds">
      <div className="funds-row">
        <span className="muted small">
          USDC in your wallet <b className="ink">{account && money ? usd(money.usdc) : "–"}</b>
        </span>
        {!account ? (
          <button type="button" className="btn line mini" onClick={() => { wallet.setPanel(true); window.scrollTo(0, 0); }}>
            Sign in
          </button>
        ) : passkey ? (
          <button type="button" className="btn line mini" onClick={() => openPasskeyBuy()}>
            Add USDC
          </button>
        ) : (
          <button type="button" className="btn line mini" onClick={() => void navigator.clipboard.writeText(account).then(() => setCopied(true), () => {})}>
            {copied ? "Copied" : "Copy address"}
          </button>
        )}
        <button type="button" className="info" aria-label="About USDC and network fees" aria-expanded={open} onClick={() => setOpen(!open)}>
          i
        </button>
      </div>
      {open && (
        <div className="pop small" role="note">
          <p>Bids are paid in USDC on {chain.name}.</p>
          <p>{passkey ? `Add USDC opens Coinbase in a small window: choose ${chain.name} as the network there. Or send USDC on ${chain.name} to your address from any exchange.` : `Buy USDC on ${chain.name} in your wallet, or send it to your address from any exchange. This page updates when it arrives.`}</p>
          <p>{passkey ? "Keep about 10 cents extra for network fees. They come out of your USDC, under a cent a bid." : "Keep about $1 extra for network fees. Coinbase Wallet takes them from your USDC, under a cent a bid. MetaMask can too, at about 10 cents a bid. Other wallets may ask for a little ETH on Base."}</p>
        </div>
      )}
    </section>
  );
}

/** The connected wallet's squares as a list: what each cost, what the next game needs, and what it has won. */
function Mine({ info, mine, history, pending, phase, next, total, sel, onPick }: { info: BoardInfo; mine: (SquareState & { id: number })[]; history: Item[]; pending: Pending[]; phase: Phase; next: number; total: bigint; sel: number; onPick: (id: number) => void }) {
  const after = phase === "playing" || phase === "done";
  const game = phase === "playing" ? info.games[next] : undefined;
  const mineIds = new Set(mine.map((s) => s.id));
  const waiting = pending.reduce((a, p) => (p.holder && mineIds.has(p.square) ? a + p.amount : a), 0n);
  return (
    <section className="card mine">
      <div className="row">
        <span>your squares</span>
        <span className="small muted">
          paid {usd(mine.reduce((a, s) => a + s.price, 0n))}
          {after && <> · won <span className={total > 0n ? "green" : ""}>{usd(total)}</span></>}
          {waiting > 0n && <> · <span className="green">{usd(waiting)}</span> to come</>}
        </span>
      </div>
      {game && (
        <p className="small muted">
          Next, {game.away} @ {game.home}: each square needs these last digits.
        </p>
      )}
      <div className="picks">
      {mine.map((s) => {
        const wins = history.filter((it) => it.kind === "paid" && it.payout < 4 && it.square === s.id);
        const sum = wins.reduce((a, it) => a + (it.kind === "paid" ? it.amount : 0n), 0n);
        // Payouts the game in play has decided for this square, not yet proven or paid.
        const soon = pending.filter((p) => p.holder && p.square === s.id);
        const coming = soon.reduce((a, p) => a + p.amount, 0n);
        const h = Math.floor(s.id / 10);
        const a = s.id % 10;
        return (
          <button key={s.id} type="button" className={`pick${s.id === sel ? " on" : ""}`} aria-pressed={s.id === sel} onClick={() => onPick(s.id)}>
            <span className="row">
              <span>{game ? <>{game.away} <b>{a}</b>, {game.home} <b>{h}</b></> : <>away <b>{a}</b> : home <b>{h}</b></>}</span>
              <span>{sum > 0n ? <span className="green">won {usd(sum)}</span> : coming > 0n ? <span className="green">{usd(coming)} to come</span> : after ? <span className="muted">no win yet</span> : null}</span>
            </span>
            <span className="row small muted">
              <span>paid {usd(s.price)}</span>
            </span>
            {wins.map((it, i) => it.kind === "paid" && (
              <span key={i} className="row small">
                <span className="muted">{gameName(info, it.game)} {PAYOUT_NAMES[it.payout]}</span>
                <span className="green">{usd(it.amount)}</span>
              </span>
            ))}
            {soon.map((p) => (
              <span key={p.payout} className="row small">
                <span className="muted">{gameName(info, p.game)} {PAYOUT_NAMES[p.payout]} · once proven</span>
                <span className="green">{usd(p.amount)}</span>
              </span>
            ))}
          </button>
        );
      })}
      </div>
    </section>
  );
}

function Games({ info, state, history, pot, who, live }: { info: BoardInfo; state: BoardState | null; history: Item[]; pot: bigint; who: (a: string | null) => string; live: { game: number; score: LiveScore; pending: Pending[] } | null }) {
  const each = pot / BigInt(info.games.length);
  return (
    <section className="card">
      {info.about && <p className="about">{info.about}</p>}
      <div className="small muted">games · {usd(each)} each at this pot · settled by proof</div>
      <div className="split" aria-label="Each game pays 10% after the first quarter, 20% at the half, 20% after the third quarter and 50% at the final">
        {WEIGHTS.map((w, k) => (
          <div key={k} style={{ flexGrow: w }} className={k === 3 ? "final" : ""}>
            <span>{PAYOUT_NAMES[k].toLowerCase()}</span>
            <span>{w}%</span>
          </div>
        ))}
      </div>
      {info.games.map((g, i) => {
        const st = state?.games[i]?.state ?? "pending";
        const settled = history.find((it) => it.kind === "settled" && it.game === i);
        return (
          <div key={i} className="game">
            <div className="row">
              <span>
                {g.kickoff ? `${g.away} @ ${g.home}` : `game ${i + 1}`}
              </span>
              <span className="muted">{st === "voided" ? "voided: refunded" : st === "settled" ? "final" : live?.game === i ? live.score.detail.toLowerCase() : g.kickoff ? whenDate(g.kickoff) : "matchup to come"}</span>
            </div>
            {live?.game === i && !settled && <LiveGame g={g} score={live.score} pending={live.pending} last={i === info.games.length - 1} who={who} />}
            {settled?.kind === "settled" &&
              [0, 1, 2, 3].map((k) => {
                const paid = history.find((it) => it.kind === "paid" && it.game === i && it.payout === k);
                const rolled = history.find((it) => it.kind === "rolled" && it.game === i && it.payout === k);
                const refund = k === 3 && history.some((it) => it.kind === "paid" && it.game === i && it.payout === 5);
                return (
                  <div key={k} className="row small result">
                    <span className="muted">
                      {PAYOUT_NAMES[k]} · <Score team={g.away} points={settled.away[k]} />, <Score team={g.home} points={settled.home[k]} />
                    </span>
                    <span>
                      square {pair(settled.squares[k])} ·{" "}
                      {paid?.kind === "paid" ? `${usd(paid.amount)} to ${who(paid.who)}` : rolled?.kind === "rolled" ? `unsold, ${usd(rolled.amount)} rolls on` : refund ? "unsold, refunded to all" : ""}
                    </span>
                  </div>
                );
              })}
          </div>
        );
      })}
      {state && state.carry > 0n && <p className="small green">{usd(state.carry)} is rolling into the next payout.</p>}
    </section>
  );
}

/** Game i's part of the pot, as the contract works it out. */
const gameShare = (pot: bigint, i: number, n: number): bigint => (pot * BigInt(i + 1)) / BigInt(n) - (pot * BigInt(i)) / BigInt(n);

/** A payout the game in play has decided, as a proof of the score so far would pay it. Unofficial until then. */
interface Pending {
  game: number;
  payout: number;
  square: number;
  /** Null when the square is unsold: the amount rolls on (or, for the board's last payout, is refunded to all). */
  holder: string | null;
  amount: bigint;
  home: number;
  away: number;
}

function pendingPayouts(score: LiveScore, state: BoardState, game: number, games: number): Pending[] {
  const share = gameShare(state.pot, game, games);
  const first = share / 10n;
  const mid = share / 5n;
  const at = score.home.length - 1;
  let carry = state.carry;
  const out: Pending[] = [];
  for (let k = 0; k < score.decided; k++) {
    // The final counts overtime: it is the last total, whatever the period.
    const p = k === 3 ? at : k;
    if (score.home[p] === undefined || score.away[p] === undefined) break;
    const square = (score.home[p] % 10) * 10 + (score.away[p] % 10);
    const amount = (k === 0 ? first : k < 3 ? mid : share - first - 2n * mid) + carry;
    const holder = state.squares[square]?.holder ?? null;
    carry = holder ? 0n : amount;
    out.push({ game, payout: k, square, holder, amount, home: score.home[p], away: score.away[p] });
  }
  return out;
}

/** A game in play: the score now, then each decided payout with its square and what a proof of this score would pay. */
function LiveGame({ g, score, pending, last, who }: { g: GameInfo; score: LiveScore; pending: Pending[]; last: boolean; who: (a: string | null) => string }) {
  const at = score.home.length - 1;
  return (
    <>
      {score.state === "in" && at >= 0 && (
        <div className="row small">
          <span>
            now · <Score team={g.away} points={score.away[at]} />, <Score team={g.home} points={score.home[at]} />
          </span>
        </div>
      )}
      {pending.map((p) => (
        <div key={p.payout} className="row small result">
          <span className="muted">
            {PAYOUT_NAMES[p.payout]} · <Score team={g.away} points={p.away} />, <Score team={g.home} points={p.home} />
          </span>
          <span>
            square {pair(p.square)} · {p.holder ? `${usd(p.amount)} to ${who(p.holder)}` : last && p.payout === 3 ? "unsold, refunded to all" : `unsold, ${usd(p.amount)} rolls on`}
          </span>
        </div>
      ))}
      {pending.length > 0 && <div className="small muted">Not paid yet: payouts go out once the final score is proven.</div>}
    </>
  );
}

const spot = (id: number): string => `away ${id % 10} : home ${Math.floor(id / 10)}`;

function Feed({ history, who, info, all }: { history: Item[]; who: (a: string | null) => string; info: BoardInfo; all?: boolean }) {
  const shown = history.filter((it) => it.kind !== "settled" && !(it.kind === "paid" && it.payout === 5));
  const last = (all ? shown : shown.slice(-10)).reverse();
  return (
    <section className={all ? "card feed legal" : "card feed"}>
      {all ? <h1>Activity</h1> : <div className="small muted">latest</div>}
      {all && <p className="small muted">{info.name} · every bid, payout and refund, newest first</p>}
      {last.length === 0 && <p className="small muted">Nothing yet.</p>}
      {last.map((it) => (
        <div key={`${it.tx}-${it.index}`} className="small">
          <a className="muted" href={`${chain.explorer}/tx/${it.tx}`} target="_blank" rel="noreferrer">
            {it.tx.slice(0, 6)}…{it.tx.slice(-2)}
          </a>{" "}
          {it.kind === "bid" && (
            <>
              {who(it.who)} → {spot(it.square)} at {usd(it.price)}
              {it.outbid && it.outbid !== it.who ? `, over ${who(it.outbid)}` : ""}
            </>
          )}
          {it.kind === "paid" && (
            <>
              {gameName(info, it.game)} {PAYOUT_NAMES[it.payout]?.toLowerCase()}: {usd(it.amount)} to {who(it.who)} ({spot(it.square)})
            </>
          )}
          {it.kind === "rolled" && (
            <>
              {gameName(info, it.game)} {PAYOUT_NAMES[it.payout]?.toLowerCase()}: {spot(it.square)} unsold, {usd(it.amount)} rolls on
            </>
          )}
          {it.kind === "voided" && (
            <>
              {gameName(info, it.game)} voided: {usd(it.amount)} refunded
            </>
          )}
        </div>
      ))}
      {!all && shown.length > 0 && (
        <Link to={info.key === current.key ? "/activity" : `/board/${info.key}/activity`} className="small">
          all activity ({shown.length}) →
        </Link>
      )}
    </section>
  );
}
