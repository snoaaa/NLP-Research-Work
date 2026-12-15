from pydantic import BaseModel


class Segment(BaseModel):
    start: float
    end: float
    text: str


class TranscriptionResponse(BaseModel):
    text: str
    segments: list[Segment]
    model: str
    language: str | None = None  # language the caller asked for
    decode_language: str | None = None  # language code actually given to the model
    duration: float  # seconds of audio, after conversion


class ErrorBody(BaseModel):
    code: str
    message: str


class ErrorResponse(BaseModel):
    error: ErrorBody
