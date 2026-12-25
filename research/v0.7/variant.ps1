# build one codec variant, convert the demo with it, check and measure. usage: pwsh dist/exp/variant.ps1 name "-DOWN=0 -DNN=4" [-Roundtrip] [-Runs 3]
param([string]$Name, [string]$Defs = "", [switch]$Roundtrip, [int]$Runs = 3, [switch]$NoBench)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot\..\..").Path; Set-Location $root
$exp = "$root\dist\exp"; New-Item -ItemType Directory -Force "$exp\wasm", "$exp\log" | Out-Null
$py = "$root\.venv\Scripts\python.exe"; $wasm = "$exp\wasm\$Name.wasm"; $log = "$exp\log\$Name.txt"
$d = @(); if ($Defs) { $d = $Defs -split ' ' }
& $py -m ziglang cc --target=wasm32-freestanding -O3 -msimd128 -mbulk-memory -mmultivalue -nostdlib '-Wl,--strip-all' '-Wl,--no-entry' '-Wl,--export=__heap_base' '-Wl,--export-memory' @d -o $wasm lib/core/codec.c
if ($LASTEXITCODE) { throw "build failed" }
Copy-Item $wasm lib/core/codec.wasm -Force
"variant $Name  defs: $Defs" | Out-File $log
node --max-old-space-size=6000 lib/node/convert.mjs viewer/demo-copc.bin "$exp\$Name.srp" --no-overlap 2>&1 | Select-Object -Last 1 | Tee-Object -FilePath $log -Append
node lib/node/verify.mjs "$exp\$Name.srp" 2>&1 | Tee-Object -FilePath $log -Append
node dist/exp/demo-check.mjs "$exp\$Name.srp" 2>&1 | Tee-Object -FilePath $log -Append
node bench/columns.mjs "$exp\$Name.srp" 2>&1 | Tee-Object -FilePath $log -Append
if (-not $NoBench) { for ($r = 0; $r -lt $Runs; $r++) { node bench/decode.mjs "$exp\$Name.srp" 2>&1 | Tee-Object -FilePath $log -Append; node dist/exp/bench.mjs "$exp\$Name.srp" 9 2>&1 | Tee-Object -FilePath $log -Append } }
if ($Roundtrip) { & $py test/roundtrip.py 2>&1 | Select-Object -Last 3 | Tee-Object -FilePath $log -Append }
