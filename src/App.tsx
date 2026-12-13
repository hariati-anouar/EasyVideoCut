import { convertFileSrc, invoke, isTauri } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import {
  findClipAtTimelineTime,
  getClipDuration,
  getTimelineDuration,
  reflowClips,
  removeClip,
  sourceTimeToTimelineTime,
  splitClip,
  timelineTimeToSourceTime,
  trimClipEndAtTime,
  trimClipStartAtTime,
  type TimelineClip,
} from "./core/timeline";
import { createEmptyProject, parseProjectDocument, serializeProjectDocument, type AspectRatio, type ProjectDocument } from "./core/project";
import { DEFAULT_CROP_TRANSFORM, getCropCssTransform, getCropObjectPosition, normalizeCropTransform, type CropTransform } from "./core/crop";
import { getExportDimensions, type ExportResolution } from "./core/export";

type MediaItem = { id: string; fileName: string; url: string; duration: number; path: string | null };
type ExportResponse = { outputPath: string; message: string };
type MediaToolsStatus = { ffmpegVersion: string; ffprobeVersion: string };
type PreviewFit = "contain" | "cover";
const ratios: AspectRatio[] = ["16:9", "9:16", "1:1", "4:5"];
const formatTime = (seconds: number) => {
  if (!Number.isFinite(seconds)) return "00:00";
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
};

export default function App() {
  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [media, setMedia] = useState<MediaItem | null>(null);
  const [clips, setClips] = useState<TimelineClip[]>([]);
  const undoStackRef = useRef<TimelineClip[][]>([]);
  const redoStackRef = useRef<TimelineClip[][]>([]);
  const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false });
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [draggedClipId, setDraggedClipId] = useState<string | null>(null);
  const [ratio, setRatio] = useState<AspectRatio>("16:9");
  const [exportResolution, setExportResolution] = useState<ExportResolution>("1080p");
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [message, setMessage] = useState("Import a video to start editing.");
  const [mediaTools, setMediaTools] = useState({ ready: false, message: "Checking FFmpeg and FFprobe…" });
  const [projectName, setProjectName] = useState("Untitled project");
  const [projectId, setProjectId] = useState<string | null>(null);
  const [projectCreatedAt, setProjectCreatedAt] = useState<string | null>(null);
  const [projectPath, setProjectPath] = useState<string | null>(null);
  const duration = getTimelineDuration(clips);
  const selectedClip = clips.find((item) => item.id === selectedClipId) ?? null;
  const crop = selectedClip?.crop ?? DEFAULT_CROP_TRANSFORM;
  const fit: PreviewFit = crop.fitMode === "fit" ? "contain" : "cover";

  function syncHistoryState() {
    setHistoryState({
      canUndo: undoStackRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
    });
  }

  function commitClips(next: TimelineClip[]) {
    undoStackRef.current = [...undoStackRef.current, clips].slice(-50);
    redoStackRef.current = [];
    setClips(next);
    syncHistoryState();
  }

  function resetClips(next: TimelineClip[]) {
    undoStackRef.current = [];
    redoStackRef.current = [];
    setClips(next);
    syncHistoryState();
  }

  function updateCrop(patch: Partial<CropTransform>) {
    if (!selectedClip) return;
    const next = clips.map((item) => item.id === selectedClip.id
      ? { ...item, crop: normalizeCropTransform({ ...(item.crop ?? DEFAULT_CROP_TRANSFORM), ...patch }) }
      : item);
    commitClips(next);
  }

  function undoTimeline() {
    const previous = undoStackRef.current.pop();
    if (!previous) return;
    redoStackRef.current = [...redoStackRef.current, clips].slice(-50);
    setClips(previous);
    if (selectedClipId && !previous.some((item) => item.id === selectedClipId)) {
      setSelectedClipId(previous[0]?.id ?? null);
    }
    setPlayhead((current) => Math.min(current, getTimelineDuration(previous)));
    setPlaying(false);
    videoRef.current?.pause();
    setMessage("Undo complete.");
    syncHistoryState();
  }

  function redoTimeline() {
    const next = redoStackRef.current.pop();
    if (!next) return;
    undoStackRef.current = [...undoStackRef.current, clips].slice(-50);
    setClips(next);
    if (selectedClipId && !next.some((item) => item.id === selectedClipId)) {
      setSelectedClipId(next[0]?.id ?? null);
    }
    setPlayhead((current) => Math.min(current, getTimelineDuration(next)));
    setPlaying(false);
    videoRef.current?.pause();
    setMessage("Redo complete.");
    syncHistoryState();
  }

  function loadVideoSource(fileName: string, url: string, path: string | null, restored?: { id: string; name: string; createdAt: string; projectPath: string; clips: TimelineClip[]; aspectRatio: AspectRatio; exportResolution: ExportResolution }) {
    if (media?.url.startsWith("blob:")) URL.revokeObjectURL(media.url);
    const probe = document.createElement("video");
    probe.preload = "metadata";
    probe.onloadedmetadata = () => {
      const seconds = Number.isFinite(probe.duration) ? probe.duration : 0;
      if (seconds <= 0) {
        if (url.startsWith("blob:")) URL.revokeObjectURL(url);
        setMessage("This video has no readable duration. The current project was left unchanged.");
        return;
      }
      const item = { id: restored?.id ?? crypto.randomUUID(), fileName, url, duration: seconds, path };
      const firstClip: TimelineClip = {
        id: crypto.randomUUID(),
        mediaId: item.id,
        sourceStart: 0,
        sourceEnd: seconds,
        timelineStart: 0,
        crop: DEFAULT_CROP_TRANSFORM,
      };
      const restoredClips = restored?.clips ?? [firstClip];
      if (restoredClips.some((clip) => clip.mediaId !== item.id || clip.sourceEnd > seconds + 0.05)) {
        if (url.startsWith("blob:")) URL.revokeObjectURL(url);
        setMessage("The project timeline does not match the selected source video. The current project was left unchanged.");
        return;
      }
      setMedia(item);
      resetClips(restoredClips);
      setSelectedClipId(restoredClips[0]?.id ?? null);
      setPlayhead(0);
      setPlaying(false);
      if (restored) {
        setProjectName(restored.name);
        setProjectId(restored.id);
        setProjectCreatedAt(restored.createdAt);
        setProjectPath(restored.projectPath);
        setRatio(restored.aspectRatio);
        setExportResolution(restored.exportResolution);
      } else {
        setProjectName("Untitled project");
        setRatio("16:9");
        setExportResolution("1080p");
        setProjectId(null);
        setProjectCreatedAt(null);
        setProjectPath(null);
      }
      setMessage(fileName);
    };
    probe.onerror = () => {
      if (url.startsWith("blob:")) URL.revokeObjectURL(url);
      setMessage("This video could not be opened by your device. The current project was left unchanged.");
    };
    probe.src = url;
  }

  function importVideo(file?: File) {
    if (!file) return;
    if (!file.type.startsWith("video/")) {
      setMessage("Please choose a video file.");
      return;
    }
    loadVideoSource(file.name, URL.createObjectURL(file), null);
  }

  async function chooseVideo() {
    if (!isTauri()) {
      inputRef.current?.click();
      return;
    }
    try {
      const selected = await open({
        multiple: false,
        directory: false,
        filters: [{
          name: "Video files",
          extensions: ["mp4", "mov", "m4v", "mkv", "webm", "avi"],
        }],
      });
      if (typeof selected !== "string") return;
      const fileName = selected.split(/[\\/]/).pop() || selected;
      loadVideoSource(fileName, convertFileSrc(selected), selected);
    } catch (error) {
      setMessage("Could not open the video picker: " + String(error));
    }
  }

  function buildProjectDocument(): ProjectDocument {
    const now = new Date().toISOString();
    const project = createEmptyProject(
      projectName,
      projectId ?? undefined,
      projectCreatedAt ?? now,
    );
    project.updatedAt = now;
    project.settings.aspectRatio = ratio;
    project.settings.exportResolution = exportResolution;
    project.media = media ? [{
      id: media.id,
      fileName: media.fileName,
      durationSeconds: media.duration,
      sourcePath: media.path ?? undefined,
    }] : [];
    project.clips = clips;
    return project;
  }

  async function saveProject() {
    if (!isTauri()) {
      setMessage("Project saving is available in the desktop app.");
      return;
    }
    if (media && !media.path) {
      setMessage("Re-import this video using the native file picker before saving the project.");
      return;
    }
    try {
      const defaultName = projectName.replace(/[\\/:*?"<>|]/g, "_") + ".evc";
      const selectedPath = await save({
        defaultPath: projectPath ?? defaultName,
        filters: [{ name: "EasyVideoCut project", extensions: ["evc"] }],
      });
      if (!selectedPath) return;
      const path = selectedPath.toLowerCase().endsWith(".evc") ? selectedPath : selectedPath + ".evc";
      const project = buildProjectDocument();
      await invoke("save_project_file", {
        path,
        contents: serializeProjectDocument(project),
      });
      setProjectId(project.id);
      setProjectCreatedAt(project.createdAt);
      setProjectPath(path);
      setMessage("Project saved: " + path);
    } catch (error) {
      setMessage("Could not save project: " + String(error));
    }
  }

  async function openProject() {
    if (!isTauri()) {
      setMessage("Opening project files is available in the desktop app.");
      return;
    }
    try {
      const selectedPath = await open({
        multiple: false,
        directory: false,
        filters: [{ name: "EasyVideoCut project", extensions: ["evc"] }],
      });
      if (typeof selectedPath !== "string") return;
      const contents = await invoke<string>("load_project_file", { path: selectedPath });
      const project = parseProjectDocument(contents);
      if (project.media.length > 1) {
        setMessage("This project uses multiple source files, which are not supported yet.");
        return;
      }
      if (project.media.length === 0) {
        setProjectName(project.name);
        setProjectId(project.id);
        setProjectCreatedAt(project.createdAt);
        setProjectPath(selectedPath);
        setRatio(project.settings.aspectRatio);
        setExportResolution(project.settings.exportResolution);
        setMedia(null);
        resetClips([]);
        setSelectedClipId(null);
        setPlayhead(0);
        setPlaying(false);
        setMessage("Empty project opened: " + project.name);
        return;
      }
      const source = project.media[0];
      if (!source.sourcePath) {
        setMessage("This project has no saved source path. The current project was left unchanged.");
        return;
      }
      loadVideoSource(
        source.fileName,
        convertFileSrc(source.sourcePath),
        source.sourcePath,
        {
          id: source.id,
          name: project.name,
          createdAt: project.createdAt,
          projectPath: selectedPath,
          clips: project.clips,
          aspectRatio: project.settings.aspectRatio,
          exportResolution: project.settings.exportResolution,
        },
      );
    } catch (error) {
      setMessage("Could not open project: " + String(error));
    }
  }

  async function exportCurrentClip() {
    if (!mediaTools.ready) {
      setMessage("Install FFmpeg and FFprobe and make them available on PATH before exporting.");
      return;
    }
    if (!isTauri() || !media?.path || clips.length === 0) {
      setMessage("MP4 export requires the desktop app and an imported source video.");
      return;
    }
    try {
      const selectedPath = await save({
        defaultPath: media.fileName.replace(/\.[^.]+$/, "") + "_edited.mp4",
        filters: [{ name: "MP4 video", extensions: ["mp4"] }],
      });
      if (!selectedPath) return;
      const outputPath = selectedPath.toLowerCase().endsWith(".mp4")
        ? selectedPath
        : selectedPath + ".mp4";
      const size = getExportDimensions(ratio, exportResolution);
      setMessage("Exporting MP4 with FFmpeg...");
      const result = await invoke<ExportResponse>("export_crop_resize", {
        request: {
          inputPath: media.path,
          outputPath,
          width: size.width,
          height: size.height,
          segments: clips.map((clip) => ({
            sourceStart: clip.sourceStart,
            sourceEnd: clip.sourceEnd,
            fitMode: clip.crop?.fitMode ?? "fit",
            zoom: clip.crop?.zoom ?? 1,
            positionX: clip.crop?.positionX ?? 50,
            positionY: clip.crop?.positionY ?? 50,
          })),
        },
      });
      setMessage("Export complete: " + result.outputPath);
    } catch (error) {
      setMessage("Export failed: " + String(error));
    }
  }

  function updatePlayhead(value: number) {
    const next = Math.max(0, Math.min(value, duration));
    setPlayhead(next);
    const sourceTime = timelineTimeToSourceTime(clips, next);
    if (videoRef.current && sourceTime !== null) {
      videoRef.current.currentTime = sourceTime;
      const active = findClipAtTimelineTime(clips, next);
      if (active) setSelectedClipId(active.id);
    } else if (videoRef.current && next >= duration) {
      videoRef.current.pause();
      setPlaying(false);
    }
  }

  function togglePlayback() {
    if (!videoRef.current || clips.length === 0) return;
    if (playing) {
      videoRef.current.pause();
      setPlaying(false);
    } else {
      if (playhead >= duration) updatePlayhead(0);
      void videoRef.current.play().catch(() => {
        setMessage("The video could not start playing.");
      });
    }
  }

  function splitAtPlayhead() {
    const target = findClipAtTimelineTime(clips, playhead);
    if (!target) {
      setMessage("Move the playhead inside a clip before splitting.");
      return;
    }
    const split = splitClip(target, playhead);
    if (!split) {
      setMessage("Move the playhead further inside the clip before splitting.");
      return;
    }
    const next = reflowClips(
      clips.flatMap((item) => (item.id === target.id ? split : [item])),
    );
    commitClips(next);
    setSelectedClipId(split[1].id);
    setMessage("Clip split into two timeline segments.");
  }

  function trimStart() {
    if (!selectedClip) return;
    try {
      const updated = trimClipStartAtTime(selectedClip, playhead);
      const next = reflowClips(clips.map((item) => item.id === updated.id ? updated : item));
      commitClips(next);
      setPlayhead(updated.timelineStart);
      setMessage("Selected clip start trimmed.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not trim clip.");
    }
  }

  function trimEnd() {
    if (!selectedClip) return;
    try {
      const updated = trimClipEndAtTime(selectedClip, playhead);
      const next = reflowClips(clips.map((item) => item.id === updated.id ? updated : item));
      commitClips(next);
      setPlayhead(Math.min(playhead, getTimelineDuration(next)));
      setMessage("Selected clip end trimmed.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not trim clip.");
    }
  }

  function deleteSelectedClip() {
    if (!selectedClip) return;
    const next = removeClip(clips, selectedClip.id);
    commitClips(next);
    setSelectedClipId(next[0]?.id ?? null);
    setPlayhead(Math.min(playhead, getTimelineDuration(next)));
    setPlaying(false);
    videoRef.current?.pause();
    setMessage("Selected clip removed from the timeline.");
  }

  function reorderClipBefore(draggedId: string, targetId: string) {
    if (draggedId === targetId) return;
    const from = clips.findIndex((item) => item.id === draggedId);
    const to = clips.findIndex((item) => item.id === targetId);
    if (from < 0 || to < 0) return;

    const next = [...clips];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    commitClips(reflowClips(next));
    setSelectedClipId(draggedId);
    setMessage("Timeline segment order updated.");
  }

  function selectClip(clip: TimelineClip) {
    setSelectedClipId(clip.id);
    updatePlayhead(clip.timelineStart);
  }

  function handleVideoTimeUpdate(currentSourceTime: number) {
    const timelineTime = sourceTimeToTimelineTime(clips, currentSourceTime);
    if (timelineTime !== null) {
      setPlayhead(timelineTime);
      const active = findClipAtTimelineTime(clips, timelineTime);
      if (active) setSelectedClipId(active.id);
      return;
    }

    if (!playing) return;

    // When a segment is removed, skip its source range and continue with the
    // next timeline segment instead of stopping at the removed footage.
    const previous = findClipAtTimelineTime(clips, playhead);
    const previousIndex = previous ? clips.findIndex((item) => item.id === previous.id) : -1;
    const next = previousIndex >= 0 ? clips[previousIndex + 1] : undefined;

    if (previous && next && currentSourceTime >= previous.sourceEnd) {
      if (videoRef.current) videoRef.current.currentTime = next.sourceStart;
      setPlayhead(next.timelineStart);
      setSelectedClipId(next.id);
      return;
    }

    videoRef.current?.pause();
    setPlaying(false);
    setMessage("Playback reached the end of the edited timeline.");
  }

  useEffect(() => {
    if (!isTauri()) {
      setMediaTools({ ready: false, message: "Desktop app required for export" });
      return;
    }

    let active = true;
    invoke<MediaToolsStatus>("get_media_tools_status")
      .then(() => {
        if (active) setMediaTools({ ready: true, message: "FFmpeg ready" });
      })
      .catch(() => {
        if (active) setMediaTools({ ready: false, message: "Install FFmpeg + FFprobe for export" });
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (!(event.ctrlKey || event.metaKey)) return;

      const key = event.key.toLowerCase();
      if (key === "z") {
        event.preventDefault();
        if (event.shiftKey) redoTimeline();
        else undoTimeline();
      } else if (key === "y") {
        event.preventDefault();
        redoTimeline();
      }
      if (key === "s" && !event.shiftKey) {
        event.preventDefault();
        void saveProject();
      } else if (key === "o") {
        event.preventDefault();
        void openProject();
      }
    };

    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [historyState, projectName, projectId, projectCreatedAt, projectPath, media, clips, ratio, selectedClipId, playhead]);

  return <main className="app-shell">
    <header className="topbar">
      <a className="brand" href="#"><span className="brand-mark"><span /></span><span>EasyVideoCut</span></a>
      <div className="project-name"><input aria-label="Project name" value={projectName} onChange={(event) => setProjectName(event.target.value)} /> <span className="save-state">• Local project</span></div>
      <button className="project-action" onClick={openProject} disabled={!isTauri()}>Open</button>
      <button className="project-action" onClick={saveProject} disabled={!isTauri()}>Save</button>
      <button className="export-button" onClick={exportCurrentClip} disabled={!media?.path || clips.length === 0 || !mediaTools.ready} title="Export the edited timeline as MP4 using FFmpeg">Export MP4</button>
    </header>
    <div className="workspace">
      <aside className="sidebar">
        <div className="section-heading">WORKSPACE</div>
        <button className="nav-item active"><span>▧</span> Media</button>
        <button className="nav-item" disabled title="Coming in a future milestone"><span>◷</span> Captions <i>Soon</i></button>
        <button className="nav-item" onClick={() => setMessage("Crop & Resize controls are available in the Inspector.")}><span>▣</span> Crop & Resize</button>
        <button className="nav-item" disabled title="Coming in a future milestone"><span>T</span> Text <i>Soon</i></button>
        <div className="sidebar-divider" />
        <div className="section-heading">YOUR MEDIA</div>
        {media ? <button className="media-card"><span className="media-thumb">▶</span><span className="media-name">{media.fileName}</span></button> : <div className="empty-media">Your imported videos will appear here.</div>}
        <button className="import-button" onClick={chooseVideo}>＋ Import video</button>
        <input ref={inputRef} type="file" accept="video/*" hidden onChange={(event) => importVideo(event.target.files?.[0])} />
        <div className="sidebar-foot">LOCAL-FIRST EDITING<br /><span>Your media stays on your device.</span></div>
      </aside>
      <section className="editor">
        <div className="preview-toolbar">
          <div><span className="live-dot" /> PREVIEW</div>
          <div className="preview-options">
            <label>Canvas <select value={ratio} onChange={(event) => setRatio(event.target.value as AspectRatio)}>{ratios.map((item) => <option key={item}>{item}</option>)}</select></label>
            <label>Frame <select value={crop.fitMode} onChange={(event) => updateCrop({ fitMode: event.target.value as CropTransform["fitMode"] })}><option value="fit">Fit</option><option value="fill">Fill / Crop</option></select></label>
          </div>
        </div>
        <div className="preview-stage">
          <div className={`video-frame ratio-${ratio.replace(":", "-")}`}>
            {media && clips.length > 0 ? <video
              ref={videoRef}
              src={media.url}
              style={{ objectFit: fit, objectPosition: getCropObjectPosition(crop), transform: getCropCssTransform(crop) }}
              onTimeUpdate={(event) => handleVideoTimeUpdate(event.currentTarget.currentTime)}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
            /> : <div className="preview-empty"><div className="preview-icon">▶</div><strong>Your video preview</strong><span>Import a video to see it here</span><button onClick={chooseVideo}>Choose video</button></div>}
          </div>
        </div>
        <div className="transport">
          <div className="transport-left">
            <button className="icon-button" onClick={() => updatePlayhead(0)} title="Go to start">|◀</button>
            <button className="play-button" onClick={togglePlayback} disabled={clips.length === 0}>{playing ? "Ⅱ" : "▶"}</button>
            <button className="icon-button" onClick={() => updatePlayhead(duration)} title="Go to end">▶|</button>
          </div>
          <div className="time-readout">{formatTime(playhead)} <span>/</span> {formatTime(duration)}</div>
          <div className="transport-right"><span>Canvas</span><strong>{ratio}</strong></div>
        </div>
        <section className="timeline-panel">
          <div className="timeline-header">
            <div><strong>Timeline</strong><span className="timeline-subtitle">{clips.length} segment{clips.length === 1 ? "" : "s"}</span></div>
            <div className="timeline-actions">
              <button onClick={undoTimeline} disabled={!historyState.canUndo} title="Undo (Ctrl+Z)">Undo</button>
              <button onClick={redoTimeline} disabled={!historyState.canRedo} title="Redo (Ctrl+Y)">Redo</button>
              <button onClick={trimStart} disabled={!selectedClip}>Trim start</button>
              <button onClick={splitAtPlayhead} disabled={!clips.length}>Split</button>
              <button onClick={trimEnd} disabled={!selectedClip}>Trim end</button>
              <button className="delete-action" onClick={deleteSelectedClip} disabled={!selectedClip}>Delete</button>
            </div>
          </div>
          <div className="timeline-ruler"><span>00:00</span><span>{formatTime(duration / 2)}</span><span>{formatTime(duration)}</span></div>
          <div className="track-area">
            <div className="track-label">VIDEO</div>
            <div className="track-content">
              {clips.length > 0 && media ? clips.map((item) => <button
                key={item.id}
                draggable
                className={`clip-block ${selectedClipId === item.id ? "selected" : ""} ${draggedClipId === item.id ? "dragging" : ""}`}
                style={{ width: `${duration > 0 ? getClipDuration(item) / duration * 100 : 0}%` }}
                onClick={() => selectClip(item)}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", item.id);
                  setDraggedClipId(item.id);
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const draggedId = event.dataTransfer.getData("text/plain");
                  if (draggedId) reorderClipBefore(draggedId, item.id);
                  setDraggedClipId(null);
                }}
                onDragEnd={() => setDraggedClipId(null)}
                title={`Drag to reorder · Select segment · ${formatTime(getClipDuration(item))}`}
              ><span className="clip-film">▥</span><span>{media.fileName}</span><small>{formatTime(getClipDuration(item))}</small></button>) : <div className="track-placeholder">Import a video to add it to the timeline</div>}
              <div className="playhead" style={{ left: `${duration > 0 ? playhead / duration * 100 : 0}%` }} />
            </div>
          </div>
          <div className="timeline-scrubber"><input aria-label="Timeline position" type="range" min="0" max={Math.max(duration, 0.01)} step="0.01" value={Math.min(playhead, duration)} disabled={!clips.length} onChange={(event) => updatePlayhead(Number(event.target.value))} /></div>
          <div className="status-message" role="status">{message}</div>
        </section>
      </section>
      <aside className="inspector">
        <div className="inspector-title">INSPECTOR</div>
        {selectedClip && media ? <>
          <div className="inspector-card"><div className="inspector-label">SELECTED SEGMENT</div><strong>{media.fileName}</strong><span>{formatTime(getClipDuration(selectedClip))} duration</span></div>
          <div className="inspector-section"><div className="inspector-label">CLIP TIMING</div><div className="timing-row"><span>Source start</span><strong>{formatTime(selectedClip.sourceStart)}</strong></div><div className="timing-row"><span>Source end</span><strong>{formatTime(selectedClip.sourceEnd)}</strong></div><div className="timing-row"><span>On timeline</span><strong>{formatTime(selectedClip.timelineStart)}</strong></div></div>
          <div className="inspector-section"><div className="inspector-label">CANVAS RATIO</div><div className="ratio-grid">{ratios.map((item) => <button key={item} className={ratio === item ? "selected" : ""} onClick={() => setRatio(item)}>{item}</button>)}</div></div>
          <div className="inspector-section">
            <div className="inspector-label">EXPORT RESOLUTION</div>
            <div className="ratio-grid">
              {(["720p", "1080p"] as ExportResolution[]).map((item) => <button key={item} className={exportResolution === item ? "selected" : ""} onClick={() => setExportResolution(item)}>{item}</button>)}
            </div>
          </div>
          <div className="inspector-note">Crop, zoom, and canvas ratio are applied per segment during preview and MP4 export.</div>
        </> : <div className="inspector-empty">Select or import a video to see its settings.</div>}
      </aside>
    </div>
    <footer className="app-footer"><span>EasyVideoCut <b>0.1.0</b></span><span className={mediaTools.ready ? "tool-status ready" : "tool-status"}><span className="footer-dot">●</span>{mediaTools.message}</span><span>Built for simple editing <span className="footer-dot">●</span> Local-first</span></footer>
  </main>;
}
