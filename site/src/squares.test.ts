import { expect, test } from "vitest";
import { SHARES, countdown, fair, soldShare, fairText, heat, nextBid, pair, parseBid, due, usd, when, whenDate } from "./squares";

test("the share table covers the board and adds up", () => {
  expect(SHARES.length).toBe(100);
  expect(SHARES.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 3);
  expect(SHARES.indexOf(Math.max(...SHARES))).toBe(70);
});

test("fair price is the pot times the share among the sold squares", () => {
  const board = SHARES.map((_, id) => ({ holder: id === 70 || id === 0 ? "0xa" : null }));
  const sold = soldShare(board);
  expect(sold).toBeCloseTo(SHARES[70] + SHARES[0], 9);
  // The sold squares' fair prices add up to the pot.
  expect(Number(fair(70, 400_000_000n, sold) + fair(0, 400_000_000n, sold))).toBeCloseTo(400_000_000, -1);
  // Every square sold: the plain share of the pot.
  expect(Number(fair(70, 400_000_000n, 1))).toBeCloseTo(400_000_000 * SHARES[70], -1);
  // An open square is priced as if it sold at its least bid; the first one on an empty board is worth that bid.
  expect(fair(22, 0n, 0, 3_000_000n)).toBe(3_000_000n);
  expect(fair(33, 400_000_000n, sold, 6_000_000n)).toBe((406_000_000n * BigInt(Math.round(SHARES[33] * 1e6))) / (BigInt(Math.round(sold * 1e6)) + BigInt(Math.round(SHARES[33] * 1e6))));
  expect(fair(22, 0n, 0)).toBe(0n);
  expect(fairText(21_400_000n)).toBe("$21");
  expect(fairText(400_000n)).toBe("40¢");
  expect(fairText(999_000n)).toBe("99¢");
  expect(fairText(4_000n)).toBe("<1¢");
});

test("squares are named away digit first", () => {
  expect(pair(70)).toBe("0-7");
  expect(pair(7)).toBe("7-0");
  expect(heat(70)).toBe(2);
  expect(heat(22)).toBe(0);
});

test("bids are whole dollars at or above the least allowed", () => {
  expect(nextBid(0n)).toBe(1_000_000n);
  expect(nextBid(34_000_000n)).toBe(35_000_000n);
  expect(parseBid("35", 35_000_000n)).toBe(35_000_000n);
  expect(parseBid("$40", 35_000_000n)).toBe(40_000_000n);
  expect(parseBid("34", 35_000_000n)).toBeNull();
  expect(parseBid("35.5", 35_000_000n)).toBeNull();
  expect(parseBid("", 1_000_000n)).toBeNull();
});

test("a raise of your own square costs only the difference", () => {
  expect(due(40_000_000n, 34_000_000n)).toBe(6_000_000n);
  expect(due(40_000_000n, 0n)).toBe(40_000_000n);
});

test("money and time read plainly", () => {
  expect(usd(34_000_000n)).toBe("$34");
  expect(usd(1_234_500_000n)).toBe("$1,234.50");
  expect(usd(19_999_998n)).toBe("$20");
  expect(countdown(101_529)).toBe("1d 04:12:09");
  expect(countdown(59)).toBe("00:00:59");
  expect(when(1798161300)).toBe("Thu 8:15 pm ET");
  expect(whenDate(1797556200)).toBe("Thu Dec 17, 8:10 pm ET");
});
