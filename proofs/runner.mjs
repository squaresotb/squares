// The settlement runner: one pass over every board in the deployment file, settling each game that is final.
// A timer runs it every few minutes (ops/runner/). It only ever calls settle.mjs, so it can do nothing a visitor
// couldn't: the board has no owner, and the runner's wallet holds nothing but a little ETH or USDC for network
// fees. It pays them in ETH while it has enough, otherwise from its USDC (usdc-gas.mjs).
//
//   node runner.mjs
//
// Settings, all optional, from the environment:
//   SQUARES_DEPLOYMENT     the deployment file (default ../site/src/deployments/base.json)
//   SQUARES_KEYSTORE       the wallet's keystore file (default ~/.squares/runner/keystore)
//   SQUARES_PASSWORD_FILE  the keystore's password (default ~/.squares/runner/password.txt)
//   SQUARES_ADDRESS_FILE   the wallet's address, for the low-ETH check (default ~/.squares/runner/address.txt)
//   SQUARES_STATE          where failures are counted between passes (default ~/.squares/runner/state.json)
//   SQUARES_GAS            eth, usdc or auto: what pays the network fee (default auto: ETH while there is enough)
//   SQUARES_MAX_GAMES      the most games one pass settles on a board (default 16, a board's limit)
//   SQUARES_NTFY_CONF      a file with a line NTFY_TOPIC=<topic> for phone alerts through ntfy.sh (none: no alerts)
//
// Alerts: each settlement; a game that has failed 3 passes in a row (once); a wallet low on both ETH and USDC (once).
// It never voids a game: a game that can't be settled is left for a person to look at.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { createDecipheriv, scryptSync } from 'node:crypto'
import { dirname, join } from 'node:path'
import { createPublicClient, erc20Abi, http, keccak256 } from 'viem'

const HERE = new URL('.', import.meta.url).pathname
const home = (...p) => join(homedir(), '.squares', 'runner', ...p)
const DEPLOYMENT = process.env.SQUARES_DEPLOYMENT ?? join(HERE, '../site/src/deployments/base.json')
const KEYSTORE = process.env.SQUARES_KEYSTORE ?? home('keystore')
const PASSWORD = process.env.SQUARES_PASSWORD_FILE ?? home('password.txt')
const ADDRESS = process.env.SQUARES_ADDRESS_FILE ?? home('address.txt')
const STATE = process.env.SQUARES_STATE ?? home('state.json')
const NTFY = process.env.SQUARES_NTFY_CONF
const GAS = process.env.SQUARES_GAS ?? 'auto'
const MAX_GAMES = Number(process.env.SQUARES_MAX_GAMES ?? 16)
const FAILS_BEFORE_ALERT = 3
const LOW_WEI = 100_000_000_000_000n // 0.0001 ETH: several settlements at usual Base prices
const LOW_USDC = 1_000_000n // $1
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'

const log = (...m) => console.log(new Date().toISOString(), ...m)
const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : {}
state.fails ??= {}

async function alert(title, body) {
  log(`ALERT ${title}: ${body}`)
  try {
    if (!NTFY) return
    const topic = readFileSync(NTFY, 'utf8').match(/^NTFY_TOPIC=(\S+)/m)?.[1]
    if (!topic) return
    await fetch(`https://ntfy.sh/${topic}`, { method: 'POST', headers: { Title: title }, body, signal: AbortSignal.timeout(10_000) })
  } catch (e) {
    log(`the alert was not sent: ${e.message}`)
  }
}

const file = JSON.parse(readFileSync(DEPLOYMENT, 'utf8'))
const chain = createPublicClient({ transport: http(file.rpc) })
const address = existsSync(ADDRESS) ? readFileSync(ADDRESS, 'utf8').trim() : null
const balances = async () => ({
  wei: await chain.getBalance({ address }),
  usdc: await chain.readContract({ address: USDC, abi: erc20Abi, functionName: 'balanceOf', args: [address] }),
})

// How to pay the network fee: in ETH through cast while the wallet has enough, otherwise from its USDC. For USDC
// the key is decrypted into the settle step's environment.
let keyEnv = {}
async function wallet() {
  const viaCast = ['--keystore', KEYSTORE, '--password-file', PASSWORD]
  if (GAS === 'eth' || !address || (GAS !== 'usdc' && (await chain.getBalance({ address })) >= LOW_WEI)) return viaCast
  keyEnv = { SQUARES_KEY: decrypt(JSON.parse(readFileSync(KEYSTORE, 'utf8')), readFileSync(PASSWORD, 'utf8').trim()) }
  return ['--usdc-gas']
}

// The key from a standard keystore file (scrypt, AES-128-CTR), done here so the password never goes on a command line.
function decrypt(keystore, password) {
  const c = keystore.crypto
  if (c.kdf !== 'scrypt' || c.cipher !== 'aes-128-ctr') throw new Error('unsupported keystore')
  const { n, r, p, dklen, salt } = c.kdfparams
  const dk = scryptSync(password, Buffer.from(salt, 'hex'), dklen, { N: n, r, p, maxmem: 256 * n * r })
  const text = Buffer.from(c.ciphertext, 'hex')
  if (keccak256(Buffer.concat([dk.subarray(16, 32), text])).slice(2) !== c.mac) throw new Error('wrong keystore password')
  const d = createDecipheriv('aes-128-ctr', dk.subarray(0, 16), Buffer.from(c.cipherparams.iv, 'hex'))
  return `0x${Buffer.concat([d.update(text), d.final()]).toString('hex')}`
}
const boards = Object.entries(file.boards ?? {})
if (!boards.length) log('no boards in the deployment file')
let pending = false
for (const [key, b] of boards) {
  // A pass settles every game that is ready, in order: at most 16 on a board.
  for (let n = 0; n < MAX_GAMES; n++) {
    const r = spawnSync('node', ['settle.mjs', b.board, '--rpc', file.rpc, '--send', ...(await wallet())], {
      cwd: HERE,
      env: { ...process.env, ...keyEnv },
      encoding: 'utf8',
      timeout: 15 * 60_000,
      maxBuffer: 64 * 1024 * 1024,
    })
    const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim()
    const lines = out.split('\n').filter((l) => !l.startsWith('{')) // without the attestor client's own log lines
    const game = lines[0]?.match(/game (\d+) of/)?.[1] ?? '?'
    const id = `${key}/${game}`
    if (r.status === 0 && /Settled in 0x/.test(out)) {
      log(`${key}: settled game ${game}`)
      console.log(lines.join('\n'))
      delete state.fails[id]
      await alert(`Squares: ${key} game ${game} settled`, lines.slice(1).join('\n'))
      continue
    }
    if (r.status === 0) {
      log(`${key}: ${lines.at(-1)}`)
    } else if (r.status === 2) {
      pending = true
      log(`${key}: ${lines.at(-1)}`)
    } else {
      pending = true
      const fails = (state.fails[id] = (state.fails[id] ?? 0) + 1)
      log(`${key}: game ${game} failed (${fails} in a row)`)
      console.log(lines.join('\n'))
      if (fails === FAILS_BEFORE_ALERT) await alert(`Squares: ${key} game ${game} is not settling`, lines.slice(-4).join('\n'))
    }
    break
  }
}

// The wallet's money for fees, while any game is still to come: enough ETH, or failing that enough USDC.
if (pending && address) {
  try {
    const { wei, usdc } = await balances()
    if (wei >= LOW_WEI || usdc >= LOW_USDC) delete state.low
    else if (!state.low) {
      state.low = true
      await alert('Squares: the runner wallet is low', `${address} holds ${Number(wei) / 1e18} ETH and $${Number(usdc) / 1e6} USDC on Base.`)
    }
  } catch (e) {
    log(`could not read the wallet's balance: ${e.message}`)
  }
}
mkdirSync(dirname(STATE), { recursive: true })
writeFileSync(STATE, `${JSON.stringify(state, null, 1)}\n`)
