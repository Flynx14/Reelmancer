# Reelmancer guide

The app starts in English. To use German, open Menu, Settings, General and change the language.

## First steps

The home screen shows "New project" and all your projects. New projects save themselves in `Videos\Reelmancer\Projekte`. The three dots below a project let you rename it, duplicate it or move it to the recycle bin. Projects stored elsewhere are saved with Ctrl+S. To return, open Menu, "Back to home".

- Left: the library with media, audio, text, stickers, effects, transitions, captions, filters and adjustment
- Centre: the player. Move clips, text and stickers directly in the picture, scale them at the corners and rotate them with the lower handle.
- Right: the properties of the selected clip. With nothing selected you see the project details, where "Edit" changes format, resolution and frame rate.
- Bottom: the timeline and its toolbar

Drag the borders between the areas to resize them. Ready-made arrangements are under "Layout" at the top right. A left click in the timeline moves the playhead there. "Full" below the player lowers the preview quality on slow computers. The export is not affected.

## Timeline switches

| Switch | Effect |
| --- | --- |
| Main track magnet | Gaps on the main track close by themselves |
| Snapping | Edges snap to neighbours, markers and the playhead |
| Linking | Text, sound and effects move with the clip they start above |
| Preview axis | The player shows the spot under the mouse |

## Settings

- "General" sets the language.
- "Appearance" has five colour themes, the accent colour, the interface size and a small map of the window. Drag one area onto another to swap them. You can save your own layouts.
- "Keyboard shortcuts" changes any shortcut: click it and press the new keys.
- "Connect to Claude" turns on the MCP server, see below.
- "About and legal" shows the terms of use, privacy information and licences.

## Connect to Claude

1. Open Settings, "Connect to Claude" and turn on "Allow Claude to control the editor".
2. For Claude Desktop, click "Save extension" and open the saved file. For Claude Code, copy the command shown and run it once in PowerShell.
3. Tell Claude what you want, for example a vertical video from the clips in a folder, with a title and music.

Claude can create projects, add media, cut, add text, effects and transitions, look at frames of the project and export videos to `Videos\Reelmancer\Exporte`. It does not overwrite existing files, and every step can be undone. The connection stays on your computer and is off by default. Pictures and text that Claude looks at are sent to Claude like any other input.

## Default shortcuts

| Key | Action |
| --- | --- |
| Space | Play or pause |
| Ctrl+B | Split at the playhead |
| A / B | Select / split by clicking |
| Q / W | Delete left / right of the playhead |
| Del | Delete |
| Ctrl+Z / Ctrl+Y | Undo / redo |
| Ctrl+D | Duplicate |
| Ctrl+click, Ctrl+A | Select several clips / all clips |
| Ctrl+G / Ctrl+Shift+G | Group / ungroup |
| Ctrl+C / Ctrl+X / Ctrl+V | Copy / cut / paste at the playhead |
| Ctrl+Shift+V | Paste only the edits onto the selected clip |
| Alt+G | Create compound clip |
| 1 to 9 | Switch the camera in a multicam clip |
| M | Set or remove a marker |
| F | Insert a freeze frame at the playhead |
| P / N / S | Main track magnet / snapping / preview axis |
| Left / right arrow | One frame, ten with Shift |
| Shift+Z, Ctrl++ / Ctrl+− | Show the whole timeline, zoom |
| Ctrl+N / Ctrl+O / Ctrl+S | New / open / save |
| Ctrl+I / Ctrl+E | Import / export |

## Video tools

- **Compound clips:** select several clips and press Alt+G. Double-click to open the compound clip. "Break compound clip apart" in the right-click menu brings the single clips back.
- **Stabilise:** measures camera shake and moves the picture against it. The picture is enlarged slightly.
- **Track motion:** available for clips above a video, such as text. Click the button, then click something with clear contrast in the picture.
- **Detect scenes and split:** cuts at hard scene changes.
- **Smooth slow motion:** appears under "Speed" when the speed is below 1. "Calculate motion" creates real in-between frames, "Blend frames" is faster. The new frames are only created on export.
- **Mask:** includes a pen for drawing freely and a text mask.
- **Auto reframe:** fills the format and keeps the person in the picture. For the whole project you find it under "Ratio" below the player.
- **Remove object:** fills a drawn area with its surroundings.
- **Enhance picture:** scales small videos up two or four times, removes noise and flicker, sharpens and adds motion blur. It does not invent details that the recording lacks.
- **Match colours:** under "Adjust", takes the colours from another clip or balances a picture by itself.

## People

- "Retouch" smooths and brightens skin and reshapes the figure. The background can bend slightly.
- "Light" under "Adjust" adds a new light source to people.
- "Body" under "Effects" has 14 effects such as a neon outline, flames or a blurred background.
- "Remove background" with "Cut out person" works without a green screen. For a green screen, tick "Chroma key" and click the background colour in the picture. Put the clip on a track above the new background.

These tools work best when the person is large in the picture.

## Captions and speech

- **Automatic captions:** open "Captions", "Automatic", choose the language and click "Create captions". Recognition runs on your own device. "Add an English translation below" adds a second line in English. Check the text, because single words can be wrong.
- **Edit by text:** select a clip and click "Recognise text of the clip". Mark words, filler words, repetitions or long pauses and cut them out.
- **Text to speech:** under "Text", speaks a text with the voices installed on your device.
- **Record:** under "Media", records the screen, a window, the camera or your voice.

## Several cameras and shorts

- Select clips recorded at the same time, right-click and choose "Create multicam clip". The sound aligns them. Keys 1 to 9 switch the camera, "Automatically by speaker" follows the loudest microphone.
- "Shorts" under "Media" looks for the liveliest parts by sound, crops them to vertical format and adds captions if you like. The app does not understand the content, so check its choices.

## AI pictures

Open "Media", "AI picture", describe the picture, choose a format and click "Create picture".

- **On this PC** uses the FLUX.2 klein 4B model. It is not part of the download. It is about 5 GB and belongs in a folder called `Bildmodell` next to the program folder.
- **Online** uses the free Pollinations service without an account. One picture every 45 seconds is possible, with a small logo in the corner. Your description is sent to this service, so do not include anything private.

## Sound

- "Noise suppression" reduces noise, mains hum, hiss and room echo. "Isolate voice" keeps only the voice or only the music, though traces remain audible.
- In an audio clip, drag the horizontal line for the volume and the round handles at the corners for fades. Red parts of the waveform are too loud.
- "Soundboard" under "Audio" shows sound effects from Myinstants and needs the internet. Many of these sounds come from films, games and songs. Check the rights before you publish a video that uses them.

## Effects, colour and text

- With a clip selected, an effect or filter applies to that clip. With nothing selected, it gets its own track above the whole picture.
- "Adjust" has sliders, HSL, curves, colour wheels and LUT files (`.cube`). "Save as preset" stores the look, "Apply to all" copies it to all videos and pictures.
- Text can have outlines, depth, gradients, glow and a box per line, and it can be animated by letter, word or line.
- The star on a tile keeps it under "Saved".

## Android

- Tap to select a clip, hold and drag to move it, and use the white handles to trim it. Two fingers zoom the timeline, or scale and rotate a clip in the picture.
- Finished videos are saved to the gallery under `Movies/Reelmancer`. Keep the app open while exporting, because Android can stop it in the background.
- Projects are stored inside the app. If Android asks about app data when you uninstall, keep it, or the projects are lost. Projects from a PC do not find their videos on the phone by themselves.
- Offline AI pictures, the connection to Claude and screen recording are not included.
