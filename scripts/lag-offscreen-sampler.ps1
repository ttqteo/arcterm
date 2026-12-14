# Passive CPU sampler for the installed arcterm on Windows. Reads process CPU times only, never touches the app.
# Every 60 s for $hours: arcterm's renderer, GPU process and wavesrv CPU seconds, plus whether the session is locked
# (LogonUI up). Run it detached so it outlives the shell, e.g. via WMI:
#   Invoke-CimMethod Win32_Process -MethodName Create -Arguments @{CommandLine='powershell -NoProfile -File <this> -hours 30'}
# Then join the CSV to the app's [lag] lines with scripts/lag-offscreen-join.mjs.
param([double]$hours = 30, [string]$out = "$env:TEMP\arc-offscreen\cpu.csv")
New-Item -ItemType Directory -Force -Path (Split-Path $out) | Out-Null
if (-not (Test-Path $out)) { "time,locked,renderer_s,gpu_s,wavesrv_s,renderer_pids" | Out-File -Encoding ascii $out }
$end = (Get-Date).AddHours($hours)
while ((Get-Date) -lt $end) {
  $all = Get-CimInstance Win32_Process
  $tauri = $all | Where-Object { $_.Name -eq 'wave-tauri.exe' }
  $tpids = @($tauri | ForEach-Object { $_.ProcessId })
  $wv = $all | Where-Object { $_.Name -eq 'msedgewebview2.exe' }
  # the WebView2 browser process is a child of wave-tauri; renderers and gpu are children of that browser
  $browsers = @($wv | Where-Object { $tpids -contains $_.ParentProcessId } | ForEach-Object { $_.ProcessId })
  $kids = $wv | Where-Object { $browsers -contains $_.ParentProcessId }
  $cpu = { param($p) (($p.KernelModeTime + $p.UserModeTime) / 1e7) }
  $rend = $kids | Where-Object { $_.CommandLine -like '*--type=renderer*' }
  $gpu = $kids | Where-Object { $_.CommandLine -like '*--type=gpu-process*' }
  $srv = $all | Where-Object { $_.Name -like 'wavesrv*' }
  $r = ($rend | ForEach-Object { & $cpu $_ } | Measure-Object -Sum).Sum
  $g = ($gpu | ForEach-Object { & $cpu $_ } | Measure-Object -Sum).Sum
  $w = ($srv | ForEach-Object { & $cpu $_ } | Measure-Object -Sum).Sum
  $locked = [int][bool]($all | Where-Object { $_.Name -eq 'LogonUI.exe' })
  $pids = ($rend | ForEach-Object { $_.ProcessId }) -join ' '
  "{0},{1},{2:F1},{3:F1},{4:F1},{5}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $locked, $r, $g, $w, $pids | Out-File -Append -Encoding ascii $out
  Start-Sleep -Seconds 60
}
