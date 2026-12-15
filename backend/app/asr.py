"""Speech recognition engines.

The API only depends on the small `ASREngine` interface, so another model
(e.g. Meta MMS) can be added later without touching the endpoint.
"""

import os
import threading
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from .audio import load_wav_float32
from .errors import ApiError


@dataclass
class RawSegment:
    start: float
    end: float
    text: str


@dataclass
class ASRResult:
    text: str
    segments: list[RawSegment]
    model: str
    decode_language: str | None


class ASREngine(Protocol):
    name: str

    def transcribe(self, wav_path: Path, language: str | None) -> ASRResult: ...


def normalize_text(s: str) -> str:
    """NFC-normalise and tidy whitespace so characters like ɔ, ə, ŋ and tone marks stay consistent."""
    return " ".join(unicodedata.normalize("NFC", s).split())


class WhisperEngine:
    """OpenAI Whisper running on CPU (or CUDA if available)."""

    def __init__(self, size: str | None = None, fallback_language: str | None = None):
        import whisper  # imported lazily so the API can start/test without it

        self._whisper = whisper
        self.size = size or os.getenv("WHISPER_MODEL", "base")
        self.name = f"whisper-{self.size}"
        # Whisper has no language token for Ewondo, Basaa or Ghomala. For those
        # codes we decode with this fallback language and say so in the response.
        self.fallback_language = (
            fallback_language if fallback_language is not None else os.getenv("WHISPER_FALLBACK_LANGUAGE", "fr")
        ) or None
        self._model = whisper.load_model(self.size)
        self._lock = threading.Lock()  # one inference at a time

    def _decode_language(self, language: str | None) -> str | None:
        if language and language.lower() in self._whisper.tokenizer.LANGUAGES:
            return language.lower()
        return self.fallback_language

    def transcribe(self, wav_path: Path, language: str | None) -> ASRResult:
        audio = load_wav_float32(wav_path)
        decode_lang = self._decode_language(language)
        try:
            with self._lock:
                out = self._model.transcribe(
                    audio,
                    language=decode_lang,
                    task="transcribe",
                    temperature=0.0,
                    condition_on_previous_text=False,
                    fp16=self._model.device.type == "cuda",
                    verbose=None,
                )
        except Exception as exc:  # model failure: report it, never invent text
            raise ApiError(500, "model_error", f"The speech model failed: {type(exc).__name__}") from exc

        segments = []
        for seg in out.get("segments", []):
            text = normalize_text(seg.get("text", ""))
            if text:
                segments.append(RawSegment(float(seg["start"]), float(seg["end"]), text))
        text = normalize_text(out.get("text", ""))
        return ASRResult(text=text, segments=segments, model=self.name, decode_language=decode_lang)


def load_engine() -> ASREngine:
    """ASR_ENGINE=whisper (default) or ASR_ENGINE=mms (adapters trained in the Colab notebook)."""
    if os.getenv("ASR_ENGINE", "whisper").lower() == "mms":
        from .mms_engine import MMSEngine  # imported here to avoid a circular import

        return MMSEngine()
    return WhisperEngine()
