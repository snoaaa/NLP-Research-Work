// Client for the transcription service (backend/). Same JSON contract for every model.

export const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(code, message, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export async function getHealth() {
  const r = await fetch(`${API_URL}/health`, { signal: AbortSignal.timeout(4000) });
  if (!r.ok) throw new Error(`health ${r.status}`);
  return r.json();
}

// Returns { text, segments:[{start,end,text}], model, language, decode_language, duration }.
// Failures throw ApiError with the service's own code and message; no text is ever invented here.
export async function transcribe(file, language, signal) {
  const form = new FormData();
  form.append("file", file, file.name || "clip.webm");
  if (language) form.append("language", language);

  let res;
  try {
    res = await fetch(`${API_URL}/transcribe`, { method: "POST", body: form, signal });
  } catch (e) {
    if (e.name === "AbortError") throw e;
    throw new ApiError("unreachable", `Cannot reach the transcription service at ${API_URL}. Is the backend running?`, 0);
  }
  let body = null;
  try {
    body = await res.json();
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const err = body && body.error;
    throw new ApiError(err?.code || `http_${res.status}`, err?.message || `The service answered with status ${res.status}.`, res.status);
  }
  if (!body || typeof body.text !== "string" || !Array.isArray(body.segments)) {
    throw new ApiError("invalid_response", "The transcription service returned an unexpected response.", res.status);
  }
  return body;
}
