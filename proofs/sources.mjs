// Squares: the three requests a game is settled from. Each pattern pins the WHOLE response
// body from the blank line after the headers to the end, with no class that can match a hidden byte ("*") in a
// value that is read.
//   espnStatus(event)          ESPN: the game is final, and how many periods it had (4, or 5 with overtime)
//   espnLines(event, team)     ESPN: one team's points in each period
//   bdlGame(game, home, away)  BALLDONTLIE: the game is final, both teams' points in each quarter and overtime
const r = String.raw
const HEAD = r`^HTTP/1\.1 200 [^\r\n]*\r\n(?:[^\r\n]+\r\n)*\r\n`
// An id as the contract writes it: plain decimal digits. gen-templates.mjs passes a private-use character to mark
// where an id goes; that is left alone.
const id = (x) => {
  if (typeof x === 'string' && /^[\uE000-\uE002]$/u.test(x)) return x
  if (typeof x === 'number' && !Number.isSafeInteger(x)) throw new Error(`id ${x} is too large for a number; pass a string`)
  return BigInt(x).toString()
}
const params = (url, value) => ({
  url,
  method: 'GET',
  headers: { accept: 'application/json', 'User-Agent': 'reclaim/0.0.1' },
  responseMatches: [{ type: 'regex', value }],
  responseRedactions: [],
})
const ESPN = r`sports\.core\.api\.espn\.com/v2/sports/football/leagues/nfl/events`
const espnUrl = (ev, tail) =>
  `https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/events/${ev}/competitions/${ev}/${tail}`

// Final, after regulation (period 4, "Final") or overtime (period 5, "Final/OT" and an "altDetail").
export const espnStatus = (ev) => (
  (ev = id(ev)),
  params(
    espnUrl(ev, 'status'),
    HEAD +
      r`\{"\$ref":"http://${ESPN}/${ev}/competitions/${ev}/status\?lang=en&region=us","clock":0\.0,"displayClock":"0:00","period":(?<per>[45]),"type":\{"id":"3","name":"(?<st>STATUS_FINAL)","state":"post","completed":true,"description":"Final","detail":"Final(?:/OT)?","shortDetail":"Final(?:/OT)?"(?:,"altDetail":"OT")?\}\}$`,
  )
)

// One period of one team. ESPN states the points twice (value as p<n>, displayValue as d<n>). The attestor runs RE2,
// which has no backreferences, so the contract writes both from one number and a proof passes only if they agree.
const LINE = (ev, team, n) =>
  r`\{"\$ref":"http://${ESPN}/${ev}/competitions/${ev}/competitors/${team}/linescores/1/${n}\?lang=en&region=us","value":(?<p${n}>[0-9]{1,2})\.0,"displayValue":"(?<d${n}>[0-9]{1,2})","source":\{"id":"[0-9]+","description":"[^"*\\{}\[\]]*"\},"period":${n}\}`

export const espnLines = (ev, team) => (
  (ev = id(ev)), (team = id(team)),
  params(
    espnUrl(ev, `competitors/${team}/linescores`),
    HEAD +
      r`\{"count":(?<c>[45]),"pageIndex":1,"pageSize":25,"pageCount":1,"items":\[` +
      [1, 2, 3, 4].map((n) => LINE(ev, team, n)).join(',') +
      r`(?:,` + LINE(ev, team, 5) + r`)?\]\}$`,
  )
)

// A value that isn't read: null, a number, true/false, or a string with no escape, nesting or hidden byte.
const VAL = r`(?:null|true|false|-?[0-9]+|"[^"\\{}\[\]*]*")`
// The summary is free text and may hold an escaped quote, so escapes of a quote or backslash are allowed there.
const TEXT = r`(?:null|"(?:[^"\\{}\[\]*]|\\["\\])*")`
const TEAM = (key, t) =>
  r`"${key}":\{"id":${t},"conference":${VAL},"division":${VAL},"location":${VAL},"name":${VAL},"full_name":${VAL},"abbreviation":${VAL}\}`
// BALLDONTLIE writes a scoreless quarter as null, so each quarter is digits or null.
const PTS = r`(?:[0-9]{1,2}|null)`
const SIDE = (side, k) =>
  r`"${side}_score":(?<${k}s>[0-9]{1,3}),"${side}_q1":(?<${k}1>${PTS}),"${side}_q2":(?<${k}2>${PTS}),"${side}_q3":(?<${k}3>${PTS}),"${side}_q4":(?<${k}4>${PTS}),"${side}_ot":(?<${k}o>${PTS})`

export const bdlGame = (g, home, away) => (
  (g = id(g)), (home = id(home)), (away = id(away)),
  params(
    `https://api.balldontlie.io/nfl/v1/games/${g}`,
    HEAD +
      r`\{"data":\{"id":${g},"updated_at":${VAL},` +
      TEAM('visitor_team', away) + ',' + TEAM('home_team', home) +
      r`,"summary":${TEXT},"venue":${VAL},"week":[0-9]+,"date":${VAL},"season":[0-9]+,"postseason":(?:true|false),"status":${VAL},"status_state":"(?<st>final)",` +
      SIDE('home_team', 'h') + ',' + SIDE('visitor_team', 'v') + r`\}\}$`,
  )
)

// The values a proof extracts, read as the contract reads them.
const pts = (x) => (x === undefined || x === 'null' ? 0 : Number(x))
export const read = {
  espnLines: (x) => [1, 2, 3, 4, 5].slice(0, Number(x.c)).map((n) => pts(x[`p${n}`])),
  bdlGame: (x) => ({
    home: [x.h1, x.h2, x.h3, x.h4, x.ho].map(pts), homeScore: Number(x.hs),
    away: [x.v1, x.v2, x.v3, x.v4, x.vo].map(pts), awayScore: Number(x.vs),
  }),
}
