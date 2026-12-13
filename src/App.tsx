import { useMemo, useRef, useState } from "react";
import { getClipDuration, getTimelineDuration, removeClip, splitClip, trimClipEndAtTime, trimClipStartAtTime, type TimelineClip } from "./core/timeline";
import type { AspectRatio } from "./core/project";

type MediaItem = { id: string; file: File; url: string; duration: number };
const ratios: AspectRatio[] = ["16:9", "9:16", "1:1", "4:5"];
const formatTime = (seconds: number) => {
  if (!Number.isFinite(seconds)) return "00:00";
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
};

export default function App() {
  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [media, setMedia] = useState<MediaItem | null>(null);
  const [clip, setClip] = useState<TimelineClip | null>(null);
  const [ratio, setRatio] = useState<AspectRatio>("16:9");
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [message, setMessage] = useState("Import a video to start editing.");
  const duration = clip ? getClipDuration(clip) : 0;
  const timelineDuration = useMemo(() => clip ? getTimelineDuration([clip]) : 0, [clip]);

  function importVideo(file?: File) {
    if (!file) return;
    if (!file.type.startsWith("video/")) { setMessage("Please choose a video file."); return; }
    if (media) URL.revokeObjectURL(media.url);
    const url = URL.createObjectURL(file);
    const probe = document.createElement("video");
    probe.preload = "metadata";
    probe.onloadedmetadata = () => {
      const seconds = Number.isFinite(probe.duration) ? probe.duration : 0;
      if (seconds <= 0) { URL.revokeObjectURL(url); setMessage("This video has no readable duration."); return; }
      const item = { id: crypto.randomUUID(), file, url, duration: seconds };
      setMedia(item);
      setClip({ id: crypto.randomUUID(), mediaId: item.id, sourceStart: 0, sourceEnd: seconds, timelineStart: 0 });
      setPlayhead(0); setMessage(file.name);
    };
    probe.onerror = () => { URL.revokeObjectURL(url); setMessage("This video could not be opened by your browser."); };
    probe.src = url;
  }
  function updatePlayhead(value: number) {
    const next = Math.max(0, Math.min(value, duration));
    setPlayhead(next);
    if (videoRef.current && clip) videoRef.current.currentTime = clip.sourceStart + next;
  }
  function togglePlayback() {
    if (!videoRef.current || !clip) return;
    if (playing) { videoRef.current.pause(); setPlaying(false); }
    else void videoRef.current.play();
  }
  function splitAtPlayhead() {
    if (!clip) return;
    const parts = splitClip(clip, playhead);
    if (!parts) { setMessage("Move the playhead further inside the clip before splitting."); return; }
    setMessage("Split preview created. Multi-clip editing is the next milestone.");
    setClip(parts[0]);
  }
  function trimStart() {
    if (!clip) return;
    try { setClip(trimClipStartAtTime(clip, playhead)); setPlayhead(0); setMessage("Start trimmed in the non-destructive preview."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Could not trim clip."); }
  }
  function trimEnd() {
    if (!clip) return;
    try { setClip(trimClipEndAtTime(clip, playhead)); setMessage("End trimmed in the non-destructive preview."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Could not trim clip."); }
  }
  function deleteClip() {
    if (!clip) return;
    setClip(removeClip([clip], clip.id)[0] ?? null);
    setPlaying(false); videoRef.current?.pause(); setMessage("Clip removed from the preview timeline.");
  }
  return <main className="app-shell">
    <header className="topbar">
      <a className="brand" href="#"><span className="brand-mark"><span /></span><span>EasyVideoCut</span></a>
      <div className="project-name">Untitled project <span className="save-state">• Local preview</span></div>
      <button className="export-button" disabled title="MP4 export is planned for a later milestone">Export <span>Coming soon</span></button>
    </header>
    <div className="workspace">
      <aside className="sidebar">
        <div className="section-heading">WORKSPACE</div>
        <button className="nav-item active"><span>▧</span> Media</button>
        <button className="nav-item" disabled title="Coming in a future milestone"><span>◷</span> Captions <i>Soon</i></button>
        <button className="nav-item" disabled title="Coming in a future milestone"><span>▣</span> Crop <i>Soon</i></button>
        <button className="nav-item" disabled title="Coming in a future milestone"><span>T</span> Text <i>Soon</i></button>
        <div className="sidebar-divider" /><div className="section-heading">YOUR MEDIA</div>
        {media ? <button className="media-card"><span className="media-thumb">▶</span><span className="media-name">{media.file.name}</span></button> : <div className="empty-media">Your imported videos will appear here.</div>}
        <button className="import-button" onClick={() => inputRef.current?.click()}>＋ Import video</button>
        <input ref={inputRef} type="file" accept="video/*" hidden onChange={event => importVideo(event.target.files?.[0])} />
        <div className="sidebar-foot">LOCAL-FIRST EDITING<br /><span>Your media stays on your device.</span></div>
      </aside>
      <section className="editor">
        <div className="preview-toolbar"><div><span className="live-dot" /> PREVIEW</div><label>Canvas <select value={ratio} onChange={event => setRatio(event.target.value as AspectRatio)}>{ratios.map(item => <option key={item}>{item}</option>)}</select></label></div>
        <div className="preview-stage">
          <div className={`video-frame ratio-${ratio.replace(":", "-")}`}>
            {media && clip ? <video ref={videoRef} src={media.url} onTimeUpdate={event => {
              if (!clip) return;
              const current = event.currentTarget.currentTime - clip.sourceStart;
              setPlayhead(Math.max(0, Math.min(current, duration)));
              if (event.currentTarget.currentTime >= clip.sourceEnd) { event.currentTarget.pause(); setPlaying(false); }
            }} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} /> :
            <div className="preview-empty"><div className="preview-icon">▶</div><strong>Your video preview</strong><span>Import a video to see it here</span><button onClick={() => inputRef.current?.click()}>Choose video</button></div>}
          </div>
        </div>
        <div className="transport">
          <div className="transport-left"><button className="icon-button" onClick={() => updatePlayhead(0)} title="Go to start">|◀</button><button className="play-button" onClick={togglePlayback} disabled={!clip}>{playing ? "Ⅱ" : "▶"}</button><button className="icon-button" onClick={() => updatePlayhead(duration)} title="Go to end">▶|</button></div>
          <div className="time-readout">{formatTime(playhead)} <span>/</span> {formatTime(duration)}</div><div className="transport-right"><span>Canvas</span><strong>{ratio}</strong></div>
        </div>
        <section className="timeline-panel">
          <div className="timeline-header"><div><strong>Timeline</strong><span className="timeline-subtitle">Simple, precise editing</span></div>
            <div className="timeline-actions"><button onClick={trimStart} disabled={!clip}>Trim start</button><button onClick={splitAtPlayhead} disabled={!clip}>Split</button><button onClick={trimEnd} disabled={!clip}>Trim end</button><button className="delete-action" onClick={deleteClip} disabled={!clip}>Delete</button></div>
          </div>
          <div className="timeline-ruler"><span>00:00</span><span>{formatTime(duration / 2)}</span><span>{formatTime(duration)}</span></div>
          <div className="track-area"><div className="track-label">VIDEO</div><div className="track-content">
            {clip && media ? <button className="clip-block" style={{ width: "100%" }} onClick={() => updatePlayhead(0)}><span className="clip-film">▥</span><span>{media.file.name}</span><small>{formatTime(duration)}</small></button> : <div className="track-placeholder">Import a video to add it to the timeline</div>}
            <div className="playhead" style={{ left: `${duration > 0 ? playhead / duration * 100 : 0}%` }} />
          </div></div>
          <div className="timeline-scrubber"><input aria-label="Timeline position" type="range" min="0" max={Math.max(duration, 0.01)} step="0.01" value={Math.min(playhead, duration)} disabled={!clip} onChange={event => updatePlayhead(Number(event.target.value))} /></div>
          <div className="status-message" role="status">{message}</div>
        </section>
      </section>
      <aside className="inspector">
        <div className="inspector-title">INSPECTOR</div>
        {clip && media ? <>
          <div className="inspector-card"><div className="inspector-label">SELECTED CLIP</div><strong>{media.file.name}</strong><span>{formatTime(duration)} duration</span></div>
          <div className="inspector-section"><div className="inspector-label">CLIP TIMING</div><div className="timing-row"><span>Source start</span><strong>{formatTime(clip.sourceStart)}</strong></div><div className="timing-row"><span>Source end</span><strong>{formatTime(clip.sourceEnd)}</strong></div><div className="timing-row"><span>On timeline</span><strong>{formatTime(clip.timelineStart)}</strong></div></div>
          <div className="inspector-section"><div className="inspector-label">CANVAS RATIO</div><div className="ratio-grid">{ratios.map(item => <button key={item} className={ratio === item ? "selected" : ""} onClick={() => setRatio(item)}>{item}</button>)}</div></div>
          <div className="inspector-note">Edits are currently preview-only. Original video files are never modified.</div>
        </> : <div className="inspector-empty">Select or import a video to see its settings.</div>}
      </aside>
    </div>
    <footer className="app-footer"><span>EasyVideoCut <b>0.1.0</b></span><span>Built for simple editing <span className="footer-dot">●</span> Local-first</span></footer>
  </main>;
}
