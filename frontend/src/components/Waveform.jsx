import { useCallback, useEffect, useRef } from "react";

// Draws the decoded audio (min/max peaks from the Web Audio API) on a canvas,
// with the caption regions, the played part and the playhead. Click or arrow keys to seek.
export default function Waveform({ peaks, duration, time, segments, activeIndex, onSeek, themeKey }) {
  const wrap = useRef(null);
  const canvas = useRef(null);

  const draw = useCallback(() => {
    const el = canvas.current;
    const box = wrap.current;
    if (!el || !box || !peaks || !duration) return;
    const dpr = window.devicePixelRatio || 1;
    const w = box.clientWidth;
    const h = box.clientHeight;
    el.width = Math.max(1, Math.floor(w * dpr));
    el.height = Math.max(1, Math.floor(h * dpr));
    const ctx = el.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const css = getComputedStyle(document.documentElement);
    const color = (name) => css.getPropertyValue(name).trim();
    const buckets = peaks.length / 2;
    const mid = h / 2;
    const playedX = (time / duration) * w;

    segments.forEach((s, i) => {
      if (!(s.end > s.start)) return;
      ctx.fillStyle = i === activeIndex ? color("--region-active") : color("--region");
      ctx.fillRect((s.start / duration) * w, 0, ((s.end - s.start) / duration) * w, h);
    });

    for (let x = 0; x < w; x++) {
      const b = Math.min(buckets - 1, Math.floor((x / w) * buckets));
      const lo = peaks[b * 2];
      const hi = peaks[b * 2 + 1];
      const top = mid - hi * mid * 0.92;
      const bottom = mid - lo * mid * 0.92;
      ctx.fillStyle = x < playedX ? color("--wave-played") : color("--wave");
      ctx.fillRect(x, top, 1, Math.max(1, bottom - top));
    }

    ctx.fillStyle = color("--text");
    ctx.fillRect(Math.min(w - 2, playedX), 0, 2, h);
  }, [peaks, duration, time, segments, activeIndex]);

  useEffect(() => {
    draw();
  }, [draw, themeKey]);

  useEffect(() => {
    const ro = new ResizeObserver(draw);
    if (wrap.current) ro.observe(wrap.current);
    return () => ro.disconnect();
  }, [draw]);

  const seekFromPointer = (e) => {
    const rect = wrap.current.getBoundingClientRect();
    onSeek(Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)) * duration);
  };

  const onKey = (e) => {
    if (e.key === "ArrowLeft") { e.preventDefault(); onSeek(Math.max(0, time - 0.1)); }
    if (e.key === "ArrowRight") { e.preventDefault(); onSeek(Math.min(duration, time + 0.1)); }
  };

  return (
    <div
      ref={wrap}
      className="wave-wrap"
      role="slider"
      tabIndex={0}
      aria-label="Audio position"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration * 100) / 100}
      aria-valuenow={Math.round(time * 100) / 100}
      onClick={seekFromPointer}
      onKeyDown={onKey}
    >
      <canvas ref={canvas} />
    </div>
  );
}
