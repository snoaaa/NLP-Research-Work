// WebVTT building and checking. Pure functions, no browser APIs (unit-tested in tests/).

const pad = (n, w) => String(n).padStart(w, "0");

export function formatTime(seconds) {
  const ms = Math.max(0, Math.round((Number(seconds) || 0) * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${pad(h, 2)}:${pad(m, 2)}:${pad(s, 2)}.${pad(ms % 1000, 3)}`;
}

// Cue text may not contain "&", "<" or "-->" literally, nor blank lines.
export function cueText(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r\n?/g, "\n")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

// Problems a person should fix before exporting. `blocking` ones make the file invalid.
export function validateSegments(segments, duration) {
  const issues = [];
  segments.forEach((s, i) => {
    if (!Number.isFinite(s.start) || !Number.isFinite(s.end)) {
      issues.push({ index: i, blocking: true, message: "Enter valid start and end times." });
      return;
    }
    if (s.start < 0) issues.push({ index: i, blocking: true, message: "Start time cannot be negative." });
    if (!(s.end > s.start)) issues.push({ index: i, blocking: true, message: "End time must be after the start time." });
    if (duration && s.start >= duration) issues.push({ index: i, blocking: true, message: "Start time must be before the audio ends." });
    else if (duration && s.end > duration + 0.05) issues.push({ index: i, blocking: false, message: "Ends after the audio does." });
    if (!s.text.trim()) issues.push({ index: i, blocking: false, message: "Empty caption, it will be left out of the file." });
  });
  return issues;
}

export function buildVtt(segments, duration) {
  const cues = segments
    .filter((s) => s.text.trim() && Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start)
    .map((s) => ({
      start: Math.max(0, s.start),
      end: duration ? Math.min(s.end, duration) : s.end,
      text: cueText(s.text),
    }))
    .filter((c) => c.end > c.start && c.text)
    .sort((a, b) => a.start - b.start);
  const body = cues
    .map((c, i) => `${i + 1}\n${formatTime(c.start)} --> ${formatTime(c.end)}\n${c.text}\n`)
    .join("\n");
  return `WEBVTT\n\n${body}`;
}
