# Writes site/src/shares.json: each square's share of a game's payouts under 10/20/20/50, from the same games as
# model.py. Index is home digit * 10 + away digit; the 100 numbers add up to 1. The site multiplies a share by the
# pot to show a square's fair price.
# Usage: python3 model/shares.py
import json, os

here = os.path.dirname(__file__)
games = json.load(open(os.path.join(here, 'data', 'games.json')))
W = [0.1, 0.2, 0.2, 0.5]
v = [0.0] * 100
for g in games:
    h = a = 0
    for k in range(3):
        h += g['home'][k]; a += g['away'][k]
        v[h % 10 * 10 + a % 10] += W[k]
    v[sum(g['home']) % 10 * 10 + sum(g['away']) % 10] += W[3]
v = [round(x / len(games), 6) for x in v]
out = os.path.join(here, '..', 'site', 'src', 'shares.json')
json.dump({'games': len(games), 'seasons': '2015-2025', 'weights': W, 'shares': v}, open(out, 'w'))
print('sum', round(sum(v), 4), 'max', max(v), 'at', v.index(max(v)), 'min', min(v))
