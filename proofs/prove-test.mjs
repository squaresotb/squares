// Real proofs of every request for the named games through Reclaim's hosted attestor, saved to saved/<game>/.
// The BALLDONTLIE key goes only in the hidden headers; the run fails if it appears in a proof.
// Usage: node prove-test.mjs <game> [...]   (names from games.mjs)
import { games } from './games.mjs'
import { proveGame } from './gameproof.mjs'

let failed = 0
for (const name of process.argv.slice(2)) {
  const g = games[name]
  if (!g) throw new Error(`unknown game ${name}`)
  failed += await proveGame(`saved/${name}`, g, { log: (...m) => console.log(name, ...m) })
}
console.log(failed ? `${failed} failed` : 'all proved')
process.exit(failed ? 1 : 0)
