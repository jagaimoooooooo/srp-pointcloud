"""The WebAssembly build of the converter (npm run build:wasm): the same bytes as srp-convert, the round trip in Node, then the conversion in a browser.

usage: npm run test:wasm
"""
import os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
WASM = os.path.join(HERE, '..', 'lib', 'rust', 'wasm')
if not os.path.isfile(os.path.join(WASM, 'srp-convert.wasm')):
    sys.exit('lib/rust/wasm/srp-convert.wasm is missing: npm run build:wasm')
NODE = os.path.join(WASM, 'convert-node.mjs')
bad = [name for name, args, env in (('same_output.py', [NODE], {}), ('roundtrip.py', [], {'SRP_CONVERT': NODE}), ('convert_web.py', [], {}))
       if subprocess.run([sys.executable, os.path.join(HERE, name), *args], env={**os.environ, **env}).returncode]
sys.exit('failed: ' + ', '.join(bad) if bad else 0)
