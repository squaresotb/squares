# The rule as decided 2026-12-12: 10/20/20/50, $1 minimum, an unsold winner's share rolls to the next payout through
# the games; an unsold last final is refunded by price. How often the refund happens and how the last final grows.
# Usage: python3 model/chain.py
import json, os, random
games = json.load(open(os.path.join(os.path.dirname(__file__), 'data', 'games.json')))
N = len(games); WT = (.1, .2, .2, .5)
def cum(g):
    h = a = 0; out = []
    for k in range(3):
        h += g['home'][k]; a += g['away'][k]; out.append(h % 10 * 10 + a % 10)
    out.append(sum(g['home']) % 10 * 10 + sum(g['away']) % 10); return out
CUM = [cum(g) for g in games]
random.seed(3)
def run(ng, sold, picks):
    direct = [0.0] * 100; refund = 0.0; hits = 0; lastpay = []; 
    for pick in picks:
        carry = 0.0
        for gi in range(ng):
            w = CUM[pick[gi]]
            for k in range(4):
                amt = WT[k] / ng + carry; carry = 0.0
                end = gi == ng - 1 and k == 3
                if end: lastpay.append(amt)
                if sold[w[k]]: direct[w[k]] += amt
                elif end: refund += amt; hits += 1
                else: carry = amt
    n = len(picks); f = refund / n
    return [d / n / (1 - f) for d in direct], hits / n, f, lastpay
def eq(ng, T, picks):
    sold = [True] * 100
    while True:
        v, hit, f, lp = run(ng, sold, picks)
        bad = sorted((s for s in range(100) if sold[s] and v[s] * T < 1), key=lambda s: v[s])
        if not bad: return sold, v, hit, f, lp
        for s in bad[:max(1, len(bad) // 2)]: sold[s] = False
print('games  pot    squares worth $1  last final unsold (refund)  avg refunded  last final: typical   1 in 10 boards at least   normal share')
for ng in (3, 4):
    picks = [[random.randrange(N) for _ in range(ng)] for _ in range(30000)]
    for T in (100, 200, 400, 800):
        sold, v, hit, f, lp = eq(ng, T, picks)
        lp.sort()
        print(f'{ng}      ${T:<5} {sum(sold):3}               {hit*100:5.1f}%                      {f*100:4.1f}% of pot   '
              f'${lp[len(lp)//2]*T:6.2f}              ${lp[int(len(lp)*.9)]*T:6.2f}                   ${.5/ng*T:6.2f}')
