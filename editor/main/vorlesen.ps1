# Spricht einen Text mit den Stimmen von Windows in eine WAV-Datei oder listet die Stimmen auf. Läuft ohne Internet.
param([switch]$Liste, [string]$TextDatei, [string]$Ziel, [string]$Stimme, [double]$Tempo = 1)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media, ContentType = WindowsRuntime]
[void][Windows.Storage.Streams.DataReader, Windows.Storage, ContentType = WindowsRuntime]
$stimmen = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices
if ($Liste) { $stimmen | ForEach-Object { "$($_.Id)|$($_.DisplayName -replace '^Microsoft ', '')|$($_.Language)" }; exit 0 }
$warte = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Wait-Operation($op, [Type]$typ) { $t = $warte.MakeGenericMethod($typ).Invoke($null, @($op)); $t.Wait(); $t.Result }
$s = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
$wahl = $stimmen | Where-Object { $_.Id -eq $Stimme } | Select-Object -First 1
if ($wahl) { $s.Voice = $wahl }
$s.Options.SpeakingRate = [Math]::Max(0.5, [Math]::Min(3, $Tempo))
$strom = Wait-Operation ($s.SynthesizeTextToStreamAsync([IO.File]::ReadAllText($TextDatei, [Text.Encoding]::UTF8))) ([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
$leser = New-Object Windows.Storage.Streams.DataReader($strom.GetInputStreamAt(0))
[void](Wait-Operation ($leser.LoadAsync([uint32]$strom.Size)) ([uint32]))
$daten = New-Object byte[] ([int]$strom.Size)
$leser.ReadBytes($daten)
[IO.File]::WriteAllBytes($Ziel, $daten)
