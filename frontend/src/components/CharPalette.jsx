import { useEffect, useState } from "react";
import { LETTERS, TONES } from "../lib/text.js";

// Buttons that insert letters and tone marks at the cursor of the caption being edited.
export default function CharPalette({ onInsert }) {
  const [fontState, setFontState] = useState("checking");

  useEffect(() => {
    let alive = true;
    document.fonts
      .load('20px "Charis SIL"', "ɔɛəŋɔ̀ɔ́ɔ̂ɔ̌")
      .then(() => alive && setFontState(document.fonts.check('20px "Charis SIL"', "ɔɛəŋ") ? "ok" : "missing"))
      .catch(() => alive && setFontState("missing"));
    return () => { alive = false; };
  }, []);

  // keep focus (and the cursor position) in the caption field when a button is pressed
  const keep = (e) => e.preventDefault();

  return (
    <div>
      <div className="palette" role="group" aria-label="Special characters">
        {LETTERS.map((c) => (
          <button key={c} className="key" onMouseDown={keep} onClick={() => onInsert(c)} aria-label={`Insert ${c}`}>
            {c}
          </button>
        ))}
        <span className="sep" aria-hidden="true" />
        {TONES.map((t) => (
          <button key={t.mark} className="key" onMouseDown={keep} onClick={() => onInsert(t.mark)} aria-label={`Insert tone mark: ${t.name}`} title={t.name}>
            {"◌" + t.mark}
          </button>
        ))}
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <span className="fontcheck" lang="bas">ɔ ɛ ə ŋ ɔ̀ ɔ́ ɔ̂ ɔ̌ ɛ̀ ɛ́ ŋ̀ ə́</span>
        <span className={`pill ${fontState === "ok" ? "ok" : fontState === "missing" ? "bad" : "info"}`}>
          {fontState === "ok" ? "Charis SIL loaded" : fontState === "missing" ? "Charis SIL not loaded" : "Checking font"}
        </span>
      </div>
    </div>
  );
}
