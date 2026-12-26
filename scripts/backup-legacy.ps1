# Read one legacy save before replacing the old Render service. No writes to the server.
[CmdletBinding()]
param([string]$FromFile, [string]$Destination = (Join-Path $HOME 'Downloads'))
$ErrorActionPreference = 'Stop'
if ($FromFile) {
    $record = Get-Content -LiteralPath $FromFile -Encoding UTF8 -Raw | ConvertFrom-Json
} else {
    $secret = Read-Host 'Your own legacy save code' -AsSecureString
    $code = [System.Net.NetworkCredential]::new('', $secret).Password.Trim()
    if ($code -notmatch '^[a-zA-Z0-9_-]{4,32}$') { throw 'Invalid legacy code.' }
    try {
        $record = Invoke-RestMethod -Method Get -Uri "https://hangyeol.onrender.com/api/progress/$code" -TimeoutSec 100 -MaximumRedirection 0
    } catch {
        throw 'Legacy server unavailable. Keep local exports. No backup created.'
    } finally {
        $code = $null
        $secret.Dispose()
    }
}
if ($null -ne $record.exists) {
    if (!$record.exists) { throw 'No legacy save found. Do not clear the local browser.' }
    $record = $record.data
}
$backup = [ordered]@{ app='hangyeol'; version=2; exportedAt=[DateTime]::UtcNow.ToString('o') }
foreach ($key in 'hangyeol_vocab_v1','hangyeol_stats_v2','hangyeol_chat_v1','hangyeol_daily_plan_v1','hangyeol_checkin_v1','hangyeol_notes_v1','hangyeol_practice_v1') {
    if ($null -ne $record.$key) { $backup[$key] = $record.$key }
}
if ($backup.Count -eq 3) { throw 'No recognized learning data.' }
$path = Join-Path $Destination ('hangyeol-legacy-' + [guid]::NewGuid().ToString('N') + '.json')
$json = ConvertTo-Json -InputObject $backup -Depth 80 -Compress
$stream = [IO.File]::Open($path, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write)
try {
    $bytes = [Text.Encoding]::UTF8.GetBytes($json)
    $stream.Write($bytes,0,$bytes.Length)
} finally { $stream.Dispose() }
if ([IO.File]::ReadAllText($path) -cne $json) { throw 'Backup verification failed.' }
Write-Output "Saved $path"
