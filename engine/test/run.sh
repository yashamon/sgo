#!/bin/sh
# The engine's tests.   sh engine/test/run.sh [engine.wasm]
# The Rust engine prints its test traces (src/bin/sgo_lock.rs); their hashes must equal the stored ones
# (test/golden.txt). With a built engine.wasm, the same traces run through the page's binding (src/engine_wasm.js,
# needs node) and must give the same hashes.
set -e
WASM="$1"
case "$WASM" in ""|/*) ;; *) WASM="$PWD/$WASM" ;; esac
cd "$(dirname "$0")/.."
cargo test --release --quiet
cargo build --release --quiet
while read -r part scale lines hash; do
  got="$(./target/release/sgo_lock "$part" "$scale" hash)"
  [ "$got" = "$part $scale $lines $hash" ] || { echo "$part: the trace changed: $got (stored: $part $scale $lines $hash)"; exit 1; }
  echo "$part: Rust = stored ($lines lines)"
  if [ -n "$WASM" ] && [ "$part" != exp ]; then
    got="$(node test/lock.cjs "$part" "$scale" "$WASM" hash)"
    [ "$got" = "$part $scale $lines $hash" ] || { echo "$part: WebAssembly differs: $got"; exit 1; }
    echo "$part: WebAssembly = stored"
  fi
done < test/golden.txt
echo "all equal"
