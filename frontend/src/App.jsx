import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Waveform from "./components/Waveform.jsx";
import SegmentEditor from "./components/SegmentEditor.jsx";
import CharPalette from "./components/CharPalette.jsx";
import CaptionPreview from "./components/CaptionPreview.jsx";
import ResultsPanel from "./components/ResultsPanel.jsx";
import { API_URL, getHealth, transcribe } from "./lib/api.js";
import { decodePeaks, fileKey, fmt } from "./lib/audio.js";
import { buildVtt, validateSegments } from "./lib/vtt.js";
import { cer, percent } from "./lib/text.js";

const LANGUAGES = [
  { code: "bas", label: "Basaa" },
  { code: "ewo", label: "Ewondo" },
  { code: "bbj", label: "Ghomála" },
];
const base = import.meta.env.BASE_URL;
let nextId = 1;
const newId = () => `s${nextId++}`;

const store = {
  get(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
  },
};

export default function App() {
  const [view, setView] = useState("editor");
  const [theme, setTheme] = useState(() => store.get("kcs:theme") || "system");
  const [samples, setSamples] = useState([]);
  const [language, setLanguage] = useState("bas");
  const [clip, setClip] = useState(null); // { key, name, file, url, sample }
  const [audio, setAudio] = useState(null); // { peaks, duration }
  const [segments, setSegments] = useState([]);
  const segmentsRef = useRef([]);
  const [meta, setMeta] = useState(null); // { model, decodeLanguage }
  const [phase, setPhase] = useState("idle"); // idle | loading | transcribing
  const [error, setError] = useState(null);
  const [health, setHealth] = useState(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [recording, setRecording] = useState(false);

  const audioEl = useRef(null);
  const stopAt = useRef(null);
  const lastField = useRef(null);
  const abort = useRef(null);
  const recorder = useRef(null);
  const fileInput = useRef(null);

  /* ---------- theme ---------- */
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", theme);
    store.set("kcs:theme", theme);
  }, [theme]);
  const [themeTick, setThemeTick] = useState(0);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const bump = () => setThemeTick((n) => n + 1);
    mq.addEventListener("change", bump);
    return () => mq.removeEventListener("change", bump);
  }, []);
  const themeKey = `${theme}-${themeTick}`;

  /* ---------- service status and sample list ---------- */
  useEffect(() => {
    let alive = true;
    const check = () =>
      getHealth().then((h) => alive && setHealth({ ok: true, ...h })).catch(() => alive && setHealth({ ok: false }));
    check();
    const t = setInterval(check, 10000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  useEffect(() => {
    fetch(`${base}samples/manifest.json`).then((r) => r.json()).then(setSamples).catch(() => setSamples([]));
  }, []);

  /* ---------- playback ---------- */
  useEffect(() => {
    if (!playing) return undefined;
    let raf;
    const tick = () => {
      const a = audioEl.current;
      if (a) {
        setTime(a.currentTime);
        if (stopAt.current != null && a.currentTime >= stopAt.current) {
          a.pause();
          stopAt.current = null;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const seek = useCallback((t) => {
    const a = audioEl.current;
    if (!a) return;
    a.currentTime = t;
    setTime(t);
  }, []);
  const togglePlay = useCallback(() => {
    const a = audioEl.current;
    if (!a || !clip) return;
    stopAt.current = null;
    if (a.paused) a.play().catch(() => {}); else a.pause();
  }, [clip]);
  const playSegment = (i) => {
    const a = audioEl.current;
    const s = segments[i];
    if (!a || !s) return;
    a.currentTime = s.start;
    stopAt.current = s.end;
    a.play().catch(() => {});
  };

  useEffect(() => {
    const onKey = (e) => {
      const tag = (e.target.tagName || "").toLowerCase();
      if (e.code === "Space" && !["input", "textarea", "select", "button", "a", "summary", "video"].includes(tag) && e.target.getAttribute?.("role") !== "slider" && view === "editor") {
        e.preventDefault();
        togglePlay();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePlay, view]);

  /* ---------- captions: every change goes through commit() so it is kept ---------- */
  const storeKey = (c, lang) => `kcs:v1:${c.key}:${lang}`;
  const put = (next) => {
    segmentsRef.current = next; // always the latest list, even before React re-renders
    setSegments(next);
  };
  const commit = useCallback((next, nextMeta = undefined, c = clip, lang = language) => {
    put(next);
    const m = nextMeta === undefined ? meta : nextMeta;
    if (nextMeta !== undefined) setMeta(nextMeta);
    if (c) store.set(storeKey(c, lang), { segments: next, meta: m });
  }, [clip, language, meta]);

  const restore = (c, lang) => {
    const saved = store.get(storeKey(c, lang));
    put(saved?.segments || []);
    setMeta(saved?.meta || null);
  };

  const patchSegment = (i, patch) => commit(segmentsRef.current.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  const deleteSegment = (i) => commit(segmentsRef.current.filter((_, k) => k !== i));
  const addSegment = () => {
    const start = Math.min(time, Math.max(0, (audio?.duration || 1) - 0.1));
    const end = Math.min(audio?.duration || start + 1, start + 1);
    commit([...segmentsRef.current, { id: newId(), start: Math.round(start * 100) / 100, end: Math.round(end * 100) / 100, text: "" }]
      .sort((a, b) => a.start - b.start));
  };

  /* ---------- loading a clip ---------- */
  const loadFile = async (file, extra = {}) => {
    abort.current?.abort();
    abort.current = null;
    audioEl.current?.pause();
    stopAt.current = null;
    if (clip?.url) URL.revokeObjectURL(clip.url);
    setError(null);
    setPhase("loading");
    setTime(0);
    try {
      const decoded = await decodePeaks(file);
      const c = { key: extra.key || fileKey(file), name: extra.name || file.name, file, url: URL.createObjectURL(file), sample: extra.sample || null };
      setClip(c);
      setAudio(decoded);
      restore(c, language);
    } catch {
      setClip(null);
      setAudio(null);
      put([]);
      setError({ code: "decode_failed", message: "This browser could not read that audio file. Try a .wav, .mp3 or .webm recording." });
    } finally {
      setPhase("idle");
    }
  };

  const chooseSample = async (s) => {
    setView("editor");
    setPhase("loading");
    try {
      const r = await fetch(`${base}${s.file}`);
      if (!r.ok) throw new Error("missing");
      const blob = await r.blob();
      await loadFile(new File([blob], s.file.split("/").pop(), { type: blob.type || "audio/webm" }), { key: s.id, name: `${s.id}  ${s.french}`, sample: s });
    } catch {
      setPhase("idle");
      setError({ code: "sample_missing", message: "Could not load that sample clip." });
    }
  };

  const onUpload = (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) { setView("editor"); loadFile(f); }
  };

  const toggleRecord = async () => {
    if (recording) { recorder.current?.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        const type = rec.mimeType || "audio/webm";
        const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
        const file = new File([new Blob(chunks, { type })], `recording-${new Date().toISOString().slice(11, 19).replace(/:/g, "")}.${ext}`, { type });
        setView("editor");
        loadFile(file);
      };
      recorder.current = rec;
      rec.start();
      setRecording(true);
      setError(null);
    } catch {
      setError({ code: "microphone", message: "The microphone is not available. Allow access in the browser, or upload a file instead." });
    }
  };

  /* ---------- transcription ---------- */
  const runTranscribe = async () => {
    if (!clip) return;
    if (segments.some((s) => s.text.trim()) && !window.confirm("Replace the current captions with a new transcription?")) return;
    abort.current?.abort();
    abort.current = null;
    const ctl = new AbortController();
    abort.current = ctl;
    setPhase("transcribing");
    setError(null);
    try {
      const r = await transcribe(clip.file, language, ctl.signal);
      const segs = r.segments.map((s) => ({ id: newId(), start: s.start, end: s.end, text: s.text }));
      commit(segs, { model: r.model, decodeLanguage: r.decode_language });
    } catch (e) {
      if (e.name !== "AbortError") setError({ code: e.code || "error", message: e.message });
    } finally {
      if (abort.current === ctl) setPhase("idle");
    }
  };

  const changeLanguage = (lang) => {
    setLanguage(lang);
    if (clip) restore(clip, lang);
  };

  /* ---------- special characters ---------- */
  const insertText = (str) => {
    // Use the caption being edited; if none was clicked yet, fall back to the active (or first) caption.
    let el = lastField.current;
    const focused = el && document.contains(el);
    if (!focused) el = document.querySelector(`input.field.text[data-index="${Math.max(0, activeIndex)}"]`);
    if (!el) return;
    const i = Number(el.dataset.index);
    const s = segmentsRef.current[i];
    if (!s) return;
    const a = focused ? el.selectionStart ?? s.text.length : s.text.length;
    const b = focused ? el.selectionEnd ?? a : a;
    patchSegment(i, { text: s.text.slice(0, a) + str + s.text.slice(b) });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(a + str.length, a + str.length);
    });
  };

  /* ---------- derived ---------- */
  const duration = audio?.duration || 0;
  const activeIndex = segments.findIndex((s) => time >= s.start && time < s.end);
  const issues = useMemo(() => validateSegments(segments, duration), [segments, duration]);
  const vtt = useMemo(() => buildVtt(segments, duration), [segments, duration]);
  const hasCues = segments.some((s) => s.text.trim() && Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start && (!duration || s.start < duration));
  const vttName = `${(clip?.sample?.id || clip?.name || "captions").replace(/\.[^.]+$/, "").replace(/\s+/g, "_")}.vtt`;
  const currentText = segments.map((s) => s.text).join(" ");
  const busy = phase !== "idle";
  const langLabel = LANGUAGES.find((l) => l.code === language)?.label;

  return (
    <div className="app">
      <aside className="side">
        <div className="brand">KCS Media Studio<small>Captions for Cameroonian languages</small></div>
        <nav className="side-nav" aria-label="Main">
          <button className="nav-item" aria-current={view === "editor" ? "page" : undefined} onClick={() => setView("editor")}>Caption editor</button>
          <button className="nav-item" aria-current={view === "results" ? "page" : undefined} onClick={() => setView("results")}>Evaluation results</button>
        </nav>
        <div className="side-h">Sample clips (Basaa)</div>
        <div className="clips">
          {samples.map((s) => (
            <button key={s.id} className="clip" aria-current={clip?.key === s.id} onClick={() => chooseSample(s)}>
              <span className="l1"><span className="fr">{s.french}</span><span className="tag">{s.split}</span></span>
              <span className="l2">{s.category} · {s.id.replace("-v01-s01", "")}</span>
            </button>
          ))}
        </div>
        <div className="side-foot">
          <div className="status" role="status">
            <span className={`dot ${health?.ok ? "ok" : health ? "bad" : ""}`} />
            {health == null ? "Checking service…" : health.ok ? `Service connected · ${health.model ?? "no model"}` : "Service not reachable"}
          </div>
          {health?.ok && !health.ffmpeg && <div>FFmpeg is missing on the server.</div>}
          <div className="muted" style={{ wordBreak: "break-all" }}>{API_URL}</div>
          <div>
            <button className="btn small outlined" onClick={() => setTheme(theme === "system" ? "light" : theme === "light" ? "dark" : "system")}>
              Theme: {theme}
            </button>
          </div>
        </div>
      </aside>

      <main className="main">
        <div className="scroll">
          {view === "results" ? (
            <ResultsPanel />
          ) : (
            <div className="col">
              <h1 className="hello">Caption editor</h1>
              <p className="sub">Choose a clip, transcribe it, correct the text, then export a WebVTT subtitle file.</p>

              {error && (
                <div className="notice err" role="alert">
                  <b>{error.code}</b>: {error.message}
                </div>
              )}
              {health && !health.ok && !error && (
                <div className="notice warn" role="status">
                  The transcription service is not reachable at {API_URL}. You can still open clips and edit captions; transcribing needs the backend.
                </div>
              )}
              {phase === "transcribing" && (
                <div role="status" aria-live="polite">
                  <div className="muted" style={{ marginBottom: 6 }}>Transcribing {clip?.name}…</div>
                  <div className="bar" />
                </div>
              )}

              {!clip && phase !== "loading" && (
                <section className="card">
                  <div className="card-h"><h2>Start here</h2></div>
                  <ol style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 6 }}>
                    <li>Pick a sample clip on the left, upload an audio file, or record your voice.</li>
                    <li>Choose the language and press <b>Transcribe</b>.</li>
                    <li>Edit the text with the special-character keys, then download the .vtt file.</li>
                  </ol>
                  <p className="muted" style={{ marginBottom: 0 }}>
                    The transcript comes from the service's speech model exactly as returned. If the model fails or hears nothing, you get an error, never invented text.
                  </p>
                </section>
              )}

              {clip && audio && (
                <>
                  <section className="card" aria-label="Audio">
                    <div className="card-h">
                      <h2>Audio</h2>
                      <span className="muted">{clip.name}</span>
                    </div>
                    <Waveform peaks={audio.peaks} duration={duration} time={time} segments={segments} activeIndex={activeIndex} onSeek={seek} themeKey={themeKey} />
                    <div className="row" style={{ marginTop: 12 }}>
                      <button className="btn play" onClick={togglePlay} aria-label={playing ? "Pause" : "Play"}>
                        {playing ? <span className="bars"><i /><i /></span> : <span className="tri" />}
                      </button>
                      <span className="time">{fmt(time)} / {fmt(duration)}</span>
                    </div>
                    <audio ref={audioEl} src={clip.url} preload="auto"
                      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); setTime(0); }} />
                  </section>

                  {clip.sample && (
                    <section className="card" aria-label="Reference">
                      <div className="card-h"><h2>Reference for this sample</h2><span className="pill info">{clip.sample.split} speaker</span></div>
                      <dl className="compare">
                        <dt>French</dt><dd lang="fr">{clip.sample.french}</dd>
                        <dt>Reference ({langLabel})</dt><dd lang={language}>{clip.sample.reference}</dd>
                        <dt>Current caption</dt><dd lang={language}>{currentText || "—"}</dd>
                        <dt>Character error</dt><dd style={{ fontFamily: "var(--font)", fontSize: 14 }}>{currentText ? percent(cer(clip.sample.reference, currentText)) : "n/a"}</dd>
                      </dl>
                    </section>
                  )}

                  <section className="card" aria-label="Captions">
                    <div className="card-h">
                      <h2>Captions {meta && <span className="muted" style={{ fontWeight: 400 }}> · {meta.model}{meta.decodeLanguage && meta.decodeLanguage !== language ? `, decoded as “${meta.decodeLanguage}”` : ""}</span>}</h2>
                      <button className="btn small tonal" onClick={addSegment}>Add caption</button>
                    </div>
                    {segments.length === 0 && <div className="muted" style={{ padding: "8px 0" }}>No captions yet. Press Transcribe, or add one by hand.</div>}
                    <SegmentEditor segments={segments} activeIndex={activeIndex} issues={issues} language={language}
                      onChange={patchSegment} onDelete={deleteSegment} onPlay={playSegment} onFieldFocus={(el) => (lastField.current = el)} />
                    <div style={{ marginTop: 16 }}>
                      <div className="muted" style={{ marginBottom: 8 }}>Letters and tone marks. Click in a caption first; a tone mark goes after the letter before the cursor.</div>
                      <CharPalette onInsert={insertText} />
                    </div>
                  </section>

                  <section className="card" aria-label="Preview and export">
                    <div className="card-h"><h2>Preview and export</h2></div>
                    <CaptionPreview mediaUrl={clip.url} vtt={vtt} hasCues={hasCues} issues={issues} language={language} fileName={vttName} />
                  </section>
                </>
              )}
            </div>
          )}
        </div>

        {view === "editor" && (
          <div className="composer-wrap">
            <div className="composer">
              <div className="name">{clip ? clip.name : phase === "loading" ? "Loading…" : "No clip selected"}</div>
              <label>
                <span className="sr-only">Language</span>
                <select className="select" value={language} onChange={(e) => changeLanguage(e.target.value)} disabled={busy}>
                  {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
                </select>
              </label>
              <input ref={fileInput} type="file" accept="audio/*,video/*,.webm,.wav,.mp3,.m4a,.ogg" hidden onChange={onUpload} />
              <button className="btn outlined" onClick={() => fileInput.current.click()} disabled={busy || recording}>Upload audio</button>
              <button className={`btn outlined${recording ? " recording" : ""}`} onClick={toggleRecord} disabled={busy}>
                {recording && <span className="rec-dot" />}{recording ? "Stop recording" : "Record"}
              </button>
              <button className="btn filled" onClick={runTranscribe} disabled={!clip || busy || recording}>
                {phase === "transcribing" ? "Transcribing…" : "Transcribe"}
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
