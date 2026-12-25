# build only a wasm variant: pwsh wasm.ps1 name "-DOWN=0 ..." [-Srp from] (copies dist/exp/from.srp to name.srp, for timing builds)
param([string]$Name, [string]$Defs = "", [string]$Srp = "")
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot\..\..").Path; Set-Location $root; [Environment]::CurrentDirectory = $root
$exp = "$root\dist\exp"; $d = @(); if ($Defs) { $d = $Defs -split ' ' }
& "$root\.venv\Scripts\python.exe" -m ziglang cc --target=wasm32-freestanding -O3 -msimd128 -mbulk-memory -mmultivalue -nostdlib '-Wl,--strip-all' '-Wl,--no-entry' '-Wl,--export=__heap_base' '-Wl,--export-memory' @d -o "$exp\wasm\$Name.wasm" "$root\lib\core\codec.c"
if ($LASTEXITCODE) { throw "build failed" }
if ($Srp) { Copy-Item "$exp\$Srp.srp" "$exp\$Name.srp" -Force }
"built $Name"
