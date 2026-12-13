// End-to-end test of settle.mjs on a test chain on this machine: a board of Christmas 2025's three games, bids
// from two test wallets, then each game settled by settle.mjs from the saved real proofs, and the money checked.
//
// The chain is a fresh anvil whose clock starts before those games, so bids can be placed. USDC and the sanctions
// oracle are stand-ins put at their real addresses. Nothing leaves this machine, unless "fresh" is given: then the
// first game's proofs are made again through Reclaim's attestor first.
//
//   forge build   (once, from the repo root; this uses the stand-ins it compiles)
//   node settle-local.mjs [fresh]
//   node settle-local.mjs runner     the same board settled by runner.mjs with a keystore, as the timer runs it
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTestClient, createWalletClient, http, parseAbi, publicActions } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { foundry } from 'viem/chains'
import { games } from './games.mjs'

const PORT = 8547
const RPC = `http://127.0.0.1:${PORT}`
const ROOT = new URL('..', import.meta.url).pathname
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const CHAINALYSIS = '0x3A91A31cB3dC49b4db9Ce721F50a9D076c8D739B'
// anvil's own well-known test wallets.
const KEYS = [
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80', // deploys and settles
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d',
  '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a',
]
const NAMES = ['xmas25-dal-wsh', 'xmas25-det-min', 'xmas25-den-kc']
// [wallet, square, dollars]. The winning squares are 37 04 07 30, 70 77 37 30, 03 76 03 30: with these bids 07, 77
// and 76 are unsold and roll over, and every dollar ends up paid out.
const BIDS = [[1, 37, 10], [1, 4, 5], [1, 30, 20], [2, 70, 6], [2, 3, 4], [2, 55, 3]]
const WANT = [[37, 4, 7, 30], [70, 77, 37, 30], [3, 76, 3, 30]]

const abi = parseAbi([
  'function mint(address to, uint256 amount)',
  'function approve(address, uint256) returns (bool)',
  'function balanceOf(address) view returns (uint256)',
  'function bid(uint8 square, uint256 price)',
  'function nextGame() view returns (uint256)',
  'function pot() view returns (uint256)',
  'function winners(uint256 game) view returns (uint8[4])',
])
const code = (file, name) => JSON.parse(readFileSync(`${ROOT}out/${file}/${name}.json`, 'utf8')).deployedBytecode.object
let fails = 0
const ok = (cond, msg) => {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`)
  if (!cond) fails++
}

const kick = games[NAMES[0]]
const close = Date.parse(kick.kickoff) / 1000 - 300
const anvil = spawn('anvil', ['--port', String(PORT), '--timestamp', String(close - 86400), '--silent'], { stdio: 'ignore' })
try {
  const chain = createTestClient({ chain: foundry, mode: 'anvil', transport: http(RPC) }).extend(publicActions)
  for (let n = 0; ; n++) {
    try {
      await chain.getBlockNumber()
      break
    } catch (e) {
      if (n > 50) throw new Error('anvil did not start')
      await new Promise((r) => setTimeout(r, 100))
    }
  }
  await chain.setCode({ address: USDC, bytecode: code('Base.sol', 'MockUSDC') })
  await chain.setCode({ address: CHAINALYSIS, bytecode: code('Base.sol', 'MockOracle') })

  const cfg = {
    name: 'Settlement test',
    biddingOpens: close - 7 * 86400,
    biddingCloses: close,
    resultWait: 432000,
    games: NAMES.map((n) => {
      const g = games[n]
      return { espnEvent: g.espn[0], espnHome: g.espn[1], espnAway: g.espn[2], bdlGame: g.bdl[0], bdlHome: g.bdl[1], bdlAway: g.bdl[2], kickoff: Date.parse(g.kickoff) / 1000 }
    }),
  }
  writeFileSync(`${ROOT}boards/local-settle.json`, `${JSON.stringify(cfg, null, 1)}\n`)
  execFileSync('forge', ['script', 'script/Deploy.s.sol', '--rpc-url', RPC, '--broadcast', '--private-key', KEYS[0]], {
    cwd: ROOT,
    env: { ...process.env, BOARD: 'boards/local-settle.json' },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  const run = JSON.parse(readFileSync(`${ROOT}broadcast/Deploy.s.sol/31337/run-latest.json`, 'utf8'))
  const board = run.transactions.find((t) => t.contractName === 'Board').contractAddress
  console.log(`Board ${board}`)

  const wallets = KEYS.map((k) => createWalletClient({ account: privateKeyToAccount(k), chain: foundry, transport: http(RPC) }))
  const send = async (w, address, functionName, args) =>
    chain.waitForTransactionReceipt({ hash: await wallets[w].writeContract({ address, abi, functionName, args }) })
  const usdc = (who) => chain.readContract({ address: USDC, abi, functionName: 'balanceOf', args: [who] })
  for (const w of [1, 2]) {
    await send(0, USDC, 'mint', [wallets[w].account.address, 1000n * 10n ** 6n])
    await send(w, USDC, 'approve', [board, 1000n * 10n ** 6n])
  }
  for (const [w, square, dollars] of BIDS) await send(w, board, 'bid', [square, BigInt(dollars) * 10n ** 6n])
  const pot = await chain.readContract({ address: board, abi, functionName: 'pot' })
  ok(pot === 48n * 10n ** 6n, `pot is $${Number(pot) / 1e6}`)

  const settle = (...more) => spawnSync('node', ['settle.mjs', board, '--rpc', RPC, ...more], { cwd: new URL('.', import.meta.url).pathname, encoding: 'utf8' })
  const show = (r) => console.log((r.stdout + r.stderr).trimEnd().replace(/^/gm, '    '))
  const key = ['--send', '--private-key', KEYS[0]]

  let r = settle()
  show(r)
  ok(r.status === 2 && /Bidding is still open/.test(r.stdout), 'refuses while bidding is open')

  // To today's date: after every game, like the night it runs.
  await chain.setNextBlockTimestamp({ timestamp: BigInt(Math.floor(Date.now() / 1000)) })
  await chain.mine({ blocks: 1 })

  if (process.argv.includes('runner')) {
    // The runner instead: one pass with a keystore and password file settles all three games, the next finds nothing.
    const dir = mkdtempSync(join(tmpdir(), 'squares-runner-'))
    writeFileSync(`${dir}/password.txt`, 'test')
    writeFileSync(`${dir}/address.txt`, wallets[0].account.address)
    writeFileSync(`${dir}/deployment.json`, JSON.stringify({ rpc: RPC, boards: { test: { board } } }))
    execFileSync('cast', ['wallet', 'import', 'keystore', '--keystore-dir', dir, '--private-key', KEYS[0], '--unsafe-password', 'test'], { stdio: 'ignore' })
    const pass = () =>
      spawnSync('node', ['runner.mjs'], {
        cwd: new URL('.', import.meta.url).pathname,
        encoding: 'utf8',
        env: { ...process.env, SQUARES_DEPLOYMENT: `${dir}/deployment.json`, SQUARES_KEYSTORE: `${dir}/keystore`, SQUARES_PASSWORD_FILE: `${dir}/password.txt`, SQUARES_ADDRESS_FILE: `${dir}/address.txt`, SQUARES_STATE: `${dir}/state.json`, SQUARES_NTFY_CONF: `${dir}/none` },
      })
    r = pass()
    show(r)
    ok(r.status === 0 && (r.stdout.match(/: settled game /g) ?? []).length === 3, 'one runner pass settled all three games')
    for (let i = 0; i < 3; i++) {
      const w = await chain.readContract({ address: board, abi, functionName: 'winners', args: [BigInt(i)] })
      ok(w.join() === WANT[i].join(), `game ${i + 1} winning squares ${w.join(' ')}`)
    }
    r = pass()
    show(r)
    ok(r.status === 0 && /Nothing to do/.test(r.stdout) && !/Settled in/.test(r.stdout), 'the next pass does nothing')
  }
  for (let i = 0; i < 3 && !process.argv.includes('runner'); i++) {
    if (i === 0) {
      r = settle(...(process.argv.includes('fresh') ? ['--fresh'] : []))
      show(r)
      ok(r.status === 0 && /Dry run passed/.test(r.stdout), 'dry run of game 1 passes')
      const next = await chain.readContract({ address: board, abi, functionName: 'nextGame' })
      ok(next === 0n, 'the dry run sent nothing')
    }
    r = settle(...key)
    show(r)
    ok(r.status === 0 && /Settled in 0x/.test(r.stdout), `game ${i + 1} settled`)
    const w = await chain.readContract({ address: board, abi, functionName: 'winners', args: [BigInt(i)] })
    ok(w.join() === WANT[i].join(), `game ${i + 1} winning squares ${w.join(' ')}`)
  }
  r = settle(...key)
  show(r)
  ok(r.status === 0 && /Nothing to do/.test(r.stdout), 'nothing left to settle')

  const [left, a, b] = await Promise.all([usdc(board), usdc(wallets[1].account.address), usdc(wallets[2].account.address)])
  ok(left === 0n, `the board holds $${Number(left) / 1e6} at the end`)
  ok(a + b === 2000n * 10n ** 6n, `the two wallets hold $${Number(a + b) / 1e6} between them ($${Number(a) / 1e6} and $${Number(b) / 1e6})`)
} finally {
  anvil.kill()
}
console.log(fails ? `${fails} FAILED` : 'all passed')
process.exit(fails ? 1 : 0)
