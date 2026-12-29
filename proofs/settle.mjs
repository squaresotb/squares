// Settles a board's next game: makes the game's four proofs (or reads the saved ones), runs the settlement against
// the chain without sending it, and with --send sends it through `cast send`, which holds the key.
//
//   node settle.mjs <board> [--rpc <url>] [--fresh] [--send <cast wallet options>]
//
// <board> is an address, or a board key in ../site/src/deployments/base.json. Without --send nothing is sent and
// no key is needed. Everything after --send goes to cast, for example:  --send --account squares-deployer
// With  --send --usdc-gas  the fee is paid from the wallet's USDC instead (key in SQUARES_KEY; see usdc-gas.mjs).
// Proofs are saved to saved/<game>/ and reused on the next run; --fresh makes them again.
// Exit codes: 0 settled (or the dry run passed, or nothing is left to settle), 2 not ready yet, 1 failed.
// runner.mjs runs this on a timer.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createPublicClient, encodeFunctionData, http, isAddress, parseAbi, parseEventLogs } from 'viem'
import { games as known } from './games.mjs'
import { load, proveGame, ready, requests, saved } from './gameproof.mjs'

const abi = parseAbi([
  'struct Claim { string provider; string parameters; string context; bytes32 identifier; address owner; uint32 timestampS; uint32 epoch; bytes[] signatures; }',
  'struct GameProof { Claim status; Claim home; Claim away; Claim bdl; uint8 periods; uint8[5] homePts; uint8[5] awayPts; uint16 bdlNulls; }',
  'struct Game { uint64 espnEvent; uint64 espnHome; uint64 espnAway; uint64 bdlGame; uint64 bdlHome; uint64 bdlAway; uint64 kickoff; }',
  'struct Square { address holder; uint96 price; }',
  'function settle(GameProof p)',
  'function games() view returns (Game[])',
  'function squares() view returns (Square[100])',
  'function nextGame() view returns (uint256)',
  'function biddingCloses() view returns (uint64)',
  'function pot() view returns (uint256)',
  'function carry() view returns (uint256)',
  'event Settled(uint256 indexed game, uint16[4] home, uint16[4] away, uint8[4] squares)',
  'event Paid(uint256 indexed game, uint8 payout, uint8 square, address indexed to, uint256 amount, bool credited)',
  'event RolledOver(uint256 indexed game, uint8 payout, uint8 square, uint256 carry)',
  'error BiddingOpen()',
  'error NoGame()',
  'error StaleProof()',
  'error BadValue()',
  'error BadProvider()',
  'error BadParameters()',
  'error BadContext()',
  'error BadIdentifier()',
  'error UnknownEpoch()',
  'error BadSignatureCount()',
  'error UnknownWitness()',
])

const DEPLOYMENT = new URL('../site/src/deployments/base.json', import.meta.url)
const PAYOUTS = ['first quarter', 'half', 'third quarter', 'final']
const usd = (x) => `$${(Number(x) / 1e6).toFixed(2)}`
// A square as the site shows it: its digits and its number from #01.
const spot = (id) => `home ${Math.floor(id / 10)} : away ${id % 10} (#${String(id + 1).padStart(2, '0')})`
const stop = (code, msg) => {
  console.log(msg)
  process.exit(code)
}

function options(argv) {
  const at = argv.indexOf('--send')
  const own = at < 0 ? argv : argv.slice(0, at)
  const o = { send: at >= 0, cast: at < 0 ? [] : argv.slice(at + 1), fresh: false }
  for (let i = 0; i < own.length; i++) {
    if (own[i] === '--rpc') o.rpc = own[++i]
    else if (own[i] === '--fresh') o.fresh = true
    else if (!own[i].startsWith('--') && !o.board) o.board = own[i]
    else throw new Error(`unknown option ${own[i]}`)
  }
  if (!o.board) throw new Error('usage: node settle.mjs <board> [--rpc <url>] [--fresh] [--send <cast wallet options>]')
  const file = existsSync(DEPLOYMENT) ? JSON.parse(readFileSync(DEPLOYMENT, 'utf8')) : {}
  if (!isAddress(o.board)) {
    const b = file.boards?.[o.board]
    if (!b) throw new Error(`no board "${o.board}" in ${DEPLOYMENT.pathname}`)
    o.board = b.board
  }
  o.rpc ??= file.rpc ?? 'https://mainnet.base.org'
  return o
}

const o = options(process.argv.slice(2))
const chain = createPublicClient({ transport: http(o.rpc) })
const read = (functionName) => chain.readContract({ address: o.board, abi, functionName })

const [next, games, closes, pot, carry, block] = await Promise.all([
  read('nextGame'), read('games'), read('biddingCloses'), read('pot'), read('carry'), chain.getBlock(),
])
if (next >= BigInt(games.length)) stop(0, `All ${games.length} games are settled or voided. Nothing to do.`)
if (block.timestamp < closes) stop(2, `Bidding is still open until ${new Date(Number(closes) * 1000).toISOString()}.`)
const i = Number(next)
const c = games[i]
if (block.timestamp < c.kickoff) stop(2, `Game ${i + 1} kicks off at ${new Date(Number(c.kickoff) * 1000).toISOString()}.`)
const g = { espn: [c.espnEvent, c.espnHome, c.espnAway], bdl: [c.bdlGame, c.bdlHome, c.bdlAway] }
const name = Object.keys(known).find((k) => BigInt(known[k].espn[0]) === c.espnEvent) ?? `espn-${c.espnEvent}`
const dir = new URL(`saved/${name}`, import.meta.url).pathname
console.log(`Board ${o.board}: game ${i + 1} of ${games.length} (${name}), pot ${usd(pot)}, carried over ${usd(carry)}.`)

// Saved proofs made before the kickoff are of another playing of this game's ids (a practice board reuses a past
// game): the board would refuse them as stale, so they are made again.
const stale = () => saved(dir) && ['status', 'home', 'away', 'bdl'].some((k) => BigInt(load(dir, g)[k].timestampS) < c.kickoff)
if (o.fresh || !saved(dir) || stale()) {
  // Ask ESPN plainly first: a proof of a game that isn't final can't be made, and trying takes minutes.
  const res = await fetch(requests(g).espnStatus.url, { headers: { accept: 'application/json' } })
  const status = res.ok ? await res.json() : null
  if (!status?.type?.completed) stop(2, `ESPN does not show this game as final yet (${status?.type?.detail ?? `HTTP ${res.status}`}).`)
  // ESPN's line scores come from its live feed during a game and for some minutes after it; the proof needs the
  // settled ones that replace them.
  const lines = await Promise.all([ready(requests(g).espnLinesHome), ready(requests(g).espnLinesAway)]).catch(() => [false])
  if (!lines.every(Boolean)) stop(2, "ESPN's line scores for this game aren't settled yet.")
  console.log('Making the proofs...')
  const failed = await proveGame(dir, g, { only: !o.fresh && !stale() })
  if (failed) stop(1, `${failed} of the proofs failed. Run again to retry them; the ones made are saved.`)
}

const p = load(dir, g)
const args = [{
  ...Object.fromEntries(['status', 'home', 'away', 'bdl'].map((k) => {
    const { signature, witness, ...claim } = p[k]
    return [k, { ...claim, signatures: [signature] }]
  })),
  periods: p.periods, homePts: p.homePts, awayPts: p.awayPts, bdlNulls: p.bdlNulls,
}]
const line = (pts) => pts.slice(0, p.periods).join(' ')
console.log(`Points by period${p.periods === 5 ? ' (with overtime)' : ''}: home ${line(p.homePts)}, away ${line(p.awayPts)}.`)

// The dry run: the chain runs the settlement and reports what it would do, without sending anything.
const CALLER = '0x000000000000000000000000000000000000dEaD'
let gas
try {
  await chain.simulateContract({ address: o.board, abi, functionName: 'settle', args, account: CALLER })
  gas = await chain.estimateContractGas({ address: o.board, abi, functionName: 'settle', args, account: CALLER })
} catch (e) {
  stop(1, `The board would refuse this settlement: ${e.cause?.data?.errorName ?? e.shortMessage ?? e.message}`)
}
const squares = await read('squares')
let h = 0
let a = 0
const totals = [0, 1, 2, 3].map((k) => {
  const end = k < 3 ? k + 1 : 5
  for (let n = k < 3 ? k : 3; n < end; n++) {
    h += p.homePts[n]
    a += p.awayPts[n]
  }
  return [h, a]
})
totals.forEach(([hs, as], k) => {
  const id = (hs % 10) * 10 + (as % 10)
  const holder = squares[id].holder
  console.log(`  ${PAYOUTS[k].padEnd(13)} ${hs}-${as}  ${spot(id)}  ${/^0x0+$/.test(holder) ? 'unsold' : holder}`)
})
const fee = await chain.estimateFeesPerGas().catch(() => null)
console.log(`Dry run passed. Gas ${gas}${fee ? `, about ${((Number(gas) * Number(fee.maxFeePerGas)) / 1e18).toFixed(6)} ETH before the data fee` : ''}.`)
if (!o.send) stop(0, 'Nothing sent. Add --send and cast wallet options to send it.')

const data = encodeFunctionData({ abi, functionName: 'settle', args })
let receipt
if (o.cast[0] === '--usdc-gas') {
  // The fee from the wallet's USDC (usdc-gas.mjs). The key comes in SQUARES_KEY, never on the command line.
  const { sendCalls } = await import('./usdc-gas.mjs')
  const r = await sendCalls(process.env.SQUARES_KEY, [{ to: o.board, data }], { rpc: o.rpc }).catch((e) => stop(1, `Sending with the fee in USDC failed: ${e.shortMessage ?? e.message}`))
  if (!r.success) stop(1, `The settlement was sent but failed on the chain: ${r.receipt.transactionHash} ${r.reason ?? ''}`)
  receipt = r.receipt
  console.log(`Network fee paid in USDC: ${usd(r.usdcSpent)}.`)
} else {
  // cast only signs and sends (--async prints the hash). The wait for the result is done here, because cast's own
  // wait asks the node for things a public node may refuse, which made a sent settlement look failed.
  const sent = spawnSync('cast', ['send', o.board, data, '--rpc-url', o.rpc, '--async', ...o.cast], {
    stdio: ['inherit', 'pipe', 'inherit'],
    encoding: 'utf8',
  })
  const hash = sent.stdout?.match(/0x[0-9a-fA-F]{64}/)?.[0]
  if (sent.error || sent.status !== 0 || !hash) stop(1, `cast send failed${sent.error ? `: ${sent.error.message}` : ''}.`)
  receipt = await chain
    .waitForTransactionReceipt({ hash, timeout: 180_000 })
    .catch((e) => stop(1, `Sent ${hash}, but its result could not be read: ${e.shortMessage ?? e.message}`))
  if (receipt.status !== 'success') stop(1, `The settlement was sent but failed on the chain: ${hash}`)
}
console.log(`Settled in ${receipt.transactionHash} (gas used ${Number(receipt.gasUsed)}).`)
for (const ev of parseEventLogs({ abi, logs: receipt.logs })) {
  const x = ev.args
  if (ev.eventName === 'Paid') {
    const what = x.payout < 4 ? PAYOUTS[x.payout] : 'refund share'
    console.log(`  ${what.padEnd(13)} ${usd(x.amount)} to ${x.to} for ${spot(x.square)}${x.credited ? ' (credited to their board balance)' : ''}`)
  } else if (ev.eventName === 'RolledOver') {
    console.log(`  ${PAYOUTS[x.payout].padEnd(13)} ${spot(x.square)} is unsold: ${usd(x.carry)} rolls to the next payout`)
  }
}
// The attestor client keeps its connection open, so the process is ended here: left to itself it never exits, and the
// runner would count a settled game as a failed pass.
process.exit(0)
