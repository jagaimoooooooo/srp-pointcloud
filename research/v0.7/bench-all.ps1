# interleaved decode timing: for every round, every variant once (its wasm copied to lib/core/codec.wasm). usage: pwsh bench-all.ps1 -Names v06,ref,v1 [-Rounds 3]
param([string[]]$Names, [int]$Rounds = 3, [string]$Out = "")
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot\..\..").Path; Set-Location $root; [Environment]::CurrentDirectory = $root
$exp = "$root\dist\exp"; $res = @{}
foreach ($n in $Names) { $res[$n] = @{ all = @(); state = @(); disp = @(); a = @(); style = @() } }
for ($r = 1; $r -le $Rounds; $r++) {
  foreach ($n in $Names) {
    Copy-Item "$exp\wasm\$n.wasm" "$root\lib\core\codec.wasm" -Force
    $o = node "$root\bench\decode.mjs" "$exp\$n.srp"
    $res[$n].all += [int](($o | Select-String 'all steps at once\s+(\d+)').Matches[0].Groups[1].Value)
    $res[$n].state += [int](($o | Select-String 'state handed over\s+(\d+)').Matches[0].Groups[1].Value)
    $j = node "$exp\bench.mjs" "$exp\$n.srp" 9 | ConvertFrom-Json
    $res[$n].disp += $j.display.min; $res[$n].a += $j.blockA.min; $res[$n].style += $j.style.min
  }
}
$med = { param($v) $s = @($v | Sort-Object); $s[[int][Math]::Floor($s.Count / 2)] }
$lines = foreach ($n in $Names) { $x = $res[$n]; "{0,-16} bench:decode all {1} (runs {2}) | step by step {3} | display min {4} | blockA {5} | blockB {6:N1} | style {7} (runs {8})" -f $n, (& $med $x.all), ($x.all -join '/'), (& $med $x.state), (& $med $x.disp), (& $med $x.a), ((& $med $x.disp) - (& $med $x.a)), (& $med $x.style), ($x.style -join '/') }
$lines; if ($Out) { $lines | Out-File -Append $Out }
Copy-Item "$exp\wasm\ref.wasm" "$root\lib\core\codec.wasm" -Force
