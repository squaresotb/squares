// Makes a board's config file from ESPN event ids: looks each game up at ESPN (teams, home and away, kickoff) and
// finds the same game at BALLDONTLIE by its teams and day. Nothing is deployed and nothing is sent.
//
//   node new-board.mjs <key> "<name>" --opens <time> --closes <time> [--about "<line>"] [--minimums <board file>]
//                      <ESPN event> [<ESPN event> ...]
//
// Times are ISO, such as 2027-01-12T01:10:00Z. Games are written in kickoff order. Opening bids are copied from
// --minimums (default ../boards/xmas26.json). Writes ../boards/<key>.json (never over an existing file) and prints
// the lines to add to games.mjs and the team names the site needs.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { bdlKey } from './gameproof.mjs'

const argv = process.argv.slice(2)
const opt = (name) => {
  const i = argv.indexOf(`--${name}`)
  return i < 0 ? null : argv.splice(i, 2)[1]
}
const opens = opt('opens')
const closes = opt('closes')
const about = opt('about')
const minimumsFrom = opt('minimums') ?? new URL('../boards/xmas26.json', import.meta.url).pathname
const [key, name, ...events] = argv
const fail = (m) => {
  console.error(m)
  process.exit(1)
}
if (!key || !name || !events.length || !opens || !closes) fail('usage: node new-board.mjs <key> "<name>" --opens <time> --closes <time> <ESPN event> ...')
if (!/^[a-z0-9]+$/.test(key)) fail('the key is lowercase letters and digits only')
const out = new URL(`../boards/${key}.json`, import.meta.url).pathname
if (existsSync(out)) fail(`${out} exists already`)
const secs = (t) => {
  const s = Math.floor(new Date(t).getTime() / 1000)
  if (!Number.isFinite(s)) fail(`not a time: ${t}`)
  return s
}
const json = async (url, headers = {}) => {
  const res = await fetch(url, { headers: { accept: 'application/json', ...headers }, signal: AbortSignal.timeout(30_000) })
  if (!res.ok) fail(`${url}: HTTP ${res.status}`)
  return res.json()
}

const games = []
for (const ev of events) {
  const c = (await json(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${ev}`)).header.competitions[0]
  const side = (s) => c.competitors.find((x) => x.homeAway === s)?.team
  const [home, away] = [side('home'), side('away')]
  if (!home?.id || !away?.id || Number(home.id) <= 0 || Number(away.id) <= 0) fail(`ESPN event ${ev}: the teams aren't set yet`)
  if (c.timeValid === false) fail(`ESPN event ${ev}: the kickoff time isn't set yet`)
  games.push({ ev: Number(ev), home, away, kickoff: secs(c.date) })
}
games.sort((a, b) => a.kickoff - b.kickoff)

// The same games at BALLDONTLIE: asked for by day (a day either side, since its days aren't UTC days), matched by the
// two teams' full names.
const day = (s) => new Date(s * 1000).toISOString().slice(0, 10)
const days = [...new Set(games.flatMap((g) => [g.kickoff - 86400, g.kickoff, g.kickoff + 86400].map(day)))]
const listed = (await json(`https://api.balldontlie.io/nfl/v1/games?per_page=100&${days.map((d) => `dates[]=${d}`).join('&')}`, { Authorization: bdlKey() })).data
for (const g of games) {
  const found = listed.filter((b) => b.home_team.full_name === g.home.displayName && b.visitor_team.full_name === g.away.displayName)
  if (found.length !== 1) fail(`BALLDONTLIE lists ${found.length} games for ${g.away.displayName} at ${g.home.displayName} around ${day(g.kickoff)}; it needs to be exactly one`)
  const b = found[0]
  if (Math.abs(secs(b.date) - g.kickoff) > 3600) fail(`the sources disagree on the kickoff of ${g.away.abbreviation} @ ${g.home.abbreviation}: ESPN ${day(g.kickoff)}, BALLDONTLIE ${b.date}`)
  g.bdl = b
}

if (secs(closes) <= secs(opens)) fail('bidding closes before it opens')
if (secs(closes) > games[0].kickoff) fail(`bidding closes after the first kickoff (${new Date(games[0].kickoff * 1000).toISOString()})`)
const minimums = JSON.parse(readFileSync(minimumsFrom, 'utf8')).minimums
if (minimums?.length !== 100) fail(`${minimumsFrom} has no list of 100 opening bids`)

const rows = (list, n) => Array.from({ length: list.length / n }, (_, i) => `  ${list.slice(i * n, i * n + n).join(', ')}`).join(',\n')
const file = `{
 "name": ${JSON.stringify(name)},
 "about": ${JSON.stringify(about ?? '')},
 "biddingOpens": ${secs(opens)},
 "biddingCloses": ${secs(closes)},
 "resultWait": 432000,
 "minimums": [
${rows(minimums, 10)}
 ],
 "games": [
${games.map((g) => `  ${JSON.stringify({ espnEvent: g.ev, espnHome: Number(g.home.id), espnAway: Number(g.away.id), bdlGame: g.bdl.id, bdlHome: g.bdl.home_team.id, bdlAway: g.bdl.visitor_team.id, kickoff: g.kickoff }).replace(/([:,])/g, '$1 ').replace(/ $/, '')}`).join(',\n')}
 ]
}
`
JSON.parse(file)
writeFileSync(out, file)
console.log(`Wrote ${out}\n`)
for (const g of games) console.log(`  ${g.away.abbreviation} @ ${g.home.abbreviation}  ${new Date(g.kickoff * 1000).toISOString()}`)
console.log('\nAdd to games.mjs:')
for (const g of games) {
  const id = `${key}-${g.away.abbreviation}-${g.home.abbreviation}`.toLowerCase()
  console.log(`  '${id}': { espn: [${g.ev}, ${g.home.id}, ${g.away.id}], bdl: [${g.bdl.id}, ${g.bdl.home_team.id}, ${g.bdl.visitor_team.id}], kickoff: '${new Date(g.kickoff * 1000).toISOString().replace('.000Z', 'Z')}' },`)
}
console.log('\nTeam names the site shows (ESPN id: name):')
console.log(`  ${[...new Set(games.flatMap((g) => [g.home, g.away]).map((t) => `${t.id}: "${t.abbreviation}"`))].join(', ')}`)
process.exit(0)
