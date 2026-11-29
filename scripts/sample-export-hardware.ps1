param(
  [Parameter(Mandatory=$true)][string]$Output,
  [int]$Samples = 120
)
$ErrorActionPreference = 'Stop'
for ($i = 0; $i -lt $Samples; $i++) {
  try {
    $capture = Get-Counter @(
      '\GPU Engine(*)\Utilization Percentage',
      '\GPU Adapter Memory(*)\Shared Usage'
    ) -SampleInterval 1 -MaxSamples 1
  } catch {
    [pscustomobject]@{ at = [DateTime]::UtcNow.ToString('o'); error = $_.Exception.Message } |
      ConvertTo-Json -Compress | Add-Content -LiteralPath $Output
    Start-Sleep -Seconds 1
    continue
  }
  $engines = @($capture.CounterSamples | Where-Object {
    $_.Path -match '\\gpu engine' -and $_.CookedValue -gt 0.05 -and
    ($_.InstanceName -match 'engtype_3D|engtype_Copy')
  } | ForEach-Object {
    [pscustomobject]@{ name = $_.InstanceName; percent = $_.CookedValue }
  })
  $shared = @($capture.CounterSamples | Where-Object {
    $_.Path -match '\\gpu adapter memory' -and $_.Path -match 'shared usage'
  } | ForEach-Object {
    [pscustomobject]@{ name = $_.InstanceName; bytes = $_.CookedValue }
  })
  $processes = @(Get-Process chrome,ffmpeg,node -ErrorAction SilentlyContinue | ForEach-Object {
    [pscustomobject]@{ name = $_.ProcessName; pid = $_.Id; workingSet = $_.WorkingSet64; cpu = $_.CPU }
  })
  [pscustomobject]@{
    at = [DateTime]::UtcNow.ToString('o')
    engines = $engines
    shared = $shared
    processes = $processes
  } | ConvertTo-Json -Compress -Depth 5 | Add-Content -LiteralPath $Output
}
