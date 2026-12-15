// Text helpers for comparing a caption with a reference transcription.

export function normalizeForCompare(s) {
  return String(s ?? "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\s'-]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .join(" ");
}

function editDistance(a, b) {
  const x = Array.from(a);
  const y = Array.from(b);
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[y.length];
}

// Character error rate of `hypothesis` against `reference` (0 = identical). Can exceed 1.
export function cer(reference, hypothesis) {
  const r = normalizeForCompare(reference);
  const h = normalizeForCompare(hypothesis);
  if (!r) return null;
  return editDistance(r, h) / Array.from(r).length;
}

export function percent(x) {
  return x == null ? "n/a" : `${Math.round(x * 100)}%`;
}

// Characters the keyboard usually lacks. Tone marks are combining characters.
export const LETTERS = ["ɔ", "ɛ", "ə", "ŋ", "ɨ", "ʉ", "ɲ", "ʔ"];
export const TONES = [
  { mark: "̀", name: "grave (low)" },
  { mark: "́", name: "acute (high)" },
  { mark: "̂", name: "circumflex (falling)" },
  { mark: "̌", name: "caron (rising)" },
  { mark: "̄", name: "macron (mid)" },
];
