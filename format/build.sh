#!/bin/sh
# needs: pip install ziglang
cd "$(dirname "$0")" && python3 -m ziglang cc --target=wasm32-freestanding -O3 -msimd128 -mbulk-memory -mmultivalue -nostdlib -Wl,--strip-all -Wl,--no-entry -Wl,--export=__heap_base -Wl,--export-memory -o codec.wasm codec.c && ls -l codec.wasm
