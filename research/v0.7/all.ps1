# every variant of the table: build, convert the demo, verify, compare with the COPC, roundtrip test. Results in dist/exp/log/<name>.txt
$root = (Resolve-Path "$PSScriptRoot\..\..").Path; $e = "$root\dist\exp"
$v = [ordered]@{ 'ref' = ''; 'v1' = '-DOWN=0'; 'v1-nn4' = '-DOWN=0 -DNN=4'; 'v1-nn6' = '-DOWN=0 -DNN=6'; 'v1-ex' = '-DOWN=0 -DEXACT=1'; 'v1-s6' = '-DOWN=0 -DNNS=6'; 'v06-colh0' = '-DCOLH=0'; 'v1-colh0' = '-DOWN=0 -DCOLH=0'; 'v1-colh0-s6' = '-DOWN=0 -DCOLH=0 -DNNS=6'; 'v1-ex-colh0-s6' = '-DOWN=0 -DEXACT=1 -DCOLH=0 -DNNS=6' }
foreach ($k in $v.Keys) { pwsh -NoProfile -File "$e\variant.ps1" -Name $k -Defs $v[$k] -NoBench -Roundtrip | Out-Null; "$k done" }
# the original v0.6 codec, roundtrip only
Copy-Item "$e\wasm\v06.wasm" $root\lib\core\codec.wasm -Force
Set-Location $root
& $root\.venv\Scripts\python.exe test/roundtrip.py 2>&1 | Select-Object -Last 2 | Out-File "$e\log\v06-roundtrip.txt"
Copy-Item "$e\wasm\v1-colh0.wasm" $root\lib\core\codec.wasm -Force
"all done"
