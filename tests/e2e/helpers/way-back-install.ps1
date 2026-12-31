# Reads what is installed for tests/e2e/way-back.spec.ts: the entries of this
# program in the Apps list, its program folders and the Start menu and desktop
# links to it, what Windows reads of the signature of the installer named and of
# each uninstaller (its status and the signing certificate's thumbprint), and
# whether this is an administrator, as the installer was run by. Prints one JSON
# line. It changes nothing. A GitHub runner only.
param([string]$Installer)
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$keys = @(
  'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
)
$entries = @(Get-ItemProperty -Path $keys | Where-Object { $_.DisplayName -like 'AI Code Conductor*' -or $_.DisplayName -like 'AI Dev Conductor*' } | ForEach-Object {
  [pscustomobject]@{
    displayName = $_.DisplayName
    version = $_.DisplayVersion
    hive = ($_.PSPath -replace '^.*::(HKEY_[A-Z_]+).*$', '$1')
  }
})
$folders = @()
foreach ($root in @((Join-Path $env:LOCALAPPDATA 'Programs'), $env:ProgramFiles, ${env:ProgramFiles(x86)})) {
  foreach ($d in @(Get-ChildItem -LiteralPath $root -Directory | Where-Object { $_.Name -like '*Conductor*' })) {
    $exes = @(Get-ChildItem -LiteralPath $d.FullName -File -Filter '*.exe' | ForEach-Object { $_.Name })
    $folders += [pscustomobject]@{ path = $d.FullName; exes = $exes }
  }
}
$places = [ordered]@{
  startMenuUser = [Environment]::GetFolderPath('Programs')
  startMenuAll = [Environment]::GetFolderPath('CommonPrograms')
  desktopUser = [Environment]::GetFolderPath('Desktop')
  desktopAll = [Environment]::GetFolderPath('CommonDesktopDirectory')
}
$shell = New-Object -ComObject WScript.Shell
$links = @()
foreach ($name in $places.Keys) {
  $at = $places[$name]
  if (-not $at -or -not (Test-Path -LiteralPath $at)) { continue }
  foreach ($l in @(Get-ChildItem -LiteralPath $at -File -Filter '*.lnk' -Recurse -Depth 2)) {
    $target = $shell.CreateShortcut($l.FullName).TargetPath
    if ($l.Name -like '*Conductor*' -or $target -like '*Conductor*') {
      $links += [pscustomobject]@{ place = $name; name = $l.Name; target = $target; targetThere = [bool]($target -and (Test-Path -LiteralPath $target)) }
    }
  }
}
$signed = @($Installer)
foreach ($f in $folders) { foreach ($x in @($f.exes | Where-Object { $_ -like 'Uninstall*' -or $_ -like 'unins*' })) { $signed += Join-Path $f.path $x } }
$signatures = @($signed | Where-Object { $_ } | ForEach-Object {
  $read = Get-AuthenticodeSignature -LiteralPath $_
  [pscustomobject]@{ name = (Split-Path -Leaf $_); status = [string]$read.Status; signer = [string]$read.SignerCertificate.Thumbprint }
})
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$administrator = ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
[pscustomobject]@{ entries = @($entries); folders = @($folders); links = @($links); signatures = @($signatures); administrator = [bool]$administrator } | ConvertTo-Json -Depth 6 -Compress
