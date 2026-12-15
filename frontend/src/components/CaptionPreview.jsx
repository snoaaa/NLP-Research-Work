import { useEffect, useRef, useState } from "react";

// Plays the clip in a real <video> element with the exported WebVTT attached as a captions track,
// so the file is checked the way a browser player would show it.
export default function CaptionPreview({ mediaUrl, vtt, hasCues, issues, language, fileName }) {
  const video = useRef(null);
  const [vttUrl, setVttUrl] = useState(null);

  useEffect(() => {
    const url = URL.createObjectURL(new Blob([vtt], { type: "text/vtt;charset=utf-8" }));
    setVttUrl(url);
    return () => { setTimeout(() => URL.revokeObjectURL(url), 500); };
  }, [vtt]);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const show = () => { for (const t of v.textTracks) t.mode = "showing"; };
    show();
    v.addEventListener("loadedmetadata", show);
    v.textTracks.addEventListener?.("addtrack", show);
    return () => {
      v.removeEventListener("loadedmetadata", show);
      v.textTracks.removeEventListener?.("addtrack", show);
    };
  }, [vttUrl, mediaUrl]);

  const blocking = issues.filter((i) => i.blocking);

  return (
    <div>
      <div className="row" style={{ marginBottom: 12 }}>
        <span className={`pill ${!hasCues ? "info" : blocking.length ? "bad" : "ok"}`}>
          {!hasCues ? "No captions yet" : blocking.length ? `${blocking.length} problem${blocking.length > 1 ? "s" : ""} to fix` : "Valid WebVTT"}
        </span>
        <span className="grow" />
        <a className={`btn filled${vttUrl && hasCues && !blocking.length ? "" : " disabled"}`} href={vttUrl || undefined} download={fileName}
           aria-disabled={!vttUrl || !hasCues || blocking.length > 0}
           onClick={(e) => { if (!vttUrl || !hasCues || blocking.length) e.preventDefault(); }}
           style={!vttUrl || !hasCues || blocking.length ? { opacity: 0.38, pointerEvents: "none", textDecoration: "none" } : { textDecoration: "none" }}>
          Download .vtt
        </a>
      </div>
      <video ref={video} className="video" src={mediaUrl} controls preload="metadata" aria-label="Preview with captions">
        {vttUrl && <track key={vttUrl} kind="captions" srcLang={language} label="Captions" src={vttUrl} default />}
      </video>
      <details>
        <summary>Show the .vtt file</summary>
        <pre className="vtt">{vtt}</pre>
      </details>
    </div>
  );
}
