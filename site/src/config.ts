// The board the site shows. Its games and times come from the same config file the contract is deployed from
// (boards/), so the two can't drift apart; the names of the teams are only here.
import practice from "../../boards/practice.json";
import xmas26 from "../../boards/xmas26.json";
import { deployment } from "./deployment";

export interface GameInfo {
  home: string;
  away: string;
  /** Unix seconds. */
  kickoff: number;
}

export interface BoardInfo {
  key: string;
  name: string;
  /** One line on which games the board covers. */
  about: string;
  /** When bidding opens and closes, in Unix seconds. */
  opens: number;
  closes: number;
  games: GameInfo[];
  /** Each square's opening bid in whole dollars, by square number (home digit times ten plus away digit). */
  minimums: number[];
  /** The board contract and its first block, or null until it is deployed. */
  address: `0x${string}` | null;
  deployBlock: number;
  /** For a finished board: the block of its last payout, where its history ends. */
  endBlock: number | null;
}

// Team names by ESPN team id.
const TEAMS: Record<number, string> = {
  1: "ATL", 2: "BUF", 3: "CHI", 4: "CIN", 5: "CLE", 6: "DAL", 7: "DEN", 8: "DET", 9: "GB", 10: "TEN", 11: "IND", 12: "KC", 13: "LV", 14: "LAR", 15: "MIA", 16: "MIN", 17: "NE", 18: "NO", 19: "NYG", 20: "NYJ", 21: "PHI", 22: "ARI", 23: "PIT", 24: "LAC", 25: "SF", 26: "SEA", 27: "TB", 28: "WSH", 29: "CAR", 30: "JAX", 33: "BAL", 34: "HOU",
};

interface BoardFile {
  name: string;
  about?: string;
  biddingOpens: number;
  biddingCloses: number;
  games: { espnHome: number; espnAway: number; kickoff: number }[];
  minimums?: number[];
}

function make(key: string, file: BoardFile): BoardInfo {
  const deployed = deployment.boards[key];
  return {
    key,
    name: file.name,
    about: file.about ?? "",
    opens: deployed?.opens ?? file.biddingOpens,
    closes: deployed?.closes ?? file.biddingCloses,
    games: file.games.map((g, i) => ({ home: TEAMS[g.espnHome] ?? "Home", away: TEAMS[g.espnAway] ?? "Away", kickoff: deployed?.kickoffs?.[i] ?? g.kickoff })),
    minimums: file.minimums ?? Array<number>(100).fill(1),
    address: deployed?.board ?? null,
    deployBlock: deployed?.deployBlock ?? 0,
    endBlock: deployed?.endBlock ?? null,
  };
}

/** Every board, oldest first. The last one is the board the site opens on; the others are its history. */
export const boards: BoardInfo[] = [make("practice", practice), make("xmas26", xmas26)];
const newest: BoardInfo = boards[boards.length - 1];
/** Boards reached only by their own link (/board/<key>), never listed: the practice board. */
const UNLISTED = new Set(["practice"]);
/** True between boards: the newest board has finished and the next one isn't deployed yet. */
export const between: boolean = newest.endBlock !== null;
/**
 * The next board, shown on the home page between boards before its games are set: the opening bids, no contract.
 * A closing time or kickoff of 0 means "not set yet". Replace it with the real board file once the matchups are known.
 */
const UPCOMING: BoardInfo = {
  key: "next",
  name: "Wild Card 2027",
  about: "The six Wild Card games, January 16 to 18. Matchups are set Sunday night, January 10.",
  opens: 1799715600,
  closes: 0,
  games: Array.from({ length: 6 }, () => ({ home: "Home", away: "Away", kickoff: 0 })),
  minimums: newest.minimums,
  address: null,
  deployBlock: 0,
  endBlock: null,
};
/** The board the home page shows. */
export const current: BoardInfo = between ? UPCOMING : newest;
/** Shown between boards: what comes next, or "" when nothing is announced. */
export const NEXT_NOTE = "Next board: Wild Card weekend. Bidding opens Monday, January 11.";
/** Finished boards, newest first. */
export const past: BoardInfo[] = (between ? boards : boards.slice(0, -1)).filter((b) => !UNLISTED.has(b.key)).reverse();
export const boardFor = (key: string): BoardInfo | null => boards.find((b) => b.key === key) ?? null;

/** Each game's payouts as parts of its share of the pot: first quarter, half, third quarter, final. */
export const WEIGHTS = [10, 20, 20, 50] as const;
export const PAYOUT_NAMES = ["Q1", "Half", "Q3", "Final"] as const;
