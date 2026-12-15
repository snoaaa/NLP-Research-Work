import { useEffect, useRef, useState } from "react";
import { fmt } from "../lib/audio.js";

const fmtNum = (v) => (Number.isFinite(v) ? String(Math.round(v * 1000) / 1000) : "");

function TimeInput({ value, label, onChange }) {
  const [draft, setDraft] = useState(() => fmtNum(value));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setDraft(fmtNum(value));
  }, [value]);

  return (
    <label>
      <span className="sr-only">{label}</span>
      <input
        className="field num"
        type="number"
        step="0.01"
        min="0"
        value={draft}
        onFocus={() => { focused.current = true; }}
        onBlur={() => {
          focused.current = false;
          setDraft(fmtNum(value));
        }}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          onChange(raw === "" ? NaN : parseFloat(raw));
        }}
      />
    </label>
  );
}

// One row per caption: start, end, text. All fields are editable.
export default function SegmentEditor({ segments, activeIndex, issues, language, onChange, onDelete, onPlay, onFieldFocus }) {
  if (!segments.length) return null;

  return (
    <div role="list" aria-label="Captions">
      {segments.map((s, i) => {
        const mine = issues.filter((x) => x.index === i);
        return (
          <div key={s.id} role="listitem" className={`seg${i === activeIndex ? " active" : ""}`}>
            <div className="n">{i + 1}</div>
            <TimeInput value={s.start} label={`Start of caption ${i + 1}, seconds`} onChange={(start) => onChange(i, { start })} />
            <TimeInput value={s.end} label={`End of caption ${i + 1}, seconds`} onChange={(end) => onChange(i, { end })} />
            <label className="text-cell">
              <span className="sr-only">Text of caption {i + 1}</span>
              <input
                className="field text"
                type="text"
                lang={language}
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                data-index={i}
                value={s.text}
                onFocus={(e) => onFieldFocus(e.target)}
                onChange={(e) => onChange(i, { text: e.target.value })}
              />
            </label>
            <div className="seg-actions">
              <button className="btn small" onClick={() => onPlay(i)} title={`Play ${fmt(s.start)} to ${fmt(s.end)}`}>
                Play
              </button>
              <button className="btn small danger" onClick={() => onDelete(i)}>
                Delete
              </button>
            </div>
            {mine.map((m, k) => (
              <div key={k} className="seg-issue" role="alert">{m.message}</div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
