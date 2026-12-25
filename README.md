# Reelmancer

A standalone video editor for Windows and Android. Cutting, text, effects, transitions, sound, automatic captions and export all run on your own device, without an account.

## Download

| Device | File | Requires |
| --- | --- | --- |
| Windows | [Reelmancer-Setup-1.0.0.exe](../../releases/download/v1.0.0/Reelmancer-Setup-1.0.0.exe) (about 214 MB) | Windows 10 or 11, 64-bit |
| Android | [Reelmancer-1.0.0.apk](../../releases/download/v1.0.0/Reelmancer-1.0.0.apk) (about 85 MB) | Android 10 or newer |

All versions are listed under [Releases](../../releases).

### Install on Windows

1. Download the setup file and double-click it.
2. The program is not code-signed, so Windows may show a warning. If you trust the source, click "More info" and then "Run anyway".
3. Click "Install". Reelmancer then appears in the Start menu and on the desktop.

To remove it, open Windows Settings and go to "Apps". Your projects and videos are kept.

### Install on Android

1. Download the APK on your phone and tap it.
2. Allow installation from this source.

So far the Android version has only been tested in a phone-sized window on a PC. Finished videos are saved to the gallery under `Movies/Reelmancer`.

### Check your download

`SHA256SUMS.txt` in the release contains the checksums. In PowerShell: `Get-FileHash <file>`.

## Guide

[GUIDE.md](GUIDE.md) explains the features, shortcuts and settings. The app starts in English. You can switch to German under Settings, General.

The image model for creating AI images offline is about 5 GB and is not included. AI images over the internet work without it.

## Build it yourself

| Folder | Contents |
| --- | --- |
| `editor` | the editor itself (Electron, JavaScript) |
| `android` | Android app: a WebView and a small local server in Java |
| `windows` | setup program for Windows (C#) |

- **AI components:** unpack `Reelmancer-AI-Components-1.0.0.zip` from the [release](../../releases/tag/v1.0.0) into `editor/ki`. They are too large for the repository itself.
- **Windows:** in `editor`, run `npm install`, then `npm start` or `npm run build`. `windows\bauen.ps1` builds the setup file.
- **Android:** install a JDK and put the Android packages Platform 36 and Build-Tools 36 into `android-sdk`, then run `node bauen.mjs` in `android`. The first build creates your own signing key in `android\schluessel`. Keep it out of the repository.
- **Tests:** in `editor`, run `npm test` and `npm run e2e`.

Code comments and some file names are in German.

## Third-party components

Electron, Mediabunny, Transformers.js, ONNX Runtime, Whisper and MediaPipe are covered by their own licences. See `editor/ki/LIZENZEN.txt` and "About and legal" in the settings.

Reelmancer is an independent project and is not affiliated with CapCut or ByteDance.
