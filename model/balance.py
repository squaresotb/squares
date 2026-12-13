# Squares: comparing rule options for balance. Same data as model.py.
#   A. Payout weights: how concentrated square values are, and how much of a small board is worth buying
#   B. Weekly boards: where an unsold winner's share goes, and what that does to the rollover over a season
# Usage: python3 model/balance.py
import json, os, random

games = json.load(open(os.path.join(os.path.dirname(__file__), 'data', 'games.json')))
N = len(games)


def cum(g):
    """Winning square (home digit * 10 + away digit) at the end of Q1, Q2, Q3 and the final."""
    h = a = 0
    out = []
    for k in range(3):
        h += g['home'][k]; a += g['away'][k]
        out.append(h % 10 * 10 + a % 10)
    out.append(sum(g['home']) % 10 * 10 + sum(g['away']) % 10)
    return out


CUM = [cum(g) for g in games]
mirror = lambda s: s % 10 * 10 + s // 10


def events(weights, reverse=0.0):
    """Per game, the payouts in order as (share of the game's pot, square). `reverse` pays that part of each
    payout to the mirrored square (away digit, home digit)."""
    out = []
    for w in CUM:
        ev = []
        for k in range(4):
            if weights[k] == 0:
                continue
            if reverse:
                ev.append((weights[k] * (1 - reverse), w[k]))
                ev.append((weights[k] * reverse, mirror(w[k])))
            else:
                ev.append((weights[k], w[k]))
        out.append(ev)
    return out


def base_shares(EV):
    v = [0.0] * 100
    for ev in EV:
        for wt, s in ev:
            v[s] += wt / N
    return v


random.seed(7)
PICKS = [[random.randrange(N) for _ in range(4)] for _ in range(20000)]


def board_shares(EV, sold, ng=4):
    """Holiday-style board: rollover inside the board, fallback to earlier payouts of the last game, then pro rata."""
    direct = [0.0] * 100
    pro = 0.0
    for pick in PICKS:
        carry = 0.0
        for gi in range(ng):
            ev = EV[pick[gi]]
            last = len(ev) - 1
            for k, (wt, s) in enumerate(ev):
                amt = wt / ng + carry
                if sold[s]:
                    direct[s] += amt; carry = 0.0
                elif gi == ng - 1 and k == last:
                    for j in range(last - 1, -1, -1):
                        if sold[ev[j][1]]:
                            direct[ev[j][1]] += amt; break
                    else:
                        pro += amt
                    carry = 0.0
                else:
                    carry = amt
    n = len(PICKS)
    f = pro / n
    return [d / n / (1 - f) if f < 1 else 0.0 for d in direct]


def board_eq(EV, pot, minbid):
    sold = [True] * 100
    while True:
        v = board_shares(EV, sold)
        bad = sorted((s for s in range(100) if sold[s] and v[s] * pot < minbid), key=lambda s: v[s])
        if not bad:
            return sold, v
        for s in bad[:max(1, len(bad) // 2)]:
            sold[s] = False


print(f'{N} games\n')
print('A. Payout weights (Q1/half/Q3/final). "Even squares" = how many equally valuable squares the board behaves like.')
print('   Sold counts are squares worth the minimum at fair prices on a 4-game board.')
print('   weights            reverse  top square  top 10   even squares  sold: $200 pot/$2 min   $200/$1   $400/$2   $400/$1')
OPTIONS = [
    ('20/20/20/40 (now)', [.2, .2, .2, .4], 0),
    ('25/25/25/25', [.25, .25, .25, .25], 0),
    ('10/20/20/50', [.1, .2, .2, .5], 0),
    ('0/25/25/50', [0, .25, .25, .5], 0),
    ('0/30/0/70', [0, .3, 0, .7], 0),
    ('0/0/0/100', [0, 0, 0, 1], 0),
    ('20/20/20/40', [.2, .2, .2, .4], 0.5),
    ('10/20/20/50', [.1, .2, .2, .5], 0.5),
]
for label, wts, rev in OPTIONS:
    EV = events(wts, rev)
    v = base_shares(EV)
    top = sorted(v, reverse=True)
    neff = 1 / sum(x * x for x in v)
    counts = [sum(board_eq(EV, pot, mb)[0]) for pot, mb in ((200, 2), (200, 1), (400, 2), (400, 1))]
    print(f'   {label:18} {"50%" if rev else " - ":7}  {top[0]*100:5.2f}%      {sum(top[:10])*100:4.0f}%    {neff:5.1f}         '
          f'{counts[0]:3}                      {counts[1]:3}       {counts[2]:3}       {counts[3]:3}')

# ---------------------------------------------------------------------------------------------------------
# B. Weekly boards over a season
# ---------------------------------------------------------------------------------------------------------
WK = events([.2, .2, .2, .4])
vb = base_shares(WK)


def week(sold, w, rule):
    """One weekly game. Returns (paid out, leaving for next week) as shares of the week's total T.
    rule 'next': an unsold winner's share goes to next week (the current design).
    rule 'inweek': it rolls to the next payout this week; only an unsold final leaves.
    rule 'stay': as inweek, and an unsold final falls back to the Q3, Q2, Q1 square; leaves only if none is sold."""
    paid = carry = out = 0.0
    for k, wt in enumerate((.2, .2, .2, .4)):
        amt = wt + carry
        carry = 0.0
        if sold[w[k]]:
            paid += amt
        elif rule == 'next':
            out += amt
        elif k < 3:
            carry = amt
        elif rule == 'stay' and any(sold[w[j]] for j in range(3)):
            paid += amt
        else:
            out += amt
    return paid, out


def week_shares(sold, rule):
    v = [0.0] * 100
    leak = 0.0
    for w in CUM:
        carry = 0.0
        for k, wt in enumerate((.2, .2, .2, .4)):
            amt = wt + carry
            carry = 0.0
            if sold[w[k]]:
                v[w[k]] += amt / N
            elif rule == 'next':
                leak += amt / N
            elif k < 3:
                carry = amt
            else:
                for j in (2, 1, 0):
                    if rule == 'stay' and sold[w[j]]:
                        v[w[j]] += amt / N; break
                else:
                    leak += amt / N
    return v, leak


_cache = {}


def week_eq(T, minbid, rule):
    """Squares worth the minimum at fair prices when the week's total (bids + rollover in) is T."""
    key = (round(T / 10), minbid, rule)
    if key not in _cache:
        T = max(10, key[0] * 10)
        sold = [True] * 100
        while True:
            v, leak = week_shares(sold, rule)
            bad = sorted((s for s in range(100) if sold[s] and v[s] * T < minbid), key=lambda s: v[s])
            if not bad:
                break
            for s in bad[:max(1, len(bad) // 2)]:
                sold[s] = False
        _cache[key] = (sold, leak)
    return _cache[key]


print('\nB1. Weekly board: expected share of the week\'s total that leaves for next week, at fair prices')
print('    rule     min   T=$100   $200   $300   $400   $600   $800   | largest rollover with a break-even pot')
for rule in ('next', 'inweek', 'stay'):
    for mb in (2, 1):
        row = [week_eq(T, mb, rule)[1] for T in (100, 200, 300, 400, 600, 800)]
        best = max((T * week_eq(T, mb, rule)[1], T) for T in range(20, 3000, 10))
        print(f'    {rule:7}  ${mb}   ' + '  '.join(f'{x*100:5.1f}%' for x in row) + f'   | ${best[0]:.0f} (at T = ${best[1]})')

print('\nB2. A 17-week season with the same bidders putting in a fixed amount each week (20,000 seasons).')
print('    "moved" = share of all money bid that was paid out in a later week than it was bid.')
print('    rule     min  bids/wk  avg rollover in  weeks with rollover > $100  biggest (95th pct)  week-17 jackpot avg  moved')
random.seed(11)
for rule in ('next', 'inweek', 'stay'):
    for mb, P in ((2, 200), (2, 400), (1, 200)):
        rs = []; big = 0; jack = []; moved = 0.0; n = 0
        for _ in range(20000):
            R = 0.0
            for wk in range(1, 18):
                T = P + R
                if wk == 17:
                    jack.append(R)
                    break
                rs.append(R); n += 1
                big += R > 100
                sold, _ = week_eq(T, mb, rule)
                _, out = week(sold, CUM[random.randrange(N)], rule)
                R = T * out
                moved += R
        rs.sort()
        print(f'    {rule:7}  ${mb}   ${P:<6}  ${sum(rs)/len(rs):6.2f}          {big/n*100:5.1f}%                      ${rs[int(len(rs)*.95)]:6.0f}'
              f'              ${sum(jack)/len(jack):6.2f}              {moved/(n*P)*100:4.1f}%')

# ---------------------------------------------------------------------------------------------------------
# C. Weekly three-game board (Thursday, Sunday, Monday night), 10/20/20/50, $1 minimum: where unsold shares go
# ---------------------------------------------------------------------------------------------------------
EV3 = events([.1, .2, .2, .5])
random.seed(5)
PICK3 = [[random.randrange(N) for _ in range(3)] for _ in range(30000)]


def week3(sold, rule):
    """rule 'roll': next payout on the board. 'last': the board's last payout (Monday's final).
    'leave': out of the board (to next week). Returns (share per square, share leaving, share paid at Monday's final)."""
    direct = [0.0] * 100
    pro = out = lastpay = 0.0
    for pick in PICK3:
        carry = pool = 0.0
        for gi in range(3):
            ev = EV3[pick[gi]]
            for k, (wt, s) in enumerate(ev):
                end = gi == 2 and k == 3
                amt = wt / 3 + carry + (pool if end else 0.0)
                carry = 0.0
                if end:
                    lastpay += amt
                if sold[s]:
                    direct[s] += amt
                elif rule == 'leave':
                    out += amt
                elif end:
                    for j in (2, 1, 0):
                        if sold[ev[j][1]]:
                            direct[ev[j][1]] += amt; break
                    else:
                        pro += amt
                elif rule == 'roll':
                    carry = amt
                else:
                    pool += amt
    n = len(PICK3)
    f = pro / n
    return [d / n / (1 - f) if f < 1 else 0.0 for d in direct], out / n, lastpay / n


def week3_eq(T, rule, minbid=1):
    sold = [True] * 100
    while True:
        v, out, lastpay = week3(sold, rule)
        bad = sorted((s for s in range(100) if sold[s] and v[s] * T < minbid), key=lambda s: v[s])
        if not bad:
            return sold, v, out, lastpay
        for s in bad[:max(1, len(bad) // 2)]:
            sold[s] = False


print('\nC. Weekly board of three games, 10/20/20/50, $1 minimum. An unsold winner\'s share goes to:')
print('   rule                        pot    squares worth buying  top square price  top 10 share of value  leaves the week  paid at Monday final')
for rule, label in (('roll', 'next payout on the board'), ('last', "Monday's final (jackpot)"), ('leave', 'next week')):
    for T in (100, 200, 400):
        sold, v, out, lastpay = week3_eq(T, rule)
        vs = sorted((v[s] for s in range(100) if sold[s]), reverse=True)
        tot = sum(vs)
        print(f'   {label:26}  ${T:<5} {sum(sold):3}                   ${vs[0]*T:6.2f}           {sum(vs[:10])/tot*100:4.0f}%'
              f'                  {out*100:5.1f}%           {lastpay*100:5.1f}%')
