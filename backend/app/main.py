"""KCS Media Studio: transcription service (v1).

POST /transcribe  -> audio file in, JSON text + timed segments out.
"""

import logging
import os
import shutil
import tempfile
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, File, Form, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from . import asr, audio
from .errors import ApiError
from .schemas import ErrorResponse, Segment, TranscriptionResponse

log = logging.getLogger("transcription")

MAX_UPLOAD_BYTES = int(float(os.getenv("MAX_UPLOAD_MB", "50")) * 1024 * 1024)
MAX_DURATION_S = float(os.getenv("MAX_DURATION_S", "300"))
CHUNK = 1024 * 1024


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.engine = None
    app.state.engine_error = None
    try:
        app.state.engine = asr.load_engine()
        log.info("Loaded model %s", app.state.engine.name)
    except Exception as exc:  # the server still starts; /transcribe reports 503
        app.state.engine_error = f"{type(exc).__name__}: {exc}"
        log.exception("Could not load the speech model")
    yield


app = FastAPI(title="KCS Media Studio - Transcription Service", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv(
        "CORS_ORIGINS", "http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173,http://127.0.0.1:3000"
    ).split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)


def _error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": {"code": code, "message": message}})


@app.exception_handler(ApiError)
async def api_error_handler(_: Request, exc: ApiError):
    return _error(exc.status_code, exc.code, exc.message)


@app.exception_handler(RequestValidationError)
async def validation_handler(_: Request, exc: RequestValidationError):
    return _error(400, "bad_request", "Send the audio as multipart form data in a field named 'file'.")


@app.exception_handler(Exception)
async def unexpected_handler(_: Request, exc: Exception):
    log.exception("Unhandled error")
    return _error(500, "internal_error", "Unexpected server error.")


@app.get("/health")
def health(request: Request):
    engine = request.app.state.engine
    return {
        "status": "ok" if engine else "degraded",
        "model": engine.name if engine else None,
        "model_error": request.app.state.engine_error,
        "ffmpeg": audio.ffmpeg_path() is not None,
    }


async def _save_upload(file: UploadFile, dest: Path) -> None:
    size = 0
    with dest.open("wb") as out:
        while chunk := await file.read(CHUNK):
            size += len(chunk)
            if size > MAX_UPLOAD_BYTES:
                raise ApiError(413, "file_too_large", f"File exceeds the {MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit.")
            out.write(chunk)
    if size == 0:
        raise ApiError(400, "empty_file", "The uploaded file is empty.")


@app.post(
    "/transcribe",
    response_model=TranscriptionResponse,
    responses={400: {"model": ErrorResponse}, 413: {"model": ErrorResponse}, 500: {"model": ErrorResponse}, 503: {"model": ErrorResponse}},
)
async def transcribe(
    request: Request,
    file: UploadFile = File(...),
    language: str | None = Form(None, description="ISO 639-3 code: ewo, bas or bbj (or a Whisper language code)"),
):
    engine = request.app.state.engine
    if engine is None:
        raise ApiError(503, "model_unavailable", "The speech model is not loaded on the server.")

    workdir = Path(tempfile.mkdtemp(prefix="transcribe_"))
    try:
        src = workdir / "input"
        wav = workdir / "audio16k.wav"
        await _save_upload(file, src)
        await run_in_threadpool(audio.convert_to_wav, src, wav)

        duration = audio.wav_duration(wav)
        if duration <= 0:
            raise ApiError(400, "invalid_audio", "The audio contains no samples.")
        if duration > MAX_DURATION_S:
            raise ApiError(400, "audio_too_long", f"Audio is {duration:.0f}s; the limit is {MAX_DURATION_S:.0f}s.")

        lang = language.strip().lower() if language and language.strip() else None
        result = await run_in_threadpool(engine.transcribe, wav, lang)  # keep the event loop free
    finally:
        shutil.rmtree(workdir, ignore_errors=True)

    if not result.text:
        raise ApiError(422, "empty_transcript", "The model produced no text for this audio.")

    # Whisper pads audio internally, so clamp timings to the real clip length.
    dur = round(duration, 3)
    segments = []
    for s in result.segments:
        start = round(max(0.0, min(s.start, dur)), 3)
        end = round(max(0.0, min(s.end, dur)), 3)
        if end > start:
            segments.append(Segment(start=start, end=end, text=s.text))
    if not segments:  # no timing available: one segment spanning the clip
        segments = [Segment(start=0.0, end=max(dur, 0.001), text=result.text)]

    return TranscriptionResponse(
        text=result.text,
        segments=segments,
        model=result.model,
        language=lang,
        decode_language=result.decode_language,
        duration=round(duration, 3),
    )
