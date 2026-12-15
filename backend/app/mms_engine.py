"""Meta MMS engine with per-language adapters trained in the Colab notebook.

Layout expected on disk (default folder: backend/models, override with MMS_ADAPTERS_DIR):

    models/
      bas/adapter.bas.safetensors   <- written by the training notebook
      bas/vocab.json
      ewo/adapter.ewo.safetensors
      ewo/vocab.json
      ...

The big base model (facebook/mms-1b-all, several GB) is loaded once; switching
language only swaps the small adapter weights and the output layer.
Output is character-level CTC, so it cannot invent whole phrases the way Whisper does.
"""

import json
import os
import threading
from pathlib import Path

import numpy as np

from .asr import ASRResult, RawSegment, normalize_text
from .audio import load_wav_float32
from .errors import ApiError


def ctc_greedy(ids: list[int], id2tok: dict[int, str], pad_id: int, unk_id: int | None = None) -> str:
    """Collapse repeats, drop the blank/pad token, turn '|' into a space."""
    out, prev = [], None
    for i in ids:
        if i != prev and i != pad_id and i != unk_id:
            tok = id2tok.get(i, "")
            out.append(" " if tok == "|" else tok)
        prev = i
    return "".join(out)


def _read_vocab(path: Path) -> dict[str, int]:
    v = json.loads(path.read_text(encoding="utf-8"))
    if len(v) == 1 and isinstance(next(iter(v.values())), dict):  # nested {"bas": {...}}
        v = next(iter(v.values()))
    return v


class MMSEngine:
    def __init__(self):
        import torch
        from transformers import Wav2Vec2ForCTC

        self._torch = torch
        self.base_id = os.getenv("MMS_BASE_MODEL", "facebook/mms-1b-all")
        self.root = Path(os.getenv("MMS_ADAPTERS_DIR", Path(__file__).resolve().parent.parent / "models"))
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        self.name = "mms-1b-all+adapter"
        self._lock = threading.Lock()
        self._active: str | None = None

        self.languages: dict[str, tuple[Path, dict[str, int]]] = {}
        for d in sorted(p for p in self.root.glob("*") if p.is_dir()):
            lang = d.name
            adapter, vocab = d / f"adapter.{lang}.safetensors", d / "vocab.json"
            if adapter.is_file() and vocab.is_file():
                self.languages[lang] = (adapter, _read_vocab(vocab))
        if not self.languages:
            raise RuntimeError(f"No trained adapters found in {self.root} (expected <lang>/adapter.<lang>.safetensors)")

        self.model = Wav2Vec2ForCTC.from_pretrained(self.base_id).to(self.device).eval()

    def _activate(self, lang: str):
        from safetensors.torch import load_file

        if self._active == lang:
            return
        adapter_path, vocab = self.languages[lang]
        head = self.model.lm_head
        if head.out_features != len(vocab):  # each language has its own output size
            self.model.lm_head = self._torch.nn.Linear(head.in_features, len(vocab)).to(self.device)
        state = load_file(str(adapter_path))
        _, unexpected = self.model.load_state_dict(state, strict=False)
        if unexpected:
            raise RuntimeError(f"Adapter does not match the base model: {unexpected[:3]}")
        self._active = lang

    def transcribe(self, wav_path: Path, language: str | None) -> ASRResult:
        lang = (language or "").lower() or None
        if lang is None and len(self.languages) == 1:
            lang = next(iter(self.languages))
        if lang is None:
            raise ApiError(400, "language_required", f"Send a language. Available: {sorted(self.languages)}")
        if lang not in self.languages:
            raise ApiError(400, "language_not_supported", f"No adapter for '{lang}'. Available: {sorted(self.languages)}")

        audio = load_wav_float32(wav_path)
        if len(audio) < 1600:
            raise ApiError(400, "audio_too_short", "The clip is shorter than 0.1 s.")
        x = (audio - audio.mean()) / np.sqrt(audio.var() + 1e-7)  # same normalisation as in training

        try:
            with self._lock, self._torch.inference_mode():
                self._activate(lang)
                logits = self.model(self._torch.from_numpy(x).float()[None].to(self.device)).logits
                ids = logits.argmax(-1)[0].tolist()
        except ApiError:
            raise
        except Exception as exc:  # report the failure; never invent text
            raise ApiError(500, "model_error", f"The speech model failed: {type(exc).__name__}") from exc

        vocab = self.languages[lang][1]
        id2tok = {i: t for t, i in vocab.items()}
        text = normalize_text(ctc_greedy(ids, id2tok, vocab["[PAD]"], vocab.get("[UNK]")))
        duration = round(len(audio) / 16000.0, 3)
        segments = [RawSegment(0.0, duration, text)] if text else []
        return ASRResult(text=text, segments=segments, model=f"{self.name}:{lang}", decode_language=lang)
