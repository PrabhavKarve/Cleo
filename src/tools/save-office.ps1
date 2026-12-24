# Saves every changed file open in Word, Excel and PowerPoint. Files that were never
# saved, or are read-only, get a new name in the given folder. Prints base64 JSON.
param([Parameter(Mandatory)][string]$Folder)
$out = @{ saved = @(); failed = @(); untitled = $false }
$stamp = Get-Date -Format 'yyyy-MM-dd HH.mm.ss'
$apps = @(
  @{ id = 'Word.Application'; files = 'Documents'; ext = '.docx'; format = 16 },
  @{ id = 'Excel.Application'; files = 'Workbooks'; ext = '.xlsx'; format = 51 },
  @{ id = 'PowerPoint.Application'; files = 'Presentations'; ext = '.pptx'; format = 24 }
)
foreach ($a in $apps) {
  # Not running, or not reachable: then closing its window asks the user, as usual.
  try { $app = [Runtime.InteropServices.Marshal]::GetActiveObject($a.id) } catch { continue }
  $alerts = $null
  try {
    $alerts = $app.DisplayAlerts
    $app.DisplayAlerts = if ($a.ext -eq '.xlsx') { $false } elseif ($a.ext -eq '.pptx') { 1 } else { 0 }
    foreach ($f in @($app.($a.files))) {
      $name = '?'
      try {
        $name = [string]$f.Name
        if ($f.Saved) { continue }
        if ($f.Path -and -not $f.ReadOnly) { $f.Save() }
        else {
          [void][IO.Directory]::CreateDirectory($Folder)
          $ext = $a.ext; $format = $a.format
          if ($f.HasVBProject) { $ext = $ext -replace 'x$', 'm'; $format = @{ '.docm' = 13; '.xlsm' = 52; '.pptm' = 25 }[$ext] }
          $base = Join-Path $Folder ("{0} {1}" -f [IO.Path]::GetFileNameWithoutExtension($name), $stamp)
          $to = $base + $ext; $n = 2
          while (Test-Path -LiteralPath $to) { $to = "$base ($n)$ext"; $n++ }
          if ($a.ext -eq '.docx') { $f.SaveAs2($to, $format) } else { $f.SaveAs($to, $format) }
          $out.untitled = $true
        }
        if (-not $f.Saved) { throw 'still unsaved' }
        $out.saved += [string]$f.Name
      } catch { $out.failed += $name }
    }
  } catch { $out.failed += $a.id.Split('.')[0] }
  finally { if ($null -ne $alerts) { try { $app.DisplayAlerts = $alerts } catch { } } }
}
[Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $out -Compress))))
