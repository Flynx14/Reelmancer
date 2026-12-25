# Baut das Setup für Windows aus einem gepackten Programmordner. Braucht nur das .NET Framework, das in Windows steckt.
#   .\bauen.ps1 -Programm <Ordner Reelmancer-win32-x64> -Ausgabe <Ordner>
param([Parameter(Mandatory)][string]$Programm, [Parameter(Mandatory)][string]$Ausgabe)
$ErrorActionPreference = 'Stop'
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$bau = Join-Path ([IO.Path]::GetTempPath()) ('reelmancer-setup-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $bau | Out-Null
New-Item -ItemType Directory -Force $Ausgabe | Out-Null
try {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [IO.Compression.ZipFile]::CreateFromDirectory($Programm, "$bau\programm.zip", 'Optimal', $false)
  @'
<?xml version="1.0" encoding="utf-8"?>
<assembly manifestVersion="1.0" xmlns="urn:schemas-microsoft-com:asm.v1">
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges><requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security></trustInfo>
</assembly>
'@ | Set-Content -Encoding utf8 "$bau\setup.manifest"
  $gemeinsam = '/nologo', '/codepage:65001', '/optimize', '/target:winexe', '/platform:x64', "/win32manifest:$bau\setup.manifest", '/r:System.IO.Compression.dll', '/r:System.IO.Compression.FileSystem.dll', '/r:Microsoft.CSharp.dll', '/r:System.Core.dll', '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll'
  & $csc $gemeinsam /define:ENTFERNEN "/out:$bau\entfernen.exe" "$PSScriptRoot\Setup.cs"; if ($LASTEXITCODE) { throw 'Entfernen.exe' }
  & $csc $gemeinsam "/resource:$bau\programm.zip,programm.zip" "/resource:$bau\entfernen.exe,entfernen.exe" "/out:$Ausgabe\Reelmancer-Setup-1.0.0.exe" "$PSScriptRoot\Setup.cs"; if ($LASTEXITCODE) { throw 'Setup' }
  Get-Item "$Ausgabe\Reelmancer-Setup-1.0.0.exe" | ForEach-Object { "$($_.FullName)  $([math]::Round($_.Length / 1MB, 1)) MB" }
} finally { Remove-Item -Recurse -Force $bau }
