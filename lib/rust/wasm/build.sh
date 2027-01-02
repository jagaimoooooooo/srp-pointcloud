#!/bin/sh
# Builds wasm/srp-convert.wasm. Needs: rustup target add wasm32-wasip1, and a C compiler with a WASI libc, e.g. CC_wasm32_wasip1 and AR_wasm32_wasip1 set to zig cc / zig ar or to the wasi-sdk
cd "$(dirname "$0")/.." || exit 1
RUSTFLAGS="-C target-feature=+simd128,+bulk-memory -C strip=symbols" cargo rustc --release --lib --crate-type cdylib --target wasm32-wasip1 && cp target/wasm32-wasip1/release/srp_convert.wasm wasm/srp-convert.wasm
