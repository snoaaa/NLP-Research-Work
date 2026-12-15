# Backend: transcription service

A small [FastAPI](https://fastapi.tiangolo.com/) service that receives an audio file and returns its text as JSON, with timed segments. It is the speech-to-text half of KCS Media Studio; the [frontend](../frontend/README.md) calls it.

> **Run it (one line):** `uvicorn app.main:app --port 8000` from this folder, after the setup below.

## Contents
1. [What it does](#1-what-it-does)
2. [Requirements](#2-requirements)
3. [Install](#3-install)
4. [Run](#4-run)
5. [API reference](#5-api-reference)
6. [Speech engines](#6-speech-engines)
7. [Configuration](#7-configuration)
8. [How a request is processed](#8-how-a-request-is-processed)
9. [Tests](#9-tests)
10. [Project layout](#10-project-layout)
11. [Troubleshooting](#11-troubleshooting)
12. [Known limitations](#12-known-limitations)

## 1. What it does
- `POST /transcribe` accepts one audio (or video) file and an optional language code.
- It converts the file to 16 kHz mono WAV with FFmpeg, runs a speech model on it, and returns `{ text, segments, model, ... }`.
- If anything goes wrong it returns a clear error (`{"error": {"code", "message"}}`). **It never returns a made-up transcript**: an empty result is reported as an error, not as placeholder text.
- Two interchangeable engines sit behind the same API: OpenAI Whisper (default) and Meta MMS with per-language adapters (`ASR_ENGINE=mms`).

## 2. Requirements
| Need | Notes |
|---|---|
| Python 3.10 or newer | Tested with 3.11 and 3.13. |
| FFmpeg on the `PATH` | `ffmpeg -version` must work in the terminal that starts the server. |
| About 1 GB free disk for Whisper `base` | The MMS base model needs several GB more. Models download on first start. |
| 4 GB RAM or more | A CPU is enough for short clips; a GPU is used automatically if PyTorch finds one. |
| Internet on first start only | To download the model. |

## 3. Install
**Windows (PowerShell)**
```powershell
winget install Gyan.FFmpeg          # then open a NEW terminal so the PATH updates
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```
**macOS / Linux**
```bash
brew install ffmpeg                  # or: sudo apt install ffmpeg
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```
The first start downloads the Whisper `base` model (about 140 MB) into `~/.cache/whisper`.

## 4. Run
```bash
uvicorn app.main:app --port 8000          # add --reload while developing
```
Then open <http://localhost:8000/docs> for the interactive API page, or check:
```bash
curl http://localhost:8000/health
# {"status":"ok","model":"whisper-base","model_error":null,"ffmpeg":true}
```
`status` is `degraded` if the model failed to load (the server still starts and reports the reason in `model_error`).

## 5. API reference

### `GET /health`
Returns `{ "status": "ok" | "degraded", "model": string|null, "model_error": string|null, "ffmpeg": boolean }`.

### `POST /transcribe`
`multipart/form-data` with:

| Field | Required | Meaning |
|---|---|---|
| `file` | yes | Audio in any format FFmpeg reads (wav, mp3, m4a, ogg, **webm**, ...) or a video (its audio track is used). |
| `language` | no | `bas` (Basaa), `ewo` (Ewondo), `bbj` (Ghomála), or any Whisper language code. |

```bash
curl -F "file=@clip.webm" -F "language=bas" http://localhost:8000/transcribe
```
```python
import requests
r = requests.post("http://localhost:8000/transcribe",
                  files={"file": open("clip.webm", "rb")}, data={"language": "bas"})
print(r.status_code, r.json())
```

**Success: `200`**
```json
{
  "text": "Pobakiri.",
  "segments": [{ "start": 0.0, "end": 1.0, "text": "Pobakiri." }],
  "model": "whisper-base",
  "language": "bas",
  "decode_language": "fr",
  "duration": 1.16
}
```
| Field | Meaning |
|---|---|
| `text` | The recognised text, Unicode NFC, spaces tidied. |
| `segments` | Timed pieces `{start, end, text}` in seconds. Times are clamped to the clip length. If the model gives no timing, one segment covers the whole clip, so subtitle export always has something to use. |
| `model` | Which engine and model produced the text. |
| `language` | The language the caller asked for. |
| `decode_language` | The language code actually given to the model (see [Whisper](#whisper-default)). |
| `duration` | Length of the audio in seconds after conversion. |

**Errors.** Every failure has the same shape and **no text**:
```json
{ "error": { "code": "invalid_audio", "message": "The uploaded file could not be read as audio." } }
```
| HTTP | `code` | Meaning |
|---|---|---|
| 400 | `bad_request` | No `file` field was sent. |
| 400 | `empty_file` | The file has no bytes. |
| 400 | `invalid_audio` | The file is not readable as audio. |
| 400 | `conversion_timeout` | FFmpeg took too long. |
| 400 | `audio_too_long` | Longer than `MAX_DURATION_S`. |
| 400 | `language_required` / `language_not_supported` | MMS engine only: no or unknown language (the message lists the available ones). |
| 413 | `file_too_large` | Larger than `MAX_UPLOAD_MB`. |
| 422 | `empty_transcript` | The model produced no text for this audio. |
| 500 | `model_error` / `internal_error` | The model or the server failed. |
| 503 | `model_unavailable` / `ffmpeg_missing` | The model is not loaded / FFmpeg is not installed. |

## 6. Speech engines
Selected with the `ASR_ENGINE` environment variable. The request and response format are identical for both.

### Whisper (default)
`ASR_ENGINE=whisper`. OpenAI Whisper, size set by `WHISPER_MODEL` (default `base`).
Whisper has **no language token for Basaa, Ewondo or Ghomála**. For those codes the service decodes with `WHISPER_FALLBACK_LANGUAGE` (default `fr`) and reports it as `decode_language`. As a result Whisper tends to hear these languages as French-sounding words. This engine is the baseline, not the solution.

### MMS with trained adapters
`ASR_ENGINE=mms`. Meta's `facebook/mms-1b-all` plus one small adapter per language. Output is character-level, so it cannot invent whole phrases.
Put each trained language here (default folder `backend/models`, override with `MMS_ADAPTERS_DIR`):
```
models/bas/adapter.bas.safetensors
models/bas/vocab.json
models/ewo/adapter.ewo.safetensors
models/ewo/vocab.json
```
Then start with:
```powershell
$env:ASR_ENGINE = "mms"; uvicorn app.main:app --port 8000      # Windows
ASR_ENGINE=mms uvicorn app.main:app --port 8000                  # macOS / Linux
```
The several-GB base model is downloaded once on first start. Switching language only swaps the adapter and output layer. A request for a language without an adapter returns `language_not_supported`.
> Status: the MMS engine is written and its decoding step is unit-tested, but it has not yet been run with a trained adapter in this repository (training happens on Google Colab).

## 7. Configuration
All optional environment variables.

| Variable | Default | Purpose |
|---|---|---|
| `ASR_ENGINE` | `whisper` | `whisper` or `mms`. |
| `WHISPER_MODEL` | `base` | `tiny`, `base`, `small`, `medium`, ... Larger is slower. |
| `WHISPER_FALLBACK_LANGUAGE` | `fr` | Whisper language used for ewo, bas, bbj. |
| `MMS_ADAPTERS_DIR` | `backend/models` | Folder with the trained adapters. |
| `MMS_BASE_MODEL` | `facebook/mms-1b-all` | MMS base checkpoint. |
| `MAX_UPLOAD_MB` | `50` | Upload size limit. |
| `MAX_DURATION_S` | `300` | Audio length limit. |
| `CORS_ORIGINS` | `http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173,http://127.0.0.1:3000` | Browser origins allowed to call the API (comma separated). Add your deployed frontend here. |

## 8. How a request is processed
1. The upload is streamed to a temporary folder, enforcing the size limit; an empty file is rejected.
2. FFmpeg converts it to 16 kHz, mono, 16-bit WAV (`-vn` drops any video stream). Failure becomes `invalid_audio`.
3. The duration is checked against `MAX_DURATION_S`.
4. The selected engine transcribes the WAV (one inference at a time, behind a lock; the work runs off the event loop so `/health` stays responsive).
5. Text is normalised (Unicode NFC, spaces collapsed), so ɔ ə ɛ ŋ and tone marks keep one consistent encoding.
6. Empty text becomes `empty_transcript`; otherwise segments are clamped to the clip length and returned.
7. The temporary folder is always deleted.

## 9. Tests
```bash
pytest
```
14 tests cover: a valid clip, the one-segment fallback, segment clamping (including past-end segments), empty / non-audio / missing / oversized files, an empty transcript, model-unavailable, health states, and the MMS decoding step. They use a stand-in model, so they do not download Whisper; the audio cases need FFmpeg (they are skipped without it).

## 10. Project layout
```
backend/
  app/main.py         routes, validation, error handling, CORS
  app/audio.py        FFmpeg conversion, WAV helpers
  app/asr.py          engine interface, Whisper engine, text normalisation, engine selection
  app/mms_engine.py   MMS + adapters engine, CTC decoding
  app/schemas.py      response models
  app/errors.py       API error type
  tests/              pytest tests
  models/             (not in git) trained adapters for ASR_ENGINE=mms
  requirements.txt
```

## 11. Troubleshooting
| Symptom | Fix |
|---|---|
| `ffmpeg_missing` or `"ffmpeg": false` in `/health` | Install FFmpeg and start the server from a **new** terminal so the `PATH` is refreshed. |
| Server starts but `/health` says `degraded` | Read `model_error`. Usually the model download failed (no internet). |
| First start is very slow | The model is downloading. On an unstable connection download `base.pt` with a resumable tool (`curl -C -`) into `~/.cache/whisper` and check its SHA-256, which is the 64-character hex string in the download URL. |
| Browser says CORS error | Add the page's origin to `CORS_ORIGINS`. |
| A request takes many seconds | CPU inference is shared with everything else on the machine; try `WHISPER_MODEL=tiny`, or close heavy applications. |
| `language_not_supported` | MMS engine has no adapter for that code; train it or add its folder under `models/`. |
| Port 8000 busy | Use `--port 8001` and set the frontend's `VITE_API_URL` to match. |

## 12. Known limitations
- Whisper is not trained on these languages. Measured on the 363 Basaa sample clips (see [`../frontend/public/results/basaa_whisper-base.json`](../frontend/public/results/basaa_whisper-base.json)), Whisper `base` scores 330% WER and 257% CER; error rates above 100% happen because it returns whole French phrases for one-word recordings.
- There is no authentication or rate limiting. Run it on a trusted network (it is meant for a local demo), or put it behind a gateway.
- Only one transcription runs at a time.
