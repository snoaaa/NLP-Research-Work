# Frontend: caption editor

A React single-page app where a person picks or records a clip, transcribes it with the [backend](../backend/README.md), corrects the captions, and exports a WebVTT subtitle file. The look follows Gemini's web interface: Material 3 colour roles, pill buttons, rounded surfaces, light and dark modes. It uses no logo, emoji or icon font, only text labels.

> **Run it (one line):** start the backend, then in this folder run `npm install` once and `npm run dev`, and open <http://127.0.0.1:5173>.

## Contents
1. [What it does](#1-what-it-does)
2. [Requirements](#2-requirements)
3. [Install and run](#3-install-and-run)
4. [Using the app](#4-using-the-app)
5. [How it talks to the backend](#5-how-it-talks-to-the-backend)
6. [WebVTT export](#6-webvtt-export)
7. [Configuration](#7-configuration)
8. [Adding demo material](#8-adding-demo-material)
9. [Tests and build](#9-tests-and-build)
10. [Project layout](#10-project-layout)
11. [Theming](#11-theming)
12. [Deploying](#12-deploying)
13. [Troubleshooting](#13-troubleshooting)
14. [Limitations](#14-limitations)

## 1. What it does
| Capability | Detail |
|---|---|
| Choose a clip | 14 Basaa sample clips, upload a file, or record from the microphone. |
| Waveform | Decoded with the Web Audio API and drawn on a canvas, with caption regions, played portion and playhead. Play/pause button or the Space key; click the waveform or use the arrow keys to seek. |
| Transcribe | Sends the clip and chosen language to `POST /transcribe`. |
| Edit captions | Start time, end time and text of every caption are editable; add or delete captions; play one caption. Edits are saved in the browser per clip and language. |
| Special characters | Keys for ɔ ɛ ə ɨ ʉ ŋ ɲ ʔ and the tone marks (grave, acute, circumflex, caron, macron), inserted at the cursor. A check shows whether the **Charis SIL** font loaded. |
| Export | A valid `.vtt` file, checked live in a real `<video>` element with a captions track. |
| Reference (samples only) | Shows the French word, the reference word and the character error of the current caption. |
| Evaluation results | The measured accuracy numbers stored in `public/results/`. |

When the service fails or hears nothing, the app shows the service's own error code and message. It never fills in text by itself.

## 2. Requirements
- Node.js 18 or newer (tested with Node 24) and npm.
- The [backend](../backend/README.md) running (default `http://localhost:8000`). Without it you can still open clips and edit captions, but not transcribe.
- A current Chrome, Edge or Firefox. Safari may not decode `.webm` audio.

## 3. Install and run
```bash
cd frontend
npm install
npm run dev          # http://127.0.0.1:5173
```
| Command | Does |
|---|---|
| `npm run dev` | Development server with hot reload. |
| `npm run build` | Production build into `dist/`. |
| `npm run preview` | Serves the production build. |
| `npm test` | Unit tests (Vitest). |

## 4. Using the app
1. **Check the status line** at the bottom of the left sidebar: `Service connected · whisper-base` means the backend is reachable.
2. **Choose a clip:** click a sample on the left, press **Upload audio**, or press **Record** and then **Stop recording**.
3. **Choose the language** (Basaa, Ewondo or Ghomála) in the bar at the bottom.
4. Press **Transcribe**. A progress bar shows while the service works. The captions appear in the **Captions** card.
5. **Correct the text.** Click inside a caption, then use the character keys; a tone mark is placed after the letter before the cursor. Adjust the start and end times if needed; press **Play** on a row to hear that caption.
6. **Check the result** in **Preview and export**: play the video and watch the captions appear. The label shows `Valid WebVTT` or lists what to fix.
7. Press **Download .vtt**.

Sample clips are tagged `train` or `test`. `test` clips come from a speaker held out of model training, so they are the honest ones to demonstrate a trained model on.

## 5. How it talks to the backend
`src/lib/api.js` calls two endpoints (full reference in the [backend README](../backend/README.md#5-api-reference)):

- `GET /health` every 10 seconds, to show the service status.
- `POST /transcribe` with `multipart/form-data` fields `file` and `language`. The response `{ text, segments:[{start,end,text}], model, language, decode_language, duration }` fills the captions. Error responses `{ error: { code, message } }` are shown unchanged.

The same contract is used whichever engine (Whisper or MMS) the backend runs, so nothing in the interface changes when a trained model is plugged in.

## 6. WebVTT export
`src/lib/vtt.js` builds the file:
- First line `WEBVTT`, then numbered cues with timings `HH:MM:SS.mmm --> HH:MM:SS.mmm`, in time order.
- `&`, `<`, `>` are escaped and blank lines inside a cue are removed; IPA letters and tone marks are written untouched (UTF-8).
- Empty captions are left out; end times are clamped to the audio length.
- A caption whose end is not after its start is flagged and blocks the download.
The preview `<video>` loads the same text as a captions track, so what you see is how a browser player shows it.

## 7. Configuration
| Variable | Default | Meaning |
|---|---|---|
| `VITE_API_URL` | `http://localhost:8000` | Base URL of the backend. Set it in a `.env` file in this folder, for example `VITE_API_URL=http://192.168.1.20:8000`. |

The backend must list the page's origin in its `CORS_ORIGINS`.

## 8. Adding demo material
- **Sample clips:** put the audio file in `public/samples/` and add an entry to `public/samples/manifest.json`:
  `{ "id", "language", "category", "french", "reference", "file", "speaker", "split" }` (`split` is `train`, `val` or `test`).
- **More evaluation runs:** copy the `summary.json` written by `evaluation/run_eval.py` into `public/results/`, create an examples file of `{id, french, reference, output}` rows, and list both in `public/results/index.json`. A selector then appears in the results page, for example to compare Whisper with a trained MMS adapter.

## 9. Tests and build
```bash
npm test         # 17 tests: WebVTT format and escaping, validation, error-rate maths
npm run build
```
The tests cover the pure logic in `src/lib`. The interface itself was checked manually in a browser against the live backend: transcription, waveform, editing, special characters, saved edits, export, and the browser's parsing of the `.vtt` as a captions track.

## 10. Project layout
```
frontend/
  index.html
  src/
    main.jsx                     entry; loads the fonts
    App.jsx                      state: clip, captions, playback, recording, transcription
    styles.css                   Gemini-style theme tokens and layout
    lib/api.js                   backend client
    lib/audio.js                 Web Audio decoding to peaks, helpers
    lib/vtt.js                   WebVTT building and validation
    lib/text.js                  text comparison, special-character lists
    components/Waveform.jsx      canvas waveform and seeking
    components/SegmentEditor.jsx caption rows
    components/CharPalette.jsx   letter and tone-mark keys, font check
    components/CaptionPreview.jsx  <video> with the .vtt track, download
    components/ResultsPanel.jsx  evaluation results view
  public/samples/                demo clips and manifest.json
  public/results/                measured evaluation results
  tests/vtt.test.js
```

## 11. Theming
Colours are CSS variables at the top of `src/styles.css`, named after Material 3 roles (`--primary`, `--surface`, `--outline`, ...). Light and dark palettes follow Gemini's. The **Theme** button in the sidebar cycles system, light and dark. Roboto is bundled as the fallback for Google Sans, which cannot be redistributed; if Google Sans is installed on the computer it is used first. Caption text uses **Charis SIL**, which has the IPA letters and combining tone marks these languages need.

## 12. Deploying
`npm run build` produces static files in `dist/`; host them on any static server. Build with `VITE_API_URL` pointing at the deployed backend, and add the site's address to the backend's `CORS_ORIGINS`. Microphone recording works only on `localhost` or over HTTPS.

## 13. Troubleshooting
| Symptom | Fix |
|---|---|
| `Service not reachable` | Start the backend; check `VITE_API_URL`; check the port. |
| Browser console shows a CORS error | Add the page's origin to the backend's `CORS_ORIGINS`. |
| `decode_failed` after choosing a file | The browser could not decode that audio; use wav, mp3 or webm, or try Chrome. |
| Microphone message | Allow microphone access for the site; it needs `localhost` or HTTPS. |
| Transcribing is slow | The speech model runs on the backend's CPU; close heavy applications, or run the backend with `WHISPER_MODEL=tiny`. |
| Letters show as empty boxes | The font did not load; the badge beside the character keys should read `Charis SIL loaded`. Reinstall with `npm install`. |

## 14. Limitations
- Captions are one text line per segment; no multi-line layout or speaker names.
- Edits live in the browser's local storage only; clearing site data deletes them. Export the `.vtt` to keep a copy.
- The transcription quality is that of the backend's model. With Whisper it is poor on these languages; see the **Evaluation results** tab or [`public/results/basaa_whisper-base.json`](public/results/basaa_whisper-base.json).
