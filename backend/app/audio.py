"""Audio handling: convert any incoming audio/video file to 16 kHz mono WAV with FFmpeg."""

import shutil
import subprocess
import wave
from pathlib import Path

import numpy as np

from .errors import ApiError

FFMPEG_TIMEOUT_S = 60


def ffmpeg_path() -> str | None:
    return shutil.which("ffmpeg")


def convert_to_wav(src: Path, dst: Path) -> None:
    """Convert `src` to 16 kHz, mono, 16-bit PCM WAV at `dst`.

    Raises ApiError(400) if the file is not decodable audio, ApiError(503) if
    FFmpeg itself is not installed.
    """
    exe = ffmpeg_path()
    if exe is None:
        raise ApiError(503, "ffmpeg_missing", "FFmpeg is not installed or not on PATH on the server.")

    cmd = [
        exe, "-nostdin", "-y", "-loglevel", "error",
        "-i", str(src),
        "-vn",                 # ignore any video stream
        "-ac", "1",            # mono
        "-ar", "16000",        # 16 kHz
        "-c:a", "pcm_s16le",   # 16-bit PCM
        "-f", "wav",
        str(dst),
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, timeout=FFMPEG_TIMEOUT_S)
    except subprocess.TimeoutExpired:
        raise ApiError(400, "conversion_timeout", "Converting the audio took too long; the file may be corrupt or too large.")

    if proc.returncode != 0 or not dst.exists() or dst.stat().st_size <= 44:
        raise ApiError(400, "invalid_audio", "The uploaded file could not be read as audio.")


def wav_duration(path: Path) -> float:
    with wave.open(str(path), "rb") as w:
        return w.getnframes() / float(w.getframerate())


def load_wav_float32(path: Path) -> np.ndarray:
    """Read a 16 kHz mono 16-bit WAV (as produced by convert_to_wav) as float32 in [-1, 1]."""
    with wave.open(str(path), "rb") as w:
        frames = w.readframes(w.getnframes())
    return np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
