# Squares economics, from real results (model/data/games.json, 2015-2025 regular seasons).
# A square is home digit * 10 + away digit. Payout weights per game: 20% Q1, Q2, Q3 and 40% final (with overtime).
# Usage: python3 model/model.py
import json, os, random

games = json.load(open(os.path.join(os.path.dirname(__file__), 'data', 'games.json')))
WT = [0.2, 0.2, 0.2, 0.4]
name = lambda s: f'{s // 10}-{s % 10}'


def winners(g):
    h = a = 0
    out = []
    for k in range(3):
        h += g['home'][k]; a += g['away'][k]
        out.append(h % 10 * 10 + a % 10)
    out.append(sum(g['home']) % 10 * 10 + sum(g['away']) % 10)
    return out


W = [winners(g) for g in games]
N = len(W)
# p[k][s]: how often square s wins payout k
p = [[0.0] * 100 for _ in range(4)]
for w in W:
    for k in range(4):
        p[k][w[k]] += 1 / N
base = [sum(WT[k] * p[k][s] for k in range(4)) for s in range(100)]  # share of a game's pot, all squares sold
order = sorted(range(100), key=lambda s: -base[s])

print(f'{N} games')
print('\n1. What a square is worth: share of the pot when all 100 are sold (also the fair price per $100 of pot)')
print('   square  share    Q1     half   Q3     final')
for s in order[:10] + order[-5:]:
    print(f'   {name(s):6} {base[s]*100:5.2f}%  ' + '  '.join(f'{p[k][s]*100:5.2f}' for k in range(4)))
top10 = sum(base[s] for s in order[:10]); top25 = sum(base[s] for s in order[:25])
print(f'   top 10 squares hold {top10*100:.0f}% of the value, top 25 hold {top25*100:.0f}%, bottom 50 hold '
      f'{sum(base[s] for s in order[50:])*100:.1f}%;  best/worst = {base[order[0]]/base[order[-1]]:.0f}x')
never = [name(s) for s in range(100) if base[s] == 0]
print(f'   squares that never won anything in the sample: {never or "none"}')

# ---------------------------------------------------------------------------------------------------------
# 2. Holiday board (rollover stays inside the board, fallback at the end): value shares for a set of sold squares
# ---------------------------------------------------------------------------------------------------------
random.seed(7)
NG = 4
BOARDS = [[W[random.randrange(N)] for _ in range(NG)] for _ in range(40000)]


def holiday(sold):
    """Returns (share per square, share paid through rollover, chance the end fallback is used, chance of pro rata)."""
    direct = [0.0] * 100
    rolled = pro = fb = 0.0
    for b in BOARDS:
        carry = 0.0
        for gi, w in enumerate(b):
            for k in range(4):
                amt = WT[k] / NG + carry
                s = w[k]
                if sold[s]:
                    direct[s] += amt; rolled += carry; carry = 0.0
                elif gi == NG - 1 and k == 3:
                    fb += 1
                    for j in (2, 1, 0):
                        if sold[w[j]]:
                            direct[w[j]] += amt; rolled += amt; break
                    else:
                        pro += amt
                else:
                    carry = amt
    n = len(BOARDS)
    f = pro / n
    v = [d / n / (1 - f) if f < 1 else 0 for d in direct]  # the pro-rata part follows the prices, which follow v
    return v, rolled / n, fb / n, f


def holiday_eq(pot, minbid):
    """The largest set of squares each worth at least the minimum bid at fair prices."""
    sold = [True] * 100
    while True:
        v, rolled, fb, f = holiday(sold)
        bad = sorted((s for s in range(100) if sold[s] and v[s] * pot < minbid), key=lambda s: v[s])
        if not bad:
            return sold, v, rolled, fb, f
        for s in bad[:max(1, len(bad) // 2)]:
            sold[s] = False


print('\n2. Christmas-style board (4 games, rollover inside the board): fair prices at each pot size')
print('   min bid  pot     squares sold  top square  10th    cheapest sold  paid via rollover  end fallback used')
for minbid in (2, 1):
    for pot in (100, 200, 400, 800, 1500, 3000):
        sold, v, rolled, fb, f = holiday_eq(pot, minbid)
        pr = sorted((v[s] * pot for s in range(100) if sold[s]), reverse=True)
        print(f'   ${minbid}       ${pot:<6} {sum(sold):3}           ${pr[0]:6.2f}    ${pr[min(9, len(pr)-1)]:6.2f}  ${pr[-1]:5.2f}'
              f'          {rolled*100:4.1f}%              {fb*100:4.1f}%')

# ---------------------------------------------------------------------------------------------------------
# 3. Flat prices: what a bidder who knows the table earns from bidders who don't
# ---------------------------------------------------------------------------------------------------------
print('\n3. If casual bidders hold all 100 squares at a flat price, a bidder who knows the table outbids by $1:')
for c in (2, 5, 10):
    pot = 100 * c
    take = [s for s in range(100) if base[s] * pot > c + 1]
    cost = len(take) * (c + 1)
    newpot = pot + len(take)
    ev = sum(base[s] for s in take) * newpot
    print(f'   flat ${c}: takes {len(take)} squares for ${cost}, expected payout ${ev:.0f} ({(ev/cost-1)*100:+.0f}%), '
          f'leaving the other {100-len(take)} squares worth {sum(base[s] for s in range(100) if s not in take)*newpot/((100-len(take))*c)*100:.0f}c per $1 paid')

# ---------------------------------------------------------------------------------------------------------
# 4. Weekly board: an unsold winner's share leaves for next week's pot
# ---------------------------------------------------------------------------------------------------------
print('\n4. Weekly board (one game; unsold winners roll to NEXT week). T = this week\'s bids + rollover coming in.')
print('   At fair prices a square is sold when T x share >= min bid. "leak" is the part of T expected to roll on.')
print('   Bidding is break-even only when the rollover coming in equals the leak.')
print('   min bid  T       sold  leak %  leak $  = rollover that supports this T   bids')
curve = {}
for minbid in (2, 1):
    for T in (50, 100, 150, 200, 300, 400, 600, 800, 1200, 2000, 3000, 5000):
        S = [s for s in range(100) if base[s] * T >= minbid]
        sig = sum(base[s] for s in S)
        curve[(minbid, T)] = T * (1 - sig)
        print(f'   ${minbid}       ${T:<6} {len(S):3}   {(1-sig)*100:5.1f}%  ${T*(1-sig):6.2f}                                   ${T*sig:7.2f}')
for minbid in (2, 1):
    best = max((T * (1 - sum(base[s] for s in range(100) if base[s] * T >= minbid)), T) for T in range(10, 8000, 5))
    full = min(T for T in range(10, 200000, 10) if all(base[s] * T >= minbid for s in range(100) if base[s] > 0))
    print(f'   min ${minbid}: the largest rollover with a break-even pot is ${best[0]:.0f} (at T = ${best[1]}); '
          f'every square that ever won is worth the minimum once T >= ${full}')

print('\n   Week with no rollover in, casual pot P: expected share of P that leaves for later weeks')
for minbid in (2, 1):
    for P in (100, 200, 400, 800):
        # squares sold if someone pays the minimum for anything worth it at this pot
        S = [s for s in range(100) if base[s] * P >= minbid]
        print(f'   min ${minbid}, pot ${P}: {len(S)} squares worth buying, {100*(1-sum(base[s] for s in S)):.0f}% of the pot expected to roll on')

# ---------------------------------------------------------------------------------------------------------
# 5. Week 17: the whole rollover goes to the final-score square, nothing leaves
# ---------------------------------------------------------------------------------------------------------
print('\n5. Week 17 jackpot J on the final-score square (all squares sold): fair price = share x pot + final% x J')
print('   Fair prices add up to pot + J, but prices paid ARE the pot: the gap is always J, however high bidding goes.')
for J in (100, 300, 1000):
    s0 = max(range(100), key=lambda s: p[3][s])
    print(f'   J = ${J}: {name(s0)} carries ${p[3][s0]*J:.2f} of jackpot value; '
          f'{sum(1 for s in range(100) if p[3][s]*J > 1)} squares carry more than $1 (so are always worth a $1 raise)')
