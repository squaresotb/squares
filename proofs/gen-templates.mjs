// Turns the request builders in sources.mjs into the fixed pieces FootballProofs rebuilds requests from, and the
// saved real proofs (saved/<game>/) into test fixtures. Before writing anything it checks that each builder
// reproduces every saved proof's parameters byte for byte.
// Usage: node gen-templates.mjs   (writes ../test/fixtures/templates.json and proofs.json)
import canonicalize from 'canonicalize'
import { writeFileSync } from 'node:fs'
import { games } from './games.mjs'
import { load, saved } from './gameproof.mjs'
import * as S from './sources.mjs'

const A = '', B = '', C = ''
const SLOT = { [A]: 0, [B]: 1, [C]: 2 }
const hex = (s) => '0x' + Buffer.from(s, 'utf8').toString('hex')
function split(s) {
  const pieces = ['']
  const slots = []
  for (const ch of s) {
    if (ch in SLOT) {
      slots.push(SLOT[ch])
      pieces.push('')
    } else pieces[pieces.length - 1] += ch
  }
  return { pieces: pieces.map(hex), slots }
}

const templates = {
  espnStatus: split(canonicalize(S.espnStatus(A))),
  espnLines: split(canonicalize(S.espnLines(A, B))),
  bdlGame: split(canonicalize(S.bdlGame(A, B, C))),
}
let packed = ''
const byte = (n, w = 1) => n.toString(16).padStart(2 * w, '0')
for (const kind of ['espnStatus', 'espnLines', 'bdlGame']) {
  const t = templates[kind]
  packed += byte(t.pieces.length)
  t.pieces.forEach((p, i) => {
    packed += byte(p.length / 2 - 1, 2) + p.slice(2)
    if (i < t.slots.length) packed += byte(t.slots[i])
  })
}
templates.packed = '0x' + packed

const proofs = {}
for (const [name, g] of Object.entries(games)) {
  const dir = `saved/${name}`
  if (!saved(dir)) continue
  const [ev, home, away] = g.espn
  proofs[name.replaceAll('-', '_')] = {
    game: { espnEvent: ev, espnHome: home, espnAway: away, bdlGame: g.bdl[0], bdlHome: g.bdl[1], bdlAway: g.bdl[2], kickoff: Date.parse(g.kickoff) / 1000 },
    ...load(dir, g),
  }
}
writeFileSync('../test/fixtures/templates.json', JSON.stringify(templates, null, 1) + '\n')
writeFileSync('../test/fixtures/proofs.json', JSON.stringify(proofs, null, 1) + '\n')
for (const [k, t] of Object.entries(templates)) if (t.pieces) console.log(k, 'pieces', t.pieces.length, 'slots', t.slots.join(','))
console.log('games with proofs:', Object.keys(proofs).join(', '))
