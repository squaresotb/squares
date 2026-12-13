# Downloads regular-season NFL results with points per period from ESPN's scoreboard, 2015 to 2025 (the seasons
# since the extra-point change), into model/data/games.json. Usage: python3 model/fetch.py
import json, os, time, urllib.request

out = os.path.join(os.path.dirname(__file__), 'data')
os.makedirs(out, exist_ok=True)
games = []
for year in range(2015, 2026):
    for week in range(1, 19):
        url = f'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?seasontype=2&week={week}&dates={year}'
        for attempt in range(3):
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'curl/8'}), timeout=30) as r:
                    d = json.load(r)
                break
            except Exception as e:
                time.sleep(2)
        else:
            raise SystemExit(f'failed {year} week {week}')
        for e in d.get('events', []):
            c = e['competitions'][0]
            if c['status']['type']['name'] != 'STATUS_FINAL':
                continue
            side = {t['homeAway']: t for t in c['competitors']}
            h = [int(l['value']) for l in side['home'].get('linescores', [])]
            a = [int(l['value']) for l in side['away'].get('linescores', [])]
            if len(h) < 4 or len(a) < 4 or sum(h) != int(side['home']['score']) or sum(a) != int(side['away']['score']):
                continue
            games.append({'id': e['id'], 'year': year, 'week': week, 'home': h, 'away': a})
        time.sleep(0.25)
    print(year, len(games), flush=True)
json.dump(games, open(os.path.join(out, 'games.json'), 'w'))
