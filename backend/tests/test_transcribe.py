import io
import math
import struct
import wave

import pytest
from fastapi.testclient import TestClient

from app import audio
from app.asr import ASRResult, RawSegment
from app.main import app


class FakeEngine:
    name = "fake-model"

    def __init__(self, text="ɔ̀kɔ́ŋ", segments=True):
        self.text, self.segments = text, segments

    def transcribe(self, wav_path, language):
        segs = [RawSegment(0.0, 0.5, self.text)] if self.segments else []
        return ASRResult(self.text, segs, self.name, "fr")


def make_wav(seconds=1.0, rate=44100) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(rate)
        n = int(seconds * rate)
        w.writeframes(b"".join(struct.pack("<hh", v, v) for v in (int(8000 * math.sin(2 * math.pi * 440 * i / rate)) for i in range(n))))
    return buf.getvalue()


needs_ffmpeg = pytest.mark.skipif(audio.ffmpeg_path() is None, reason="FFmpeg not installed")


@pytest.fixture
def client():
    app.state.engine = FakeEngine()
    app.state.engine_error = None
    return TestClient(app)


@needs_ffmpeg
def test_valid_clip_returns_text_and_segments(client):
    r = client.post("/transcribe", files={"file": ("a.wav", make_wav(), "audio/wav")}, data={"language": "ewo"})
    assert r.status_code == 200
    body = r.json()
    assert body["text"] == "ɔ̀kɔ́ŋ"
    assert body["segments"][0] == {"start": 0.0, "end": 0.5, "text": "ɔ̀kɔ́ŋ"}
    assert body["model"] == "fake-model" and body["language"] == "ewo"
    assert 0.9 < body["duration"] < 1.1


@needs_ffmpeg
def test_no_segments_falls_back_to_one_spanning_segment():
    app.state.engine = FakeEngine(segments=False)
    r = TestClient(app).post("/transcribe", files={"file": ("a.wav", make_wav(), "audio/wav")})
    seg = r.json()["segments"]
    assert len(seg) == 1 and seg[0]["start"] == 0.0 and seg[0]["end"] > 0.9


@needs_ffmpeg
def test_segment_times_are_clamped_to_clip_length():
    class LongEnd(FakeEngine):
        def transcribe(self, wav_path, language):
            return ASRResult("a", [RawSegment(0.0, 30.0, "a")], self.name, None)

    app.state.engine = LongEnd()
    body = TestClient(app).post("/transcribe", files={"file": ("a.wav", make_wav(1.0), "audio/wav")}).json()
    assert body["segments"][0]["end"] <= body["duration"] + 0.01


@needs_ffmpeg
def test_segments_beyond_duration_fall_back_without_inverted_times():
    class PastEnd(FakeEngine):
        def transcribe(self, wav_path, language):
            return ASRResult("a", [RawSegment(2.0, 4.0, "a")], self.name, None)

    app.state.engine = PastEnd()
    body = TestClient(app).post("/transcribe", files={"file": ("a.wav", make_wav(1.0), "audio/wav")}).json()
    seg = body["segments"][0]
    assert seg["start"] == 0.0 and seg["end"] > 0.9 and seg["end"] <= body["duration"] + 0.01


def test_empty_file_is_400(client):
    r = client.post("/transcribe", files={"file": ("a.wav", b"", "audio/wav")})
    assert r.status_code == 400 and r.json()["error"]["code"] == "empty_file"


@needs_ffmpeg
def test_non_audio_is_400(client):
    r = client.post("/transcribe", files={"file": ("a.wav", b"this is not audio at all", "audio/wav")})
    assert r.status_code == 400 and r.json()["error"]["code"] == "invalid_audio"


def test_missing_file_is_400(client):
    r = client.post("/transcribe")
    assert r.status_code == 400 and r.json()["error"]["code"] == "bad_request"


def test_oversized_file_is_413(client, monkeypatch):
    monkeypatch.setattr("app.main.MAX_UPLOAD_BYTES", 100)
    r = client.post("/transcribe", files={"file": ("a.wav", b"x" * 500, "audio/wav")})
    assert r.status_code == 413 and r.json()["error"]["code"] == "file_too_large"


@needs_ffmpeg
def test_empty_transcript_is_an_error_not_a_made_up_text():
    app.state.engine = FakeEngine(text="")
    r = TestClient(app).post("/transcribe", files={"file": ("a.wav", make_wav(), "audio/wav")})
    assert r.status_code == 422 and r.json()["error"]["code"] == "empty_transcript"


def test_model_unavailable_is_503():
    app.state.engine = None
    r = TestClient(app).post("/transcribe", files={"file": ("a.wav", b"abc", "audio/wav")})
    assert r.status_code == 503 and r.json()["error"]["code"] == "model_unavailable"


def test_health_reports_ok_and_degraded_states(client):
    r_ok = client.get("/health")
    assert r_ok.status_code == 200
    assert r_ok.json()["status"] == "ok" and r_ok.json()["model"] == "fake-model"

    app.state.engine = None
    app.state.engine_error = "LoadError: boom"
    r_deg = client.get("/health")
    assert r_deg.status_code == 200
    assert r_deg.json()["status"] == "degraded" and r_deg.json()["model_error"] == "LoadError: boom"
