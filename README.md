# KCS Media Studio

**Captions for Cameroonian languages.** A web application that turns speech in Basaa, Ewondo, and Ghomála into editable captions and exports a valid WebVTT (`.vtt`) subtitle file, built as the demonstration for the AfricaNLP 2027 workshop (co-located with EACL 2027).

> **Quick run (after setup):** start the backend from `backend/` with `uvicorn app.main:app --port 8000`, start the frontend from `frontend/` with `npm run dev`, and open <http://127.0.0.1:5173>.

## Why

Commercial speech recognition has no native support for Cameroonian languages such as Basaa, Ewondo, or Ghomála. A baseline evaluation of OpenAI Whisper (`base`) across 362 scored Basaa recordings shows **330.2% word error rate (WER)** and **256.6% character error rate (CER)** because Whisper falls back to French-sounding phrases (see the measured results in [`frontend/public/results/`](frontend/public/results/basaa_whisper-base.json), also viewable inside the app's **Evaluation results** tab).

This project connects:
1. A **FastAPI transcription service** (`backend/`) that normalises uploaded audio with FFmpeg and runs ASR (`whisper` baseline or `mms` with per-language adapters).
2. A **React caption editor** (`frontend/`) where speakers review the waveform, fix orthography and tone marks with the **Charis SIL** font and special-character palette, preview captions live in a browser video player, and export `.vtt` files.

## Architecture

```
   audio / video clip
          |
          v
 +------------------------+   POST /transcribe    +------------------------------+
 |  Frontend (React)      | --------------------> |  Backend (FastAPI)           |
 |  - waveform & playback |   file + language     |  - FFmpeg -> 16 kHz mono WAV |
 |  - caption editor      | <-------------------- |  - Speech engine:            |
 |  - Charis SIL palette  |   text + segments     |      * whisper (default)     |
 |  - WebVTT preview/.vtt |                       |      * mms (with adapters)   |
 +------------------------+                       +------------------------------+
          |
          v
    subtitle.vtt
```

## What is in this repository

| Folder | Contents | Documentation |
|---|---|---|
| [`backend/`](backend/) | FastAPI transcription service (`POST /transcribe`, `GET /health`), FFmpeg audio conversion, Whisper & MMS engines, pytest suite | [`backend/README.md`](backend/README.md) |
| [`frontend/`](frontend/) | React + Vite caption editor, Web Audio waveform, Charis SIL character/tone palette, `<video>` WebVTT preview & export, 14 Basaa sample clips, baseline results data, Vitest suite | [`frontend/README.md`](frontend/README.md) |

## Prerequisites

Make sure the following are installed before running the project:

| Requirement | Notes |
|---|---|
| **Python 3.10+** | Tested with Python 3.13. |
| **Node.js 18+** and **npm** | Tested with Node 24. |
| **FFmpeg** | Must be on your system `PATH` (`ffmpeg -version` must succeed). |
| **~1 GB free disk space** | First backend startup downloads OpenAI Whisper `base` (~140 MB into `~/.cache/whisper`). |

### Installing FFmpeg

- **Windows (PowerShell):**
  ```powershell
  winget install Gyan.FFmpeg
  ```
  Open a **new** terminal afterward so your `PATH` updates, then verify with `ffmpeg -version`.
- **macOS:** `brew install ffmpeg`
- **Ubuntu / Debian:** `sudo apt update && sudo apt install ffmpeg`

## How to run the project locally

Open **two terminals** starting from the root of this repository.

### 1. Start the backend (`http://localhost:8000`)

**Windows (PowerShell):**
```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --port 8000
```
> If PowerShell blocks script activation, either run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once or run uvicorn directly without activating:
> ```powershell
> .\.venv\Scripts\python.exe -m uvicorn app.main:app --port 8000
> ```

**Windows (Command Prompt):**
```cmd
cd backend
python -m venv .venv
.venv\Scripts\activate.bat
pip install -r requirements.txt
uvicorn app.main:app --port 8000
```

**macOS / Linux:**
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --port 8000
```

Once started, check <http://localhost:8000/health> (you should see `"status":"ok"` and `"ffmpeg":true`) or open the interactive API docs at <http://localhost:8000/docs>.

### 2. Start the frontend (`http://127.0.0.1:5173`)

In a second terminal:
```bash
cd frontend
npm install
npm run dev
```

Open **<http://127.0.0.1:5173>** in Chrome, Edge, or Firefox (Safari may have issues decoding `.webm` audio).

## Using the application

1. **Check the backend status** at the bottom of the left sidebar: `Service connected · whisper-base` confirms the frontend can reach the backend.
2. **Load audio:** click one of the 14 Basaa sample clips in the sidebar, click **Upload audio** (supports `.wav`, `.mp3`, `.webm`, `.m4a`, `.ogg`, or video files), or click **Record**.
3. **Select a language** (`Basaa`, `Ewondo`, or `Ghomála`) in the bottom bar and press **Transcribe**.
4. **Edit the captions:** adjust start/end times or text. Click inside a caption input and use the special-character buttons (`ɔ`, `ɛ`, `ə`, `ŋ`, `ɨ`, `ʉ`, `ɲ`, `ʔ`) and combining tone marks (grave, acute, circumflex, caron, macron). The **Charis SIL loaded** pill confirms glyphs render properly. Edits are saved automatically in `localStorage`.
5. **Preview and export:** play the clip in the **Preview and export** video player to confirm the WebVTT track renders as live captions and the badge shows `Valid WebVTT`, then click **Download .vtt**.

## Running tests and builds

**Backend tests** (14 pytest tests using a mock ASR engine, no model download needed; FFmpeg is used for audio cases):
```bash
cd backend
pytest
```
*(Or on Windows without activating `.venv`: `.\.venv\Scripts\python.exe -m pytest`)*

**Frontend tests and production build** (17 Vitest tests for WebVTT formatting, validation, and CER math):
```bash
cd frontend
npm test
npm run build
```

## Configuration

All environment variables are optional:

- **Backend (`backend/`):**
  - `ASR_ENGINE` — `whisper` (default) or `mms` (requires trained per-language adapters placed in `backend/models/<lang>/adapter.<lang>.safetensors` and `vocab.json`).
  - `WHISPER_MODEL` — `base` (default), `tiny`, `small`, `medium`, etc. Use `tiny` for faster CPU inference.
  - `WHISPER_FALLBACK_LANGUAGE` — language hint passed to Whisper for `bas`, `ewo`, and `bbj` (default `fr`).
  - `CORS_ORIGINS` — comma-separated allowed origins (defaults to `http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173,http://127.0.0.1:3000`).
  - `MAX_UPLOAD_MB` (default `50`), `MAX_DURATION_S` (default `300`).
- **Frontend (`frontend/`):**
  - `VITE_API_URL` — backend base URL (defaults to `http://localhost:8000`). Set this in `frontend/.env` if you run the backend on a different port (e.g. `--port 8001`).

For full backend API details and troubleshooting, see [`backend/README.md`](backend/README.md) and [`frontend/README.md`](frontend/README.md).

## Current status

| Component | Status |
|---|---|
| Transcription service (Task 2) | Working. FastAPI `POST /transcribe` + `GET /health` tested end to end on real Basaa `.webm` clips; **14/14 pytest tests pass**. |
| Caption editor (Task 3) | Working. Waveform display, segment editing, Charis SIL font & tone palette, and evaluation results view; **17/17 Vitest tests pass** and Vite production build succeeds. |
| Integration & WebVTT export (Task 6) | Complete. Frontend connects to `/transcribe`, populates editable timed segments, validates & previews live WebVTT tracks in a browser `<video>` player, and exports `.vtt` files. |
| Baseline evaluation | Measured on 363 Basaa clips with Whisper `base` (summary copy in `frontend/public/results/`). |
| MMS adapter inference | Engine code (`backend/app/mms_engine.py`) implemented and decoding unit-tested; trained adapter weights are not included in this repository. |

## Data, consent, and limits

- Only code, 14 short Basaa demo clips (`frontend/public/samples/`), and measured Whisper baseline summaries (`frontend/public/results/`) are included here. Full speaker datasets and manuscript files are intentionally excluded.
- Whisper is used as a zero-shot baseline and performs poorly on Cameroonian languages by design; real transcription quality requires fine-tuned per-language adapters.
- The backend has no authentication or concurrency queue (processes one transcription at a time) and is intended for local demonstration.

## Licence

No licence has been chosen yet, so by default all rights are reserved. Add a `LICENSE` file before inviting outside reuse.
