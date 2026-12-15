// Decode an audio file with the Web Audio API and reduce it to min/max peaks for the canvas.

export async function decodePeaks(blob, buckets = 1200) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) throw new Error("This browser has no Web Audio API.");
  const ctx = new Ctx();
  try {
    const data = await blob.arrayBuffer();
    const buffer = await ctx.decodeAudioData(data);
    const ch = buffer.getChannelData(0);
    const size = Math.max(1, Math.floor(ch.length / buckets));
    const peaks = new Float32Array(buckets * 2);
    for (let b = 0; b < buckets; b++) {
      let lo = 0;
      let hi = 0;
      const start = b * size;
      const end = Math.min(ch.length, start + size);
      for (let i = start; i < end; i++) {
        const v = ch[i];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      peaks[b * 2] = lo;
      peaks[b * 2 + 1] = hi;
    }
    return { peaks, duration: buffer.duration };
  } finally {
    ctx.close();
  }
}

export function fileKey(file) {
  return `${file.name}:${file.size}`;
}

export function fmt(seconds) {
  const s = Math.max(0, seconds || 0);
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
}
