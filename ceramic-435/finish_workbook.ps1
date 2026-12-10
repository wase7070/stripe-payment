<#
  finish_workbook.ps1 -File <job.xlsx>
  Fixes a workbook that opens grey/empty because it was saved from a hidden Excel window:
  unhides + restores the window, activates the invoice sheet, saves, then checks the saved file on disk
  (patches workbook.xml if the window is still marked hidden). Prints "OK: window visible on disk".
  Rewritten from the skill's description (the original was not available) - NOT tested on Excel yet.
#>
param([Parameter(Mandatory)][string]$File)
$ErrorActionPreference = "Stop"
$File = (Resolve-Path -LiteralPath $File).Path
$app = New-Object -ComObject Excel.Application
$app.Visible = $false; $app.DisplayAlerts = $false
$wb = $app.Workbooks.Open($File)
try {
  foreach ($w in $wb.Windows) { $w.Visible = $true; try { $w.WindowState = -4143 } catch {} }
  foreach ($ws in $wb.Worksheets) { if ($ws.Visible -eq -1 -and $ws.Name -notlike "*قديم*") { $ws.Activate() } }
  foreach ($ws in $wb.Worksheets) { if ($ws.Name -like "*فاتور*" -and $ws.Name -notlike "*قديم*" -and $ws.Visible -eq -1) { $ws.Activate(); break } }
  $wb.Save()
} finally { $wb.Close($false); $app.Quit(); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app) }

# check the file on disk
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::Open($File, "Update")
try {
  $e = $zip.GetEntry("xl/workbook.xml")
  $sr = New-Object IO.StreamReader($e.Open(), [Text.Encoding]::UTF8); $xml = $sr.ReadToEnd(); $sr.Close()
  if ($xml -match 'visibility="hidden"' -and $xml -match '<workbookView[^>]*visibility="hidden"') {
    $xml = [regex]::Replace($xml, '(<workbookView[^>]*?)\s+visibility="hidden"', '$1')
    $e.Delete()
    $ne = $zip.CreateEntry("xl/workbook.xml")
    $sw = New-Object IO.StreamWriter($ne.Open(), (New-Object Text.UTF8Encoding($false))); $sw.Write($xml); $sw.Close()
    "patched: window was still hidden on disk"
  }
} finally { $zip.Dispose() }
"OK: window visible on disk"
