import { useEffect, useState } from "react";

const base = import.meta.env.BASE_URL;
const pct = (x) => (x == null ? "n/a" : `${(x * 100).toFixed(1)}%`);

// Shows real evaluation output written by evaluation/run_eval.py (public/results/*.json).
export default function ResultsPanel() {
  const [index, setIndex] = useState(null);
  const [pick, setPick] = useState(0);
  const [summary, setSummary] = useState(null);
  const [examples, setExamples] = useState([]);
  const [shown, setShown] = useState(15);
  const [error, setError] = useState(null);

  useEffect(() => {
    fetch(`${base}results/index.json`)
      .then((r) => r.json())
      .then(setIndex)
      .catch(() => setError("No evaluation results found in public/results."));
  }, []);

  useEffect(() => {
    if (!index || !index[pick]) return;
    setSummary(null);
    setShown(15);
    fetch(`${base}${index[pick].summary}`).then((r) => r.json()).then(setSummary).catch(() => setError("Could not read the summary file."));
    fetch(`${base}${index[pick].examples}`).then((r) => r.json()).then(setExamples).catch(() => setExamples([]));
  }, [index, pick]);

  if (error) return <div className="notice err" role="alert">{error}</div>;
  if (!index || !summary) return <div className="notice">Loading results…</div>;
  const o = summary.overall;

  return (
    <div className="col">
      <h1 className="hello">Evaluation results</h1>
      <p className="sub">Measured by running every recording of the dataset through the transcription service. Nothing here is estimated.</p>

      {index.length > 1 && (
        <label className="row">
          <span className="muted">Run</span>
          <select className="select" value={pick} onChange={(e) => setPick(Number(e.target.value))}>
            {index.map((x, i) => <option key={x.summary} value={i}>{x.label}</option>)}
          </select>
        </label>
      )}

      <section className="card" aria-label="Overall results">
        <div className="card-h"><h2>{index[pick].label}</h2><span className="pill info">{summary.date}</span></div>
        <div className="stats">
          <div className="stat"><div className="v">{pct(o.wer)}</div><div className="k">Word error rate</div></div>
          <div className="stat"><div className="v">{pct(o.cer)}</div><div className="k">Character error rate</div></div>
          <div className="stat"><div className="v">{pct(o.exact_match)}</div><div className="k">Exact word matches</div></div>
          <div className="stat"><div className="v">{summary.clips_scored}<span className="muted" style={{ fontSize: 14 }}> / {summary.clips_total}</span></div><div className="k">Clips scored</div></div>
        </div>
        <p className="muted" style={{ marginBottom: 0 }}>
          Model: <b>{summary.model}</b>. Reference: the <code>{summary.reference_column}</code> column. Text compared after: {summary.normalisation}.
          {o.wer > 1 && " An error rate above 100% means the model returned more wrong words than the reference contains, which happens when it invents phrases for one-word recordings."}
          {summary.clips_failed > 0 && ` ${summary.clips_failed} clip(s) returned an error instead of text and are not scored.`}
        </p>
      </section>

      <section className="card" aria-label="Results by speaker">
        <div className="card-h"><h2>By speaker</h2></div>
        <table className="t">
          <thead><tr><th>Speaker</th><th>Clips</th><th>WER</th><th>CER</th><th>Exact</th></tr></thead>
          <tbody>
            {Object.entries(summary.per_speaker).map(([id, s]) => (
              <tr key={id}><td>{id}</td><td>{s.n}</td><td>{pct(s.wer)}</td><td>{pct(s.cer)}</td><td>{pct(s.exact_match)}</td></tr>
            ))}
          </tbody>
        </table>
      </section>

      {examples.length > 0 && (
        <section className="card" aria-label="Examples">
          <div className="card-h"><h2>What the model returned</h2></div>
          <table className="t">
            <thead><tr><th>French</th><th>Reference</th><th>Model output</th></tr></thead>
            <tbody>
              {examples.slice(0, shown).map((e) => (
                <tr key={e.id}><td>{e.french}</td><td className="txt" lang="bas">{e.reference}</td><td className="txt">{e.output}</td></tr>
              ))}
            </tbody>
          </table>
          {shown < examples.length && (
            <div style={{ marginTop: 12 }}><button className="btn outlined" onClick={() => setShown((n) => n + 25)}>Show more</button></div>
          )}
        </section>
      )}
    </div>
  );
}
