// A game's four proofs: the requests, making and saving them, and reading saved ones into the values the contract
// takes. A game here is { espn: [event, home, away], bdl: [game, home, away] }.
import canonicalize from 'canonicalize'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import * as S from './sources.mjs'

export const KINDS = ['espnStatus', 'espnLinesHome', 'espnLinesAway', 'bdlGame']

export const requests = (g) => ({
  espnStatus: S.espnStatus(g.espn[0]),
  espnLinesHome: S.espnLines(g.espn[0], g.espn[1]),
  espnLinesAway: S.espnLines(g.espn[0], g.espn[2]),
  bdlGame: S.bdlGame(...g.bdl),
})

export const saved = (dir) => KINDS.every((k) => existsSync(`${dir}/${k}.json`))

// One saved proof as the contract's Claim (with the signature on its own), after checking that the request builder
// reproduces its parameters byte for byte.
function claim(file, expected) {
  const s = JSON.parse(readFileSync(file, 'utf8'))
  const c = s.claim
  if (canonicalize(expected) !== c.parameters) throw new Error(`${file}: the builder does not reproduce the saved proof`)
  return {
    provider: c.provider,
    parameters: c.parameters,
    context: c.context,
    identifier: c.identifier,
    owner: c.owner,
    timestampS: c.timestampS,
    epoch: c.epoch,
    signature: '0x' + Buffer.from(Object.values(s.signatures.claimSignature)).toString('hex'),
    witness: s.signatures.attestorAddress,
  }
}

// The saved proofs in `dir` as the contract's GameProof (each claim carries `signature`, not `signatures`).
export function load(dir, g) {
  const r = requests(g)
  const status = claim(`${dir}/espnStatus.json`, r.espnStatus)
  const home = claim(`${dir}/espnLinesHome.json`, r.espnLinesHome)
  const away = claim(`${dir}/espnLinesAway.json`, r.espnLinesAway)
  const bdl = claim(`${dir}/bdlGame.json`, r.bdlGame)
  const ex = (c) => JSON.parse(c.context).extractedParameters
  const pad = (xs) => [...xs, 0, 0, 0, 0, 0].slice(0, 5)
  const bx = ex(bdl)
  return {
    periods: Number(ex(status).per),
    homePts: pad(S.read.espnLines(ex(home))),
    awayPts: pad(S.read.espnLines(ex(away))),
    bdlNulls: ['h1', 'h2', 'h3', 'h4', 'ho', 'v1', 'v2', 'v3', 'v4', 'vo'].reduce((m, k, i) => (bx[k] === 'null' ? m | (1 << i) : m), 0),
    status, home, away, bdl,
  }
}

// The key file: ~/.squares/balldontlie-key.txt, or the path in BALLDONTLIE_KEY_FILE.
export const bdlKey = () =>
  readFileSync(process.env.BALLDONTLIE_KEY_FILE ?? join(homedir(), '.squares', 'balldontlie-key.txt'), 'utf8').trim()

// Whether a source's answer, asked for plainly from here, is in the shape its proof needs. A proof of an answer that
// isn't can't be made, and trying takes a while.
const HEAD = String.raw`^HTTP/1\.1 200 [^\r\n]*\r\n(?:[^\r\n]+\r\n)*\r\n`
const fitsBody = (params, body) => {
  const pattern = params.responseMatches[0].value
  return pattern.startsWith(HEAD) && new RegExp(`^${pattern.slice(HEAD.length)}`).test(body)
}
export async function ready(params) {
  const res = await fetch(params.url, { headers: params.headers, signal: AbortSignal.timeout(20_000) })
  return res.ok && fitsBody(params, await res.text())
}

// What the source answers right now, saved next to the proofs when one fails: a proof fails when the answer isn't
// in the expected shape, and the attestor doesn't say what it saw. Asked from here, so it can differ from what the
// attestor was sent. Returns one line for the log.
export async function capture(dir, kind, params, key) {
  try {
    const res = await fetch(params.url, { headers: { ...params.headers, ...(key ? { Authorization: key } : {}) }, signal: AbortSignal.timeout(20_000) })
    const body = await res.text()
    if (key && body.includes(key)) return 'answer not saved: it contains the key'
    const head = [...res.headers].map(([k, v]) => `${k}: ${v}`).join('\n')
    const file = `${dir}/failed-${kind}-${new Date().toISOString().replace(/[:.]/g, '-')}.http`
    writeFileSync(file, `HTTP ${res.status}\n${head}\n\n${body}`)
    const fits = fitsBody(params, body)
    return `answer saved to ${file} (HTTP ${res.status}; asked from here it ${fits ? 'fits' : 'does not fit'} the pattern)`
  } catch (e) {
    return `answer not saved: ${e.message}`
  }
}

// Real proofs of a game's four requests through Reclaim's hosted attestor, saved to `dir`. The BALLDONTLIE key goes
// only in the hidden headers; a proof that contains it is not saved. With `only`, proofs already saved are kept.
// Returns how many failed.
export async function proveGame(dir, g, { key = bdlKey(), only = false, log = console.log } = {}) {
  const { prove } = await import('./prove.mjs')
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const r = requests(g)
  mkdirSync(dir, { recursive: true })
  let failed = 0
  for (const kind of KINDS) {
    if (only && existsSync(`${dir}/${kind}.json`)) continue
    const t0 = Date.now()
    const secs = () => ((Date.now() - t0) / 1000).toFixed(1)
    try {
      const secret = kind === 'bdlGame' ? { Authorization: key } : {}
      const res = await prove(r[kind], secret, { timeoutMs: 120_000, tries: 2, log: (m) => log('  ', m) })
      const out = JSON.stringify({ claim: res.claim, signatures: res.signatures })
      if (out.includes(key)) throw new Error('key leaked into the proof')
      writeFileSync(`${dir}/${kind}.json`, out)
      log(`${kind}: OK in ${secs()}s ${JSON.stringify(JSON.parse(res.claim.context).extractedParameters)}`)
    } catch (e) {
      failed++
      log(`${kind}: FAILED in ${secs()}s: ${e.message}`)
      log(`   ${await capture(dir, kind, r[kind], kind === 'bdlGame' ? key : null)}`)
    }
    await sleep(kind === 'bdlGame' ? 13_000 : 3_000)
  }
  return failed
}
