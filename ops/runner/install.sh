#!/bin/bash
# Installs or updates the settlement runner for the account that runs it. Safe to run again.
#
# The runner works from its own copy of the repository (~/squares-runner), so work in progress elsewhere never
# runs. Running this again pulls main: that is how a new board, or new runner code, reaches the runner.
#
# The wallet is made once, here: an encrypted keystore, its password and its address in ~/.squares/runner/. The
# key is never printed. Fund the address with a little ETH on Base. It needs nothing else and has no powers.
set -euo pipefail
export PATH="$HOME/.foundry/bin:$PATH"
REPO=${SQUARES_REPO:-gh-squares:squaresotb/squares.git}
DIR="$HOME/squares-runner"
KEYS="$HOME/.squares/runner"

if [ ! -f "$KEYS/keystore" ]; then
  umask 077
  mkdir -p "$KEYS"
  head -c 32 /dev/urandom | base64 > "$KEYS/password.txt"
  CAST_PASSWORD=$(cat "$KEYS/password.txt") cast wallet new "$KEYS" keystore > /dev/null 2>&1
  cast wallet address --keystore "$KEYS/keystore" --password-file "$KEYS/password.txt" > "$KEYS/address.txt"
fi

if [ -d "$DIR/.git" ]; then
  git -C "$DIR" pull --ff-only
else
  git clone "$REPO" "$DIR"
fi
cd "$DIR/proofs"
# The packages and the proof circuits (about 280 MB), again only when the lock file changes.
LOCK=$(sha256sum package-lock.json | cut -d' ' -f1)
if [ "$(cat node_modules/.installed 2>/dev/null)" != "$LOCK" ]; then
  npm ci --ignore-scripts --no-audit --no-fund
  if ! command -v unzip > /dev/null; then
    # The download script calls `unzip -q <zip> -d <dir>`; without unzip, python stands in for it.
    SHIM=$(mktemp -d)
    printf '#!/bin/sh\nexec python3 -m zipfile -e "$2" "$4"\n' > "$SHIM/unzip"
    chmod +x "$SHIM/unzip"
    PATH="$SHIM:$PATH"
  fi
  node node_modules/@reclaimprotocol/zk-symmetric-crypto/lib/scripts/download-files
  rm -rf zk-symmetric-crypto-download
  echo "$LOCK" > node_modules/.installed
fi

mkdir -p "$HOME/.config/systemd/user"
cp "$DIR/ops/runner/squares-runner.service" "$DIR/ops/runner/squares-runner.timer" "$HOME/.config/systemd/user/"
systemctl --user daemon-reload
systemctl --user enable --now squares-runner.timer
echo "Runner at $(git -C "$DIR" rev-parse --short HEAD). Wallet $(cat "$KEYS/address.txt")"
echo "Log: journalctl --user -u squares-runner -n 50"
