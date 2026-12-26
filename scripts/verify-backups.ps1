[CmdletBinding()]
param([string]$Folder = (Join-Path $HOME 'HanGyeol-Backups'))
$ErrorActionPreference = 'Stop'
$files = @(Get-ChildItem -LiteralPath $Folder -File -Filter '*.json')
if (!$files.Count) { throw 'No JSON backups found.' }
$failed = 0
foreach ($file in $files) {
    try {
        $data = Get-Content -LiteralPath $file.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
        foreach ($key in 'hangyeol_vocab_v1','hangyeol_notes_v1','hangyeol_chat_v1') {
            if ($data.$key -isnot [array]) { throw 'Missing list' }
        }
        if ($null -eq $data.hangyeol_stats_v2.xp -or
            $data.hangyeol_stats_v2.masteredGrammarIds -isnot [array] -or
            $data.hangyeol_daily_plan_v1.drawnCardIds -isnot [array] -or
            $null -eq $data.hangyeol_checkin_v1) { throw 'Missing progress' }
        $papers = 'absent'
        $answers = 0
        if ($data.PSObject.Properties['hangyeol_practice_v1']) {
            if ($data.hangyeol_practice_v1 -isnot [array]) { throw 'Invalid papers' }
            $papers = $data.hangyeol_practice_v1.Count
            foreach ($paper in $data.hangyeol_practice_v1) {
                if (!$paper.id -or $paper.answers -isnot [array] -or $paper.questions -isnot [array] -or
                    $paper.answers.Count -gt $paper.questions.Count) { throw 'Invalid attempt' }
                for ($i=0; $i -lt $paper.answers.Count; $i++) {
                    if ($paper.answers[$i].questionId -cne $paper.questions[$i].id) { throw 'Question mismatch' }
                }
                $answers += $paper.answers.Count
            }
        }
        [pscustomobject]@{
            File=$file.Name; Words=$data.hangyeol_vocab_v1.Count; XP=$data.hangyeol_stats_v2.xp
            Grammar=$data.hangyeol_stats_v2.masteredGrammarIds.Count; Notes=$data.hangyeol_notes_v1.Count
            Papers=$papers; Answers=$answers; SHA256=(Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash
        } | Format-List
    } catch {
        $failed++
        Write-Warning ("Keep original. Check incomplete or invalid file: " + $file.Name)
    }
}
if ($failed) { throw 'Backup check incomplete. Do not replace any data.' }
Write-Output 'Structure check passed. Compare counts with each source.'
