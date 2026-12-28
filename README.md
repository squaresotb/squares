# Squares on the Block

A football squares board for friends, sold by open auction on Base, at [squaresontheblock.com](https://squaresontheblock.com).
Each board is a contract with no owner and no fee. This file records what the code does; the rules of a board are on
the site.

## Layout

- `src/Board.sol`: one board. Bids, settlement, payouts, voiding. No owner, no fee.
- `src/FootballProofs.sol`: checks the four Reclaim proofs of a game (ESPN status, ESPN linescores for each team,
  BALLDONTLIE game).
- `src/ReclaimCheck.sol`, `src/SanctionsGate.sol`: the Reclaim signature check and the sanctions lists.
- `proofs/`: request builders (`sources.mjs`), the game list (`games.mjs`), a pattern test on captured responses
  (`local-test.mjs`), real proofs through Reclaim's attestor (`prove-test.mjs`), and the template/fixture generator
  (`gen-templates.mjs`).
- `boards/xmas26.json`: the Christmas 2026 board. `script/Deploy.s.sol` deploys it.

## Commands

```
export PATH=$HOME/.foundry/bin:$PATH
forge test                                   # contract tests, using real proofs of Christmas 2025's games
cd proofs && npm install --ignore-scripts     # then download the proof circuits (about 280 MB):
node node_modules/@reclaimprotocol/zk-symmetric-crypto/lib/scripts/download-files
node local-test.mjs                          # patterns against captured responses, no network
node prove-test.mjs xmas25-dal-wsh           # real proofs; saved to proofs/saved/<game>/
node gen-templates.mjs                       # templates + fixtures for the contract tests
node settle.mjs <board>                      # next game: proofs + a dry run of its settlement; --send sends it
node settle-local.mjs                        # settle.mjs end to end on a test chain on this machine
node runner.mjs                              # one runner pass: settle every finished game on every board
SQUARES_KEY=<key> node usdc-gas.mjs          # a 0.01 USDC transfer to itself with the network fee paid in USDC
ops/runner/install.sh                        # install or update the runner (a timer, every 5 minutes)
BOARD=boards/xmas26.json forge script script/Deploy.s.sol --rpc-url https://base-rpc.publicnode.com   # simulate
```

## Rules the code applies, beyond the design doc

- Bids are whole dollars: the square's opening bid first (set per square when the board is made, $1 or more;
  `minimums` in the board's file), then at least $1 over the current price. A holder may raise their own bid
  and is charged the difference.
- Each game pays 10% / 20% / 20% / 50% (first quarter, half, third quarter, final with overtime). An unsold
  winner's share rolls to the next payout, through the games in order. If the last game's final lands on an unsold
  square, that payout is refunded to all sold squares by what each paid.
- A bid is paid from the wallet (one approval). An outbid holder's money is sent back to their wallet in the same
  transaction. The board keeps no balances for its players.
- Games settle in order. Anyone can settle with proofs; a game not settled `resultWait` after kickoff can be voided
  by anyone. Its share is sent back to the squares by what each paid (and, for the last game, the rollover too).
  Rollover from earlier games carries on to the next game.
- Anything owed to a sanctioned address, or that USDC refuses to send, is held for that address instead; a
  sanctioned address can't withdraw.
- The proportional split's rounding remainder (under 100 units, a hundredth of a cent) goes to the last sold square.
- ESPN team ids decide home and away; BALLDONTLIE's proof must agree.

## The site

`site/` is the website: a static app (Vite, React, viem) that reads the board straight from a Base node and sends
bids from the visitor's own wallet. Its only server code is a small Worker (`site/worker/`) that counts visits as
daily totals, with no cookies, and serves them to a private stats page.

    cd site && npm install
    npm test                      # the square math
    npm run build                 # type-check and build to dist/

To try it against a board on a private copy of Base (nothing leaves this machine):

    anvil --fork-url https://base-rpc.publicnode.com      # leave running; restart it if it has sat for a while
    npm run local -- 3600 seed                            # deploy a board that closes in an hour, with some bids
    npm run dev -- --mode localchain                      # the site, with a test wallet to connect

A new board starts from its config file. Once ESPN shows the games' teams and kickoff times:

    cd proofs && node new-board.mjs wc27 "Wild Card 2027" --opens 2027-01-12T01:00:00Z --closes 2027-01-16T21:00:00Z \
      <ESPN event> <ESPN event> ...

It looks each game up at both sources and writes `boards/<key>.json`, with the opening bids of an earlier board. Then
add the lines it prints to `proofs/games.mjs`, and the board to `site/src/config.ts` and `site/worker/live.ts`.

After a real deployment, add the board to `site/src/deployments/base.json` under `boards`, keyed by its config's
name: `"xmas26": { "board": "0x…", "deployBlock": 123 }`. Until then the site shows each square's share of past
payouts and no bidding. `python3 model/shares.py` rebuilds those shares (`site/src/shares.json`).

Deploy the site with `npm run build && npx wrangler deploy`, using this project's own Cloudflare token.

## License

Copyright (C) 2026 Squares on the Block. The code is under the GNU Affero General Public License, version 3 or later
([LICENSE](LICENSE)), with an attribution term and without rights to the name, logo or legal texts: see
[NOTICE.md](NOTICE.md).
