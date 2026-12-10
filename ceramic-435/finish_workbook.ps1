<#
  finish_workbook.ps1 — the ONLY way to save one of Wael's job workbooks.

  Why: a workbook opened through BindToMoniker (or a hidden Excel instance) has a hidden,
  minimized window. Saved like that, Excel later opens the file grey/blank ("الملف فاضي / تالف").
  This step: unhides + restores every window, activates the invoice sheet, saves,
  closes Excel if it is a hidden instance we started, then reads the saved .xlsx and
  repairs it on disk if a hidden/minimized view still slipped through.

  Usage:  powershell -File finish_workbook.ps1 -File "<full path .xlsx>" [-Sheet "الفاتورة"]
  Save this file as UTF-8 with BOM.
#>
param([Parameter(Mandatory)][string]$File, [string]$Sheet = "")

$wb  = [Runtime.InteropServices.Marshal]::BindToMoniker($File)
$app = $wb.Application

foreach ($w in $wb.Windows) { $w.Visible = $true; try { $w.WindowState = -4143 } catch {} }   # xlNormal
# activate the invoice (or the given sheet) so the file opens on it
$target = $null
if ($Sheet) { try { $target = $wb.Worksheets.Item($Sheet) } catch {} }
if (-not $target) { foreach ($ws in $wb.Worksheets) { if ($ws.Visible -eq -1 -and $ws.Name -like "*فاتور*" -and $ws.Name -notlike "*قديم*") { $target = $ws; break } } }
if ($target) { try { $target.Activate() } catch {} }
$wb.Save()

# a hidden Excel (started by BindToMoniker / New-Object) keeps the file locked and hidden: close it
$closed = $false
# 2026-11-18 (N4-3-743): the BindToMoniker instance was Visible but the workbook had 0 windows → it stayed
# open there, and when Wael double-clicked the file Excel showed it grey ("الملف تالف"). Close it in that case too.
# …but NOT when Wael has the file open in a visible Excel window (BindToMoniker may report 0 windows there too).
$base = [IO.Path]::GetFileNameWithoutExtension($File)
$userHasIt = @(Get-Process EXCEL -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -like "*$base*" }).Count -gt 0
if (-not $app.Visible -or ($wb.Windows.Count -eq 0 -and -not $userHasIt)) {
  $wb.Close($false)
  if ($app.Workbooks.Count -eq 0) { $app.Quit() }
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app)
  $closed = $true
}
$wb = $null; $app = $null; [GC]::Collect(); [GC]::WaitForPendingFinalizers()

# ---- verify on disk: <workbookView> must have no visibility="hidden" / minimized="1" ----
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
function Read-View($path) {
  $fs = [IO.File]::Open($path, 'Open', 'Read', 'ReadWrite')
  try {
    $z = New-Object IO.Compression.ZipArchive($fs, [IO.Compression.ZipArchiveMode]::Read)
    $sr = New-Object IO.StreamReader($z.GetEntry('xl/workbook.xml').Open())
    $x = $sr.ReadToEnd(); $sr.Close(); $z.Dispose(); return $x
  } finally { $fs.Close() }
}
$xml  = Read-View $File
$view = [regex]::Match($xml, '<workbookView[^>]*>').Value
$bad  = $view -match 'visibility="(hidden|veryHidden)"' -or $view -match 'minimized="(1|true)"'

if ($bad -and $closed) {
  # file is free: patch workbook.xml inside the zip
  $fs = [IO.File]::Open($File, 'Open', 'ReadWrite', 'None')
  $z  = New-Object IO.Compression.ZipArchive($fs, [IO.Compression.ZipArchiveMode]::Update)
  $e  = $z.GetEntry('xl/workbook.xml')
  $sr = New-Object IO.StreamReader($e.Open()); $x = $sr.ReadToEnd(); $sr.Close()
  $x  = [regex]::Replace($x, '(<workbookView[^>]*?)\s+(visibility="[^"]*"|minimized="[^"]*")', '$1')
  $x  = [regex]::Replace($x, '(<workbookView[^>]*?)\s+(visibility="[^"]*"|minimized="[^"]*")', '$1')
  $e.Delete(); $n = $z.CreateEntry('xl/workbook.xml')
  $sw = New-Object IO.StreamWriter($n.Open(), (New-Object Text.UTF8Encoding($false))); $sw.Write($x); $sw.Close()
  $z.Dispose(); $fs.Close()
  $view = [regex]::Match((Read-View $File), '<workbookView[^>]*>').Value
  $bad  = $view -match 'visibility="(hidden|veryHidden)"' -or $view -match 'minimized="(1|true)"'
  "patched workbook.xml on disk"
}

"saved: $((Get-Item -LiteralPath $File).LastWriteTime)  hidden-instance closed: $closed"
if ($bad) { "WARNING: saved view is still hidden/minimized: $view" } else { "OK: window visible on disk" }
