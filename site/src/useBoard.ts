// Keeps the board on screen current: its squares and pot, the connected wallet's money, and the event history.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Address } from "viem";
import { type BoardInfo } from "./config";
import { type BoardState, type Item, type Money, loadBoard, loadHistory, loadMoney } from "./data";

const EVERY = 6_000;

export interface Live {
  state: BoardState | null;
  money: Money | null;
  /** Oldest first. */
  history: Item[];
  /** True when the last read failed; the numbers shown are the last good ones. */
  stale: boolean;
  reload: () => void;
}

export function useBoard(board: BoardInfo, account: string | null): Live {
  const [state, setState] = useState<BoardState | null>(null);
  const [money, setMoney] = useState<Money | null>(null);
  const [history, setHistory] = useState<Item[]>([]);
  const [stale, setStale] = useState(false);
  const [tick, setTick] = useState(0);
  const cursor = useRef<bigint | null>(null);
  const shown = useRef(board.key);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    setMoney(null);
  }, [account]);

  useEffect(() => {
    const address = board.address;
    if (shown.current !== board.key) {
      // Another board: start again.
      shown.current = board.key;
      cursor.current = null;
      setState(null);
      setHistory([]);
    }
    let dead = false;
    let running = false;
    const read = async () => {
      if (running || document.hidden) return;
      running = true;
      try {
        if (!address) {
          // No board yet: only the wallet's money can be read.
          const m = account ? await loadMoney(account as Address, null) : null;
          if (!dead) setMoney(m);
          return;
        }
        const [s, m] = await Promise.all([loadBoard(address, board.games.length), account ? loadMoney(account as Address, address) : null]);
        const from = cursor.current === null ? BigInt(board.deployBlock) : cursor.current + 1n;
        const to = board.endBlock !== null && BigInt(board.endBlock) < s.block ? BigInt(board.endBlock) : s.block;
        if (dead) return;
        // The board goes on screen now; its history, which takes longer on a first visit, follows.
        setState(s);
        setMoney(m);
        const more = from <= to ? await loadHistory(address, from, to) : [];
        if (dead) return;
        setStale(false);
        cursor.current = to;
        if (more.length) setHistory((h) => [...h, ...more]);
      } catch {
        if (!dead) setStale(true);
      } finally {
        running = false;
      }
    };
    void read();
    const t = setInterval(read, EVERY);
    const onShow = () => void read();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      dead = true;
      clearInterval(t);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [board, account, tick]);

  return { state, money, history, stale, reload };
}

/** The current time in Unix seconds, updated every second. */
export function useNow(): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** A game's score while it is played, from the site's own Worker. Unofficial: only a proof settles a game. */
export interface LiveScore {
  state: string;
  detail: string;
  /** How many of the four payouts are decided. */
  decided: number;
  /** Each team's running total at the end of each period so far. */
  home: number[];
  away: number[];
}

/** The score of game `index` of a board, read every minute while `on`; null when there is none to show. */
export function useLiveScore(board: string, index: number, on: boolean): LiveScore | null {
  const [score, setScore] = useState<LiveScore | null>(null);
  useEffect(() => {
    setScore(null);
    if (!on) return;
    let dead = false;
    const read = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch(`/api/live/${board}/${index}`, { cache: "no-store" });
        if (!res.ok || dead) return;
        const s = (await res.json()) as LiveScore;
        setScore(s);
        // A final score no longer changes.
        if (s.state === "post") clearInterval(t);
      } catch {
        // The last score stays up.
      }
    };
    const t = setInterval(read, 60_000);
    void read();
    document.addEventListener("visibilitychange", read);
    return () => {
      dead = true;
      clearInterval(t);
      document.removeEventListener("visibilitychange", read);
    };
  }, [board, index, on]);
  return score;
}
