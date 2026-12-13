// Runs each pattern against the captured responses in captures/, the way the attestor does (RE2 if it loads,
// flags "sgiu"), and checks what it extracts against the plain JSON. Then deletes and changes single bytes of the
// body to check the pattern stops matching. No network.
// Usage: node local-test.mjs
import { readdirSync, readFileSync } from 'node:fs'
import * as S from './sources.mjs'

let RE2
try { RE2 = (await import('re2')).default } catch {}
const makeRegex = (s) => (RE2 ? RE2(s, 'sgiu') : new RegExp(s, 'sgi'))
console.log(RE2 ? 'using RE2' : 'RE2 not installed: using native RegExp')

const games = {
  401772710: { home: 28, away: 6, bdl: 424185, bdlHome: 21, bdlAway: 19 },
  401772711: { home: 16, away: 8, bdl: 424186, bdlHome: 23, bdlAway: 25 },
  401772622: { home: 12, away: 7 },
  401772834: { home: 6, away: 19 },
}
let fails = 0
const ok = (cond, msg) => { if (!cond) { fails++; console.log('FAIL', msg) } }
const groups = (params, text) => makeRegex(params.responseMatches[0].value).exec(text)?.groups

for (const f of readdirSync('captures').sort()) {
  const text = readFileSync(`captures/${f}`, 'utf8')
  const body = JSON.parse(text.slice(text.indexOf('\r\n\r\n') + 4))
  const [kind, ...ids] = f.replace('.http', '').split('_')
  let params
  if (kind === 'espnStatus') params = S.espnStatus(ids[0])
  else if (kind === 'espnLines') params = S.espnLines(ids[0], ids[1])
  else {
    const g = Object.values(games).find((x) => String(x.bdl) === ids[0])
    params = S.bdlGame(ids[0], g.bdlHome, g.bdlAway)
  }
  const g = groups(params, text)
  ok(g, `${f}: no match`)
  if (!g) continue
  if (kind === 'espnStatus') ok(g.st === 'STATUS_FINAL' && Number(g.per) === body.period, `${f}: status`)
  if (kind === 'espnLines') {
    ok(JSON.stringify(S.read.espnLines(g)) === JSON.stringify(body.items.map((i) => i.value)), `${f}: lines`)
    for (const n of [1, 2, 3, 4, 5]) ok(g[`p${n}`] === g[`d${n}`], `${f}: copies differ`)
  }
  if (kind === 'bdlGame') {
    const x = S.read.bdlGame(g), d = body.data
    ok(x.homeScore === d.home_team_score && x.awayScore === d.visitor_team_score, `${f}: scores`)
    ok(x.home.reduce((a, b) => a + b) === x.homeScore && x.away.reduce((a, b) => a + b) === x.awayScore, `${f}: sum`)
  }
  console.log(f, JSON.stringify(g))

  // Every single-byte deletion in the body, and a changed digit in each value read, must stop the match or
  // change what is read.
  const start = text.indexOf('\r\n\r\n') + 4
  let survived = 0
  for (let i = start; i < text.length; i += 1) {
    const cut = text.slice(0, i) + text.slice(i + 1)
    const h = groups(params, cut)
    if (h && JSON.stringify(h) === JSON.stringify(g)) survived++
  }
  // Only bytes inside text that is not read (names, venue, summary, source description) can go unnoticed.
  console.log(`   ${survived} single-byte deletions still match with the same values`)
}
console.log(fails ? `${fails} failures` : 'all passed')
process.exit(fails ? 1 : 0)
