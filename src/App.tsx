import { convertFileSrc, invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from "react";
import {
  findClipAtTimelineTime,
  getClipAudioFadeGain,
  getClipDuration,
  getClipEnd,
  getClipPreviewPlayerKey,
  PREVIEW_CLIP_PRELOAD_SECONDS,
  isClipWithinPreviewPreloadWindow,
  getTimelineDuration,
  getTimelineCanvasDuration,
  timelinePixelsToTime,
  timelineDeltaPixelsToTime,
  timelineTimeToPixels,
  snapTimeToPoints,
  snapClipStartTime,
  TIMELINE_PIXELS_PER_SECOND,
  MIN_TIMELINE_PIXELS_PER_SECOND,
  MAX_TIMELINE_PIXELS_PER_SECOND,
  getTrackDuration,
  constrainTimelineMoveDelta,
  moveClip,
  moveClipsTogether,
  moveClipsTogetherPreservingTracks,
  removeClip,
  splitClip,
  trimTimelineSelectionAtTime,
  resizeSelectedClipsByDelta,
  DEFAULT_VIDEO_TRACK_ID,
  DEFAULT_IMAGE_OVERLAY,
  MIN_IMAGE_OVERLAY_SCALE,
  MAX_IMAGE_OVERLAY_SCALE,
  extractAudioFromClip,
  expandCompoundClipIds,
  compoundTimelineClips,
  uncompoundTimelineClips,
  getAdjacentClipPairAtTime,
  createTimelineTransition,
  getTimelineTransitionPreviewState,
  getTimelineDipBlackHoldState,
  getTimelineTransitionBlackOpacity,
  getTimelineTransitionSourceTime,
  getTimelinePreviewLayerZIndex,
  isTransitionSourceExhausted,
  isClipAudibleAtTime,
  normalizeTimelineTransitions,
  DEFAULT_TRANSITION_DURATION_SECONDS,
  TRANSITION_PRELOAD_SECONDS,
  getImageOverlayPositionPercent,
  snapImageOverlayOffsetToCenter,
  type ImageOverlayTransform,
  type ClipTransitionType,
  type ClipTransitionPreviewState,
  type TimelineClip,
  type TimelineTransition,
  type KeyframeProperty,
  getClipKeyframedValue,
  upsertClipKeyframe,
  removeClipKeyframe,
} from "./core/timeline";
import {
  createEmptyProject,
  parseProjectDocument,
  serializeProjectDocument,
  pruneEmptyTracks,
  orderTracksForTimelineLayers,
  type AspectRatio,
  type MediaKind,
  type ProjectDocument,
  type ProjectMedia,
  type ProjectTrack,
  type TrackKind,
} from "./core/project";
import {
  getPathDirectory,
  getPathFileName,
  getRelativeMediaPath,
  resolveRelativeMediaPath,
} from "./core/media-paths";
import {
  DEFAULT_CROP_TRANSFORM,
  getCropCssTransform,
  getCropObjectPosition,
  normalizeCropTransform,
  snapCropPositionToCenter,
  createCropSelection,
  moveCropSelection,
  resizeCropSelection,
  type CropSelection,
  type CropSelectionHandle,
  type CropTransform,
  type CropViewport,
} from "./core/crop";
import {
  getExportDimensions,
  isSupportedOriginalResolution,
  type AudioFormat,
  type ExportFormat,
  type ExportFps,
  type ExportMode,
  type ExportResolution,
} from "./core/export";
import { automaticProxyScale, shouldGenerateAutomaticProxy } from "./core/media-performance";

import {
  CAPTION_STYLE_PRESETS,
  DEFAULT_CAPTION_STYLE_ID,
  collectCaptionSnapPoints,
  constrainCaptionMoveDelta,
  createCaptionCue,
  getActiveCaptionCues,
  parseSrt,
  serializeSrt,
  getCaptionStyle,
  type CaptionCue,
  type CaptionStyle,
} from "./core/captions";
import TransitionsWorkspace from "./components/TransitionsWorkspace";
import EffectsWorkspace from "./components/EffectsWorkspace";
import {
  CLIP_EFFECT_PRESETS,
  getClipEffectsCssFilter,
  type ClipEffectType,
} from "./core/effects";
import LibraryViewToggle, { type LibraryViewMode } from "./components/LibraryViewToggle";
import CaptionsWorkspace, {
  type CaptionModelOption,
  type CaptionPanelSection,
  type CaptionProgress,
} from "./components/CaptionsWorkspace";

const LIBRARY_VIEW_MODE_STORAGE_KEY = "easyvideocut-library-view-mode";

function readLibraryViewMode(): LibraryViewMode {
  try {
    return window.localStorage.getItem(LIBRARY_VIEW_MODE_STORAGE_KEY) === "list" ? "list" : "grid";
  } catch {
    return "grid";
  }
}

type MediaItem = ProjectMedia & {
  url: string;
  path: string | null;
  width: number;
  height: number;
  thumbnailUrl?: string;
  thumbnailUrls?: string[];
  /** Cached low-resolution copy used only by the preview player. */
  proxyUrl?: string;
  proxyPath?: string;
  proxyScale?: 0.5 | 0.25;
  waveformPeaks?: number[];
  /** Original, unnormalised peak level used for clip-warning colours. */
  waveformPeakLevel?: number;
};
type TimelineDisplayClip = TimelineClip & {
  compoundDisplay?: boolean;
  compoundMemberCount?: number;
};
type AudioWaveformData = { peaks: number[]; peakLevel: number };
type ExportResponse = { outputPath: string; message: string };
type ExportProgress = {
  phase: "preparing" | "encoding" | "complete" | "failed";
  percent: number;
  elapsedSeconds: number;
  remainingSeconds: number | null;
  speed: string | null;
};
type RecentProject = { path: string; name: string; lastOpenedAt: string };
type MediaToolsStatus = { ffmpegVersion: string; ffprobeVersion: string };
type TranscriptionModelsResponse = {
  models: CaptionModelOption[];
  activeModelId: string;
  modelsDirectory: string;
};
type NativeTranscriptionSegment = { start: number; end: number; text: string };
type ExportSettings = {
  mode: ExportMode;
  resolution: ExportResolution;
  fps: ExportFps;
  customFps: number;
  format: ExportFormat;
  audioFormat: AudioFormat;
};
type ClipDragState = {
  clipId: string;
  clipIds: string[];
  initialClips: TimelineClip[];
  captionIds: string[];
  initialCaptions: CaptionCue[];
  sourceTrackId: string;
  targetTrackId: string;
  startX: number;
  startY: number;
  sourceRowCenterY: number;
  startTimeline: number;
  nextTimelineStart: number;
  nextTimelineStarts: Record<string, number>;
  nextCaptions: CaptionCue[];
  newTrack: ProjectTrack | null;
  insertBefore: boolean;
  preserveTrackLayout: boolean;
  moved: boolean;
};
type ClipResizeDrag = {
  clipId: string;
  resizeAnchorClipId?: string;
  clipIds: string[];
  edge: "start" | "end";
  startX: number;
  initialClips: TimelineClip[];
  nextClips: TimelineClip[];
  moved: boolean;
};
type CaptionDragState = {
  captionId: string;
  captionIds: string[];
  initialCaptions: CaptionCue[];
  nextCaptions: CaptionCue[];
  clipIds: string[];
  initialClips: TimelineClip[];
  nextClipStarts: Record<string, number>;
  startX: number;
  startY: number;
  sourceRowCenterY: number;
  sourceTrackId: string;
  targetTrackId: string;
  newTrack: ProjectTrack | null;
  insertBefore: boolean;
  preserveTrackLayout: boolean;
  moved: boolean;
};
type CaptionResizeDrag = { captionId: string; edge: "start" | "end"; startX: number; initialCaption: CaptionCue; nextCaption: CaptionCue; moved: boolean };
type CaptionFontSizeDrag = { startX: number; startY: number; styleIds: string[]; initialSizes: Record<string, number>; moved: boolean };
type TimelineHistorySnapshot = { clips: TimelineClip[]; transitions: TimelineTransition[]; captions: CaptionCue[]; captionStyles: CaptionStyle[] };
type TimelineTransitionDrag = { transitionId: string; mode: "move" | "resize"; edge?: "start" | "end"; startX: number; initial: TimelineTransition; next: TimelineTransition | null; moved: boolean; };
type ClipClipboardEntry = { clip: TimelineClip; trackKind: TrackKind };
type TimelineClipboard = { clips: ClipClipboardEntry[]; captions: CaptionCue[] };
type TransitionPresetDrag = { type: ClipTransitionType; durationSeconds: number; pointerId: number; startX: number; startY: number; moved: boolean; sourceElement: HTMLButtonElement; };
type CropSelectionRect = CropSelection & { clipId: string };
type PreviewTransformDraft = {
  clipId: string;
  crop: CropTransform;
  overlay: ImageOverlayTransform;
  guides: { x: boolean; y: boolean };
};
type PreviewTransformDrag = {
  clipId: string;
  mediaKind: MediaKind;
  mode: "move" | "resize" | "rotate" | "crop" | "crop-move" | "crop-resize";
  cropHandle?: CropSelectionHandle;
  initialCropSelection?: CropSelection | null;
  startX: number;
  startY: number;
  startFrameX: number;
  startFrameY: number;
  startAngle: number;
  centerX: number;
  centerY: number;
  frameWidth: number;
  frameHeight: number;
  initialCrop: CropTransform;
  initialOverlay: ImageOverlayTransform;
  moved: boolean;
};
type PendingProjectRelink = {
  project: ProjectDocument;
  projectPath: string;
  resolvedPaths: Record<string, string>;
  missingIds: string[];
  busyMediaId: string | null;
  error: string | null;
};

const ratios: AspectRatio[] = ["16:9", "9:16", "1:1", "4:5"];
const RECENT_PROJECTS_STORAGE_KEY = "easyvideocut.recent-projects.v1";
const MAX_RECENT_PROJECTS = 12;
const TIMELINE_LABEL_WIDTH = 140;
const PREVIEW_CENTER_SNAP_THRESHOLD_PX = 8;
const MIN_CAPTION_DURATION_SECONDS = 0.05;
const initialTrack: ProjectTrack = { id: DEFAULT_VIDEO_TRACK_ID, name: "Track 1", kind: "general", visible: true, audioEnabled: true };
const initialTracks: ProjectTrack[] = [initialTrack];
const formatTime = (seconds: number) => {
  if (!Number.isFinite(seconds)) return "00:00";
  const safe = Math.max(0, seconds);
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(Math.floor(safe % 60)).padStart(2, "0")}`;
};
const formatElapsedTime = (seconds: number | null) => {
  if (seconds === null || !Number.isFinite(seconds)) return "Calculating…";
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainingSeconds = total % 60;
  const two = (value: number) => String(value).padStart(2, "0");
  return hours > 0
    ? two(hours) + ":" + two(minutes) + ":" + two(remainingSeconds)
    : two(minutes) + ":" + two(remainingSeconds);
};
const makeId = (): string => crypto.randomUUID();

function colorWithOpacity(color: string, opacity: number): string {
  const match = color.match(/^#([0-9a-f]{6})$/i);
  if (!match) return "transparent";
  const value = Number.parseInt(match[1], 16);
  const red = (value >> 16) & 255;
  const green = (value >> 8) & 255;
  const blue = value & 255;
  return `rgba(${red}, ${green}, ${blue}, ${Math.max(0, Math.min(1, opacity))})`;
}

function getWaveformPeakTipColor(
  peak: number,
  sourcePeakLevel: number,
  gainPercent: number,
): string | null {
  // sourcePeakLevel is measured before visual normalisation; applying the
  // clip's saved gain makes the warning tips react to the volume line.
  const effectivePeak = Math.max(0, peak) * Math.max(0, sourcePeakLevel) *
    Math.max(0, gainPercent) / 100;
  if (effectivePeak >= 0.95) return "rgba(255, 70, 84, .9)";
  if (effectivePeak >= 0.78) return "rgba(255, 150, 74, .88)";
  return null;
}


function wrapCaptionTextForExport(
  text: string,
  style: CaptionStyle,
  maxWidth: number,
  context: CanvasRenderingContext2D | null,
): string {
  if (!context || !text.trim()) return text;
  const family = style.fontFamily.replace(/["\\]/g, "").trim() || "Arial";
  context.font = (style.italic ? "italic " : "normal ") +
    (style.bold ? "700 " : "400 ") + style.fontSize + "px " +
    (family.includes(" ") ? '"' + family + '"' : family);

  const wrapped: string[] = [];
  for (const sourceLine of text.replace(/\r\n?/g, "\n").split("\n")) {
    const words = sourceLine.trim().split(/\s+/).filter(Boolean);
    if (!words.length) {
      wrapped.push("");
      continue;
    }
    let line = words[0];
    for (const word of words.slice(1)) {
      const candidate = line + " " + word;
      if (line && context.measureText(candidate).width > maxWidth) {
        wrapped.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    wrapped.push(line);
  }
  return wrapped.join("\n");
}

function getTransitionPreviewLayerStyle(
  state: ClipTransitionPreviewState | null,
  baseTransform: string,
  isReady: boolean,
): {
  opacity?: number;
  transform?: string;
  clipPath?: string;
  maskImage?: string;
  WebkitMaskImage?: string;
} {
  if (!state) return {};
  const progress = Math.max(0, Math.min(1, state.progress));
  const remaining = (1 - progress) * 100;
  const style: {
    opacity?: number;
    transform?: string;
    clipPath?: string;
    maskImage?: string;
    WebkitMaskImage?: string;
  } = {};
  if (state.type === "cross-dissolve") {
    if (state.role === "incoming") style.opacity = isReady ? progress : 0;
    return style;
  }
  if (state.type === "light-leak" && state.role === "incoming") {
    // Match the native smooth-left reveal used by the FFmpeg exporter.
    const centre = -0.25 + 1.25 * progress;
    const maskStart = Math.max(0, Math.min(100, (centre - 0.16) * 100));
    const maskEnd = Math.max(0, Math.min(100, (centre + 0.16) * 100));
    const mask = "linear-gradient(90deg, #000 0%, #000 " +
      maskStart.toFixed(3) + "%, transparent " + maskEnd.toFixed(3) + "%, transparent 100%)";
    style.maskImage = mask;
    style.WebkitMaskImage = mask;
  } else if (state.type === "wipe-left" && state.role === "incoming") {
    style.clipPath = "inset(0 0 0 " + remaining + "%)";
  } else if (state.type === "wipe-right" && state.role === "incoming") {
    style.clipPath = "inset(0 " + remaining + "% 0 0)";
  } else if (state.type === "wipe-up" && state.role === "incoming") {
    style.clipPath = "inset(0 0 " + remaining + "% 0)";
  } else if (state.type === "wipe-down" && state.role === "incoming") {
    style.clipPath = "inset(" + remaining + "% 0 0 0)";
  } else if (state.type === "slide-left") {
    style.transform = baseTransform + " translateX(" + (state.role === "incoming" ? remaining : -progress * 100) + "%)";
  } else if (state.type === "slide-right") {
    style.transform = baseTransform + " translateX(" + (state.role === "incoming" ? -remaining : progress * 100) + "%)";
  } else if (state.type === "slide-up") {
    style.transform = baseTransform + " translateY(" + (state.role === "incoming" ? remaining : -progress * 100) + "%)";
  } else if (state.type === "slide-down") {
    style.transform = baseTransform + " translateY(" + (state.role === "incoming" ? -remaining : progress * 100) + "%)";
  } else if (state.type === "circle-open" && state.role === "incoming") {
    style.clipPath = "circle(" + (progress * 75) + "% at 50% 50%)";
  } else if (state.type === "zoom-in") {
    const scale = state.role === "incoming" ? 1.25 - progress * 0.25 : 1 + progress * 0.08;
    style.transform = baseTransform + " scale(" + scale.toFixed(4) + ")";
    if (state.role === "incoming") style.opacity = isReady ? Math.min(1, progress * 2) : 0;
  }
  return style;
}

function mediaKindFromFile(file: File): MediaKind | null {
  if (file.type.startsWith("video/")) return "video";
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("audio/")) return "audio";
  return null;
}
function readRecentProjects(): RecentProject[] {
  try {
    const stored = window.localStorage.getItem(RECENT_PROJECTS_STORAGE_KEY);
    if (!stored) return [];
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is RecentProject =>
      item !== null && typeof item === "object" &&
      typeof item.path === "string" &&
      typeof item.name === "string" &&
      typeof item.lastOpenedAt === "string"
    ).slice(0, MAX_RECENT_PROJECTS);
  } catch {
    return [];
  }
}

function getRecentProjectLocation(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.length > 2 ? `…/${parts.slice(-2).join("/")}` : path;
}

function formatRecentProjectDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Recently opened";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function mediaKindFromName(name: string): MediaKind {
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  if (["png", "jpg", "jpeg", "webp", "gif", "bmp", "tif", "tiff"].includes(extension)) return "image";
  if (["mp3", "wav", "aac", "m4a", "ogg", "flac", "opus"].includes(extension)) return "audio";
  return "video";
}

function probeMedia(
  fileName: string,
  url: string,
  path: string | null,
  kind: MediaKind,
  id: string = makeId(),
): Promise<MediaItem> {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error(`Could not read ${fileName}.`));
    if (kind === "image") {
      const image = new Image();
      image.onload = () => resolve({
        id, fileName, url, path, kind, durationSeconds: 5,
        width: image.naturalWidth, height: image.naturalHeight,
      });
      image.onerror = fail;
      image.src = url;
      return;
    }
    if (kind === "audio") {
      const audio = document.createElement("audio");
      audio.preload = "metadata";
      audio.onloadedmetadata = () => {
        if (!Number.isFinite(audio.duration) || audio.duration <= 0) return fail();
        resolve({
          id, fileName, url, path, kind, durationSeconds: audio.duration,
          width: 0, height: 0,
        });
      };
      audio.onerror = fail;
      audio.src = url;
      return;
    }
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      if (!Number.isFinite(video.duration) || video.duration <= 0) return fail();
      resolve({
        id, fileName, url, path, kind, durationSeconds: video.duration,
        width: video.videoWidth, height: video.videoHeight,
      });
    };
    video.onerror = fail;
    video.src = url;
  });
}

function createVideoThumbnail(url: string, targetTimeSeconds?: number): Promise<string | null> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    let finished = false;
    let captureTargetTime = 0;
    const timeout = window.setTimeout(() => finish(null), 10000);
    const finish = (thumbnail: string | null) => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timeout);
      video.onloadedmetadata = null;
      video.onloadeddata = null;
      video.onseeked = null;
      video.onerror = null;
      video.pause();
      video.removeAttribute("src");
      video.load();
      resolve(thumbnail);
    };
    const capture = () => {
      if (!video.videoWidth || !video.videoHeight) return finish(null);
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 480;
        canvas.height = 270;
        const context = canvas.getContext("2d");
        if (!context) return finish(null);
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = "high";
        context.fillStyle = "#11141b";
        context.fillRect(0, 0, canvas.width, canvas.height);
        // Use contain rather than cover so vertical footage is shown in full.
        const scale = Math.min(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
        const width = video.videoWidth * scale;
        const height = video.videoHeight * scale;
        context.drawImage(video, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
        finish(canvas.toDataURL("image/jpeg", 0.9));
      } catch {
        finish(null);
      }
    };
    video.preload = "auto";
    video.crossOrigin = "anonymous";
    video.muted = true;
    video.playsInline = true;
    video.onloadedmetadata = () => {
      const fallbackTarget = Math.min(0.25, Math.max(0, video.duration * 0.1));
      const requestedTarget = Number.isFinite(targetTimeSeconds)
        ? Math.max(0, targetTimeSeconds as number)
        : fallbackTarget;
      captureTargetTime = Math.max(0, Math.min(Math.max(0, video.duration - 0.05), requestedTarget));
      if (captureTargetTime > 0.01) video.currentTime = captureTargetTime;
      else capture();
    };
    video.onloadeddata = () => {
      if (captureTargetTime <= 0.01) capture();
    };
    video.onseeked = capture;
    video.onerror = () => finish(null);
    video.src = url;
    video.load();
  });
}

function createVideoThumbnailStrip(url: string, durationSeconds: number): Promise<string[]> {
  const sampleTimes = Array.from({ length: 5 }, (_, index) => (index + 0.5) / 5).map((ratio) =>
    Math.max(0, Math.min(Math.max(0, durationSeconds - 0.05), durationSeconds * ratio)),
  );
  return (async () => {
    const thumbnails: string[] = [];
    // Decode one frame at a time to keep memory and CPU use predictable.
    for (const time of sampleTimes) {
      const thumbnail = await createVideoThumbnail(url, time);
      if (thumbnail) thumbnails.push(thumbnail);
    }
    return thumbnails;
  })();
}


async function createMediaThumbnailStrip(item: Pick<MediaItem, "url" | "path" | "durationSeconds">): Promise<string[]> {
  if (isTauri() && item.path) {
    try {
      const paths = await invoke<string[]>("generate_video_thumbnails", {
        path: item.path,
        durationSeconds: item.durationSeconds,
      });
      const urls = paths.map((path) => convertFileSrc(path));
      if (urls.length) return urls;
    } catch {
      // Fall back to the browser decoder when native thumbnail extraction is unavailable.
    }
  }
  return createVideoThumbnailStrip(item.url, item.durationSeconds);
}

export default function App() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const timelineScrollRef = useRef<HTMLDivElement>(null);
  const timelineZoomAnchorRef = useRef<{ timeSeconds: number; viewportX: number } | null>(null);
  const previewFrameRef = useRef<HTMLDivElement>(null);
  const previewPlayerRef = useRef<HTMLDivElement>(null);
  const fullscreenControlsTimerRef = useRef<number | null>(null);
  const timelineResizeRef = useRef<{ startY: number; startHeight: number } | null>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const panelResizeRef = useRef<{ panel: "media" | "inspector"; startX: number; startWidth: number } | null>(null);
  const clipDragRef = useRef<ClipDragState | null>(null);
  const clipResizeRef = useRef<ClipResizeDrag | null>(null);
  const captionDragRef = useRef<CaptionDragState | null>(null);
  const captionResizeRef = useRef<CaptionResizeDrag | null>(null);
  const captionFontSizeDragRef = useRef<CaptionFontSizeDrag | null>(null);
  const suppressCaptionClickRef = useRef(false);
  const previewDragRef = useRef<PreviewTransformDrag | null>(null);
  const playheadDragRef = useRef(false);
  const captionMarqueeRef = useRef<{
    pointerId: number;
    listElement: HTMLDivElement;
    startClientX: number;
    startClientY: number;
    scrollElement: HTMLDivElement;
    moved: boolean;
  } | null>(null);
  const suppressTimelineClickRef = useRef(false);
  const suppressTransitionClickRef = useRef(false);
  const transitionDragRef = useRef<TimelineTransitionDrag | null>(null);
  const transitionPresetDragRef = useRef<TransitionPresetDrag | null>(null);
  const mediaRef = useRef<MediaItem[]>([]);
  const automaticProxyQueueRef = useRef<string[]>([]);
  const automaticProxyQueuedIdsRef = useRef(new Set<string>());
  const automaticProxyQueueRunningRef = useRef(false);
  const exportingRef = useRef(false);
  const clipsRef = useRef<TimelineClip[]>([]);
  const transitionsRef = useRef<TimelineTransition[]>([]);
  const captionsRef = useRef<CaptionCue[]>([]);
  const tracksRef = useRef<ProjectTrack[]>(initialTracks);
  const videoRefs = useRef(new Map<string, HTMLVideoElement>());
  const audioRefs = useRef(new Map<string, HTMLAudioElement>());
  const audioVolumeHistoryActiveRef = useRef(false);
  const audioVolumeDragRef = useRef<{ clipId: string; pointerId: number } | null>(null);
  const heldTransitionClipIdsRef = useRef(new Set<string>());
  const undoStackRef = useRef<TimelineHistorySnapshot[]>([]);
  const redoStackRef = useRef<TimelineHistorySnapshot[]>([]);
  const timelineClipboardRef = useRef<TimelineClipboard>({ clips: [], captions: [] });
  const waveformRequestsRef = useRef(new Set<string>());
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [clips, setClips] = useState<TimelineClip[]>([]);
  const [transitions, setTransitions] = useState<TimelineTransition[]>([]);
  const [captions, setCaptions] = useState<CaptionCue[]>([]);
  const [captionStyles, setCaptionStyles] = useState<CaptionStyle[]>(() => CAPTION_STYLE_PRESETS.map((style) => ({ ...style })));
  const [tracks, setTracks] = useState<ProjectTrack[]>(initialTracks);

  const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false });
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [selectedClipIds, setSelectedClipIds] = useState<string[]>([]);
  const [timelineContextMenu, setTimelineContextMenu] = useState<{ clipId: string; clipIds: string[]; left: number; top: number } | null>(null);
  const [selectedCaptionId, setSelectedCaptionId] = useState<string | null>(null);
  const [selectedCaptionIds, setSelectedCaptionIds] = useState<string[]>([]);
  const [captionFontSizeInput, setCaptionFontSizeInput] = useState("30");
  const [styleEditingScope, setStyleEditingScope] = useState<"all" | "selected">("all");
  const [workspaceTab, setWorkspaceTab] = useState<"media" | "captions" | "transitions" | "effects">("media");
  const [runtimePlatform, setRuntimePlatform] = useState("unknown");
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const isAndroid = runtimePlatform.startsWith("android");
  const [libraryViewMode, setLibraryViewMode] = useState<LibraryViewMode>(readLibraryViewMode);
  const [transitionDuration, setTransitionDuration] = useState(DEFAULT_TRANSITION_DURATION_SECONDS);
  const [transitionWarmth, setTransitionWarmth] = useState(70);
  const [selectedTransitionId, setSelectedTransitionId] = useState<string | null>(null);
  const [transitionTimelinePreview, setTransitionTimelinePreview] = useState<TimelineTransition[] | null>(null);
  const [transitionDropTarget, setTransitionDropTarget] = useState<{
    trackId: string; fromClipId: string; toClipId: string; cutTime: number;
  } | null>(null);
  const [transitionPresetDragVisual, setTransitionPresetDragVisual] = useState<{
    type: ClipTransitionType; x: number; y: number;
  } | null>(null);
  const [readyVisualClipIds, setReadyVisualClipIds] = useState<Set<string>>(() => new Set());
  const [captionSection, setCaptionSection] = useState<CaptionPanelSection>("captions");
  const [defaultCaptionStyleId, setDefaultCaptionStyleId] = useState(DEFAULT_CAPTION_STYLE_ID);
  const [draggedClipId, setDraggedClipId] = useState<string | null>(null);
  const [clipDragPreview, setClipDragPreview] = useState<{
    clipId: string; clipIds: string[]; timelineStart: number; timelineStarts: Record<string, number>;
    sourceTrackId: string; targetTrackId: string; newTrack: ProjectTrack | null; insertBefore: boolean;
    preserveTrackLayout?: boolean; sourceTrackIds?: Record<string, string>;
  } | null>(null);
  const [clipResizePreview, setClipResizePreview] = useState<{ clipId: string; clips: TimelineClip[] } | null>(null);
  const [captionDragPreview, setCaptionDragPreview] = useState<{
    captionId: string; captionIds: string[]; sourceTrackId: string; targetTrackId: string; newTrack: ProjectTrack | null; insertBefore: boolean;
    preserveTrackLayout?: boolean;
  } | null>(null);
  const [captionTimelinePreview, setCaptionTimelinePreview] = useState<CaptionCue[] | null>(null);
  const [previewTransformDraft, setPreviewTransformDraft] = useState<PreviewTransformDraft | null>(null);
  const [cropSelectionRect, setCropSelectionRect] = useState<CropSelectionRect | null>(null);
  const [timelinePixelsPerSecond, setTimelinePixelsPerSecond] = useState(TIMELINE_PIXELS_PER_SECOND);
  const [captionMarqueeRect, setCaptionMarqueeRect] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [timelinePanelHeight, setTimelinePanelHeight] = useState(300);
  // Start both side panels at their responsive maximum widths.
  const [mediaPanelWidth, setMediaPanelWidth] = useState(480);
  const [inspectorPanelWidth, setInspectorPanelWidth] = useState(420);
  const [transformTab, setTransformTab] = useState<"resize" | "crop" | null>("resize");
  const [ratio, setRatio] = useState<AspectRatio>("16:9");
  const [ratioMenuOpen, setRatioMenuOpen] = useState(false);
  const [exportSettings, setExportSettings] = useState<ExportSettings>({
    mode: "video",
    resolution: "original",
    fps: "original",
    customFps: 30,
    format: "mp4",
    audioFormat: "mp3",
  });
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [previewFullscreen, setPreviewFullscreen] = useState(false);
  const [fullscreenControlsVisible, setFullscreenControlsVisible] = useState(true);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [message, setMessage] = useState("Import video, images, or audio to start editing.");
  const [mediaTools, setMediaTools] = useState({ ready: false, message: "Checking FFmpeg and FFprobe…" });
  const [projectName, setProjectName] = useState("Untitled project");
  const [projectId, setProjectId] = useState<string | null>(null);
  const [projectCreatedAt, setProjectCreatedAt] = useState<string | null>(null);
  const [projectPath, setProjectPath] = useState<string | null>(null);
  const [pendingRelink, setPendingRelink] = useState<PendingProjectRelink | null>(null);
  const [showHome, setShowHome] = useState(true);
  const showHomeRef = useRef(true);
  showHomeRef.current = showHome;
  const [hasActiveProject, setHasActiveProject] = useState(false);
  const [recentProjects, setRecentProjects] = useState<RecentProject[]>(() => readRecentProjects());
  const [transcriptionModels, setTranscriptionModels] = useState<CaptionModelOption[]>([]);
  const [activeTranscriptionModelId, setActiveTranscriptionModelId] = useState("base.en");
  const [selectedTranscriptionModelId, setSelectedTranscriptionModelId] = useState("base.en");
  const [transcriptionLanguage, setTranscriptionLanguage] = useState("auto");
  const [isDownloadingModel, setIsDownloadingModel] = useState(false);
  const [modelDownloadProgress, setModelDownloadProgress] = useState<CaptionProgress | null>(null);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcriptionProgress, setTranscriptionProgress] = useState<CaptionProgress | null>(null);
  const [transcriptionError, setTranscriptionError] = useState("");
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);

  useEffect(() => {
    if (!isTauri()) {
      setRuntimePlatform("web");
      return;
    }
    let active = true;
    void invoke<string>("get_runtime_platform")
      .then((platform) => { if (active) setRuntimePlatform(platform.toLowerCase()); })
      .catch(() => { if (active) setRuntimePlatform("desktop-unknown"); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const currentWindow = getCurrentWindow();

    void currentWindow.onCloseRequested((event) => {
      if (showHomeRef.current) {
        // The welcome screen's native X must terminate the whole desktop application.
        // Use the Rust AppHandle exit path rather than relying on WebView window destruction.
        event.preventDefault();
        void invoke("exit_application").catch((error) => {
          setMessage("Could not exit EasyVideoCut: " + String(error));
        });
        return;
      }

      // While editing, the first X returns to Recent Projects.
      event.preventDefault();
      setPlaying(false);
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => undefined);
      }
      setPreviewFullscreen(false);
      setShowHome(true);
    }).then((stopListening) => {
      if (disposed) stopListening();
      else unlisten = stopListening;
    }).catch((error) => {
      if (!disposed) setMessage("Could not prepare the window close action: " + String(error));
    });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(LIBRARY_VIEW_MODE_STORAGE_KEY, libraryViewMode);
    } catch {
      // Keep the current-session preference if storage is unavailable.
    }
  }, [libraryViewMode]);

  useEffect(() => {
    function syncPreviewFullscreen() {
      const active = document.fullscreenElement === previewPlayerRef.current;
      setPreviewFullscreen(active);
      setFullscreenControlsVisible(true);
      if (fullscreenControlsTimerRef.current !== null) {
        window.clearTimeout(fullscreenControlsTimerRef.current);
        fullscreenControlsTimerRef.current = null;
      }
      if (active) {
        fullscreenControlsTimerRef.current = window.setTimeout(
          () => setFullscreenControlsVisible(false),
          2200,
        );
      }
    }

    document.addEventListener("fullscreenchange", syncPreviewFullscreen);
    return () => {
      document.removeEventListener("fullscreenchange", syncPreviewFullscreen);
      if (fullscreenControlsTimerRef.current !== null) {
        window.clearTimeout(fullscreenControlsTimerRef.current);
        fullscreenControlsTimerRef.current = null;
      }
    };
  }, []);

  const duration = Math.max(
    getTimelineDuration(clips),
    captions.reduce((end, caption) => Math.max(end, caption.end), 0),
  );
  const clipsForTimelineLayout = clipResizePreview
    ? clips.map((clip) => clipResizePreview.clips.find((preview) => preview.id === clip.id) ?? clip)
    : clips;
  const captionEnd = captions.reduce((end, caption) => Math.max(end, caption.end), 0);
  const timelineCanvasDuration = Math.max(
    getTimelineCanvasDuration(clipsForTimelineLayout),
    captionEnd + 30,
    30,
  );
  const timelineCanvasWidth = timelineTimeToPixels(timelineCanvasDuration, timelinePixelsPerSecond);
  const rulerStepSeconds = Math.max(5, Math.ceil(80 / timelinePixelsPerSecond / 5) * 5);
  const rulerTicks = Array.from(
    { length: Math.ceil(timelineCanvasDuration / rulerStepSeconds) + 1 },
    (_, index) => index * rulerStepSeconds,
  );
  const selectedClip = clips.find((item) => item.id === selectedClipId) ?? null;
  const selectedCaption = captions.find((item) => item.id === selectedCaptionId) ?? null;
  const selectedCaptionStyle = selectedCaption ? getCaptionStyle(captionStyles, selectedCaption.styleId) : null;
  useEffect(() => {
    if (selectedCaptionStyle) setCaptionFontSizeInput(String(selectedCaptionStyle.fontSize));
  }, [selectedCaptionStyle?.id, selectedCaptionStyle?.fontSize]);
  const selectedCaptionCount = selectedCaptionIds.length || (selectedCaption ? 1 : 0);
  const selectedMedia = selectedClip ? media.find((item) => item.id === selectedClip.mediaId) ?? null : null;
  const selectedClipKind = selectedClip ? getTimelineClipKind(selectedClip, selectedMedia ?? undefined) : null;
  const selectedClipElapsed = selectedClip ? Math.max(0, Math.min(getClipDuration(selectedClip), playhead - selectedClip.timelineStart)) : 0;
  const baseSelectedCrop = selectedClip?.crop ?? DEFAULT_CROP_TRANSFORM;
  const crop = selectedClip ? {
    ...baseSelectedCrop,
    zoom: getClipKeyframedValue(selectedClip, "scale", selectedClipElapsed, baseSelectedCrop.zoom),
    positionX: getClipKeyframedValue(selectedClip, "positionX", selectedClipElapsed, baseSelectedCrop.positionX),
    positionY: getClipKeyframedValue(selectedClip, "positionY", selectedClipElapsed, baseSelectedCrop.positionY),
    rotation: getClipKeyframedValue(selectedClip, "rotation", selectedClipElapsed, baseSelectedCrop.rotation ?? 0),
  } : DEFAULT_CROP_TRANSFORM;
  const selectedOpacity = selectedClip
    ? getClipKeyframedValue(selectedClip, "opacity", selectedClipElapsed, selectedClip.opacity ?? 1)
    : 1;
  const selectedVolume = selectedClip
    ? getClipKeyframedValue(selectedClip, "volume", selectedClipElapsed, selectedClip.audioVolume ?? 100)
    : 100;
  const selectedOverlay = selectedClip ? {
    ...(selectedClip.overlay ?? DEFAULT_IMAGE_OVERLAY),
    scale: getClipKeyframedValue(selectedClip, "scale", selectedClipElapsed, selectedClip.overlay?.scale ?? DEFAULT_IMAGE_OVERLAY.scale),
    positionX: getClipKeyframedValue(selectedClip, "positionX", selectedClipElapsed, selectedClip.overlay?.positionX ?? DEFAULT_IMAGE_OVERLAY.positionX),
    positionY: getClipKeyframedValue(selectedClip, "positionY", selectedClipElapsed, selectedClip.overlay?.positionY ?? DEFAULT_IMAGE_OVERLAY.positionY),
  } : DEFAULT_IMAGE_OVERLAY;
  const [frameSizeInput, setFrameSizeInput] = useState(String(Math.round(crop.zoom * 100)));
  const selectedEffectTargetIds = selectedClipIds.length ? selectedClipIds : selectedClipId ? [selectedClipId] : [];
  const selectedEffectTargets = clips.filter((clip) => {
    if (!selectedEffectTargetIds.includes(clip.id)) return false;
    const source = media.find((item) => item.id === clip.mediaId);
    const track = tracks.find((item) => item.id === (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID));
    return source !== undefined && source.kind !== "audio" && track?.kind !== "audio";
  });
  const selectedClipEffects = selectedClip?.effects ?? [];
  const allSelectedVisualClipsMirrored = selectedEffectTargets.length > 0 && selectedEffectTargets.every((clip) =>
    normalizeCropTransform(clip.crop ?? DEFAULT_CROP_TRANSFORM).mirrorHorizontal === true,
  );
  const orderedTracks = useMemo(() => orderTracksForTimelineLayers(tracks), [tracks]);
  const timelineDisplayClipStates = useMemo<TimelineDisplayClip[]>(() => clips.map((clip) => {
    const resized = clipResizePreview?.clips.find((candidate) => candidate.id === clip.id) ?? clip;
    if (!clipDragPreview?.clipIds.includes(clip.id)) return resized;
    const previewTrackId = clipDragPreview.preserveTrackLayout
      ? clipDragPreview.sourceTrackIds?.[clip.id] ?? resized.trackId ?? DEFAULT_VIDEO_TRACK_ID
      : clipDragPreview.targetTrackId;
    return {
      ...resized,
      trackId: previewTrackId,
      timelineStart: clipDragPreview.timelineStarts[clip.id] ?? resized.timelineStart,
    };
  }), [clips, clipResizePreview, clipDragPreview]);
  const compoundClipGroups = useMemo(() => {
    const groups = new Map<string, TimelineDisplayClip[]>();
    for (const clip of timelineDisplayClipStates) {
      if (!clip.compoundId) continue;
      const group = groups.get(clip.compoundId) ?? [];
      group.push(clip);
      groups.set(clip.compoundId, group);
    }
    for (const group of groups.values()) {
      group.sort((a, b) => a.timelineStart - b.timelineStart || a.id.localeCompare(b.id));
    }
    return groups;
  }, [timelineDisplayClipStates]);
  const timelineTracks = useMemo(() => {
    const preview = clipDragPreview?.newTrack
      ? { sourceTrackId: clipDragPreview.sourceTrackId, insertBefore: clipDragPreview.insertBefore, newTrack: clipDragPreview.newTrack }
      : captionDragPreview?.newTrack
        ? { sourceTrackId: captionDragPreview.sourceTrackId, insertBefore: captionDragPreview.insertBefore, newTrack: captionDragPreview.newTrack }
        : null;
    if (!preview) return orderedTracks;
    const next = [...orderedTracks];
    const sourceIndex = next.findIndex((track) => track.id === preview.sourceTrackId);
    const insertAt = sourceIndex < 0 ? next.length : sourceIndex + (preview.insertBefore ? 0 : 1);
    next.splice(insertAt, 0, preview.newTrack);
    return orderTracksForTimelineLayers(next);
  }, [orderedTracks, clipDragPreview, captionDragPreview]);
  const activeClips = useMemo(() => clips
    .filter((clip) => playhead >= clip.timelineStart && playhead < getClipEnd(clip))
    .sort((a, b) => (orderedTracks.findIndex((track) => track.id === (a.trackId ?? DEFAULT_VIDEO_TRACK_ID)))
      - (orderedTracks.findIndex((track) => track.id === (b.trackId ?? DEFAULT_VIDEO_TRACK_ID)))),
  [clips, playhead, orderedTracks]);
  const visibleCaptionTrackIds = useMemo(
    () => new Set(tracks.filter((track) => track.visible !== false).map((track) => track.id)),
    [tracks],
  );
  const activeCaptionCues = getActiveCaptionCues(captions, playhead, visibleCaptionTrackIds);
  const transitionBlackOpacity = getTimelineTransitionBlackOpacity(transitionTimelinePreview ?? transitions, playhead);
  const activeLightLeakTransition = (transitionTimelinePreview ?? transitions).find((item) =>
    item.type === "light-leak" && playhead >= item.timelineStart &&
    playhead < item.timelineStart + item.durationSeconds
  ) ?? null;
  const lightLeakProgress = activeLightLeakTransition
    ? Math.max(0, Math.min(1, (playhead - activeLightLeakTransition.timelineStart) / activeLightLeakTransition.durationSeconds))
    : 0;
  const lightLeakWarmth = (activeLightLeakTransition?.warmth ?? 70) / 100;
  const lightLeakCentre = -25 + 125 * lightLeakProgress;
  const lightLeakOpacity = Math.sin(Math.PI * lightLeakProgress);
  const lightLeakAngle = 90;
  const lightLeakHotGreen = Math.round(255 * (0.92 * (1 - lightLeakWarmth) + 0.45 * lightLeakWarmth));
  const lightLeakHotBlue = Math.round(255 * (0.8 * (1 - lightLeakWarmth) + 0.12 * lightLeakWarmth));
  const lightLeakFringeRed = Math.round(255 * (1 - 0.05 * lightLeakWarmth));
  const lightLeakFringeGreen = Math.round(255 * (0.85 * (1 - lightLeakWarmth) + 0.18 * lightLeakWarmth));
  const lightLeakFringeBlue = Math.round(255 * (0.75 * (1 - lightLeakWarmth) + 0.08 * lightLeakWarmth));
  const lightLeakBackground = "linear-gradient(" + lightLeakAngle + "deg, " +
    "transparent " + (lightLeakCentre - 30) + "%, " +
    "rgba(" + lightLeakFringeRed + "," + lightLeakFringeGreen + "," + lightLeakFringeBlue + ",0.12) " + (lightLeakCentre - 18) + "%, " +
    "rgba(255," + lightLeakHotGreen + "," + lightLeakHotBlue + ",0.58) " + (lightLeakCentre - 7) + "%, " +
    "rgba(255,255,248,0.98) " + lightLeakCentre + "%, " +
    "rgba(255," + lightLeakHotGreen + "," + lightLeakHotBlue + ",0.68) " + (lightLeakCentre + 7) + "%, " +
    "rgba(" + lightLeakFringeRed + "," + lightLeakFringeGreen + "," + lightLeakFringeBlue + ",0.24) " + (lightLeakCentre + 20) + "%, " +
    "transparent " + (lightLeakCentre + 35) + "%), " +
    "linear-gradient(" + lightLeakAngle + "deg, transparent " + (lightLeakCentre - 5) + "%, rgba(255,250,232,0.46) " + lightLeakCentre + "%, transparent " + (lightLeakCentre + 8) + "%)";
  const activeVisualClips = activeClips.filter((clip) => {
    const item = media.find((candidate) => candidate.id === clip.mediaId);
    const track = tracks.find((candidate) => candidate.id === (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID));
    const clipKind = getTimelineClipKind(clip, item);
    return (clipKind === "video" || clipKind === "image") && track?.visible !== false;
  });
  const previewVisualClips = useMemo(() => {
    const activeTransitions = transitionTimelinePreview ?? transitions;
    const previewIds = new Set(activeVisualClips.map((clip) => clip.id));
    const activeVideoPlayerKeys = new Set(activeVisualClips
      .filter((clip) => getTimelineClipKind(clip, media.find((item) => item.id === clip.mediaId)) === "video")
      .map((clip) => getClipPreviewPlayerKey(clip, clips, activeTransitions)));

    // Prepare the next visual clip on each visible track before its edit point.
    // Continuous splits reuse the active player's key and need no second decoder.
    const upcomingByTrack = new Map<string, TimelineClip>();
    for (const clip of clips) {
      if (!isClipWithinPreviewPreloadWindow(clip, playhead, PREVIEW_CLIP_PRELOAD_SECONDS)) continue;
      const source = media.find((item) => item.id === clip.mediaId);
      const track = tracks.find((item) => item.id === (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID));
      const kind = getTimelineClipKind(clip, source);
      if (!source || (kind !== "video" && kind !== "image") || track?.visible === false) continue;
      if (kind === "video" && activeVideoPlayerKeys.has(getClipPreviewPlayerKey(clip, clips, activeTransitions))) continue;
      const trackId = clip.trackId ?? DEFAULT_VIDEO_TRACK_ID;
      const current = upcomingByTrack.get(trackId);
      if (!current || clip.timelineStart < current.timelineStart) upcomingByTrack.set(trackId, clip);
    }
    for (const clip of upcomingByTrack.values()) previewIds.add(clip.id);

    // Transition pairs need two live video elements before their cut starts.
    for (const transition of activeTransitions) {
      const preloadStart = transition.timelineStart - TRANSITION_PRELOAD_SECONDS;
      const end = transition.timelineStart + transition.durationSeconds;
      if (playhead < preloadStart || playhead >= end) continue;
      previewIds.add(transition.fromClipId);
      previewIds.add(transition.toClipId);
    }
    return clips
      .filter((clip) => previewIds.has(clip.id))
      .filter((clip) => {
        const source = media.find((item) => item.id === clip.mediaId);
        const track = tracks.find((item) => item.id === (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID));
        const kind = getTimelineClipKind(clip, source);
        return source && (kind === "video" || kind === "image") && track?.visible !== false;
      })
      .sort((a, b) =>
        orderedTracks.findIndex((track) => track.id === (a.trackId ?? DEFAULT_VIDEO_TRACK_ID)) -
        orderedTracks.findIndex((track) => track.id === (b.trackId ?? DEFAULT_VIDEO_TRACK_ID)) ||
        a.timelineStart - b.timelineStart
      );
  }, [activeVisualClips, clips, transitions, transitionTimelinePreview, media, orderedTracks, playhead, tracks]);
  const activeAudioClips = activeClips.filter((clip) => {
    const track = tracks.find((item) => item.id === (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID));
    const source = media.find((item) => item.id === clip.mediaId);
    return clip.audioEnabled !== false &&
      clip.audioMuted !== true &&
      source !== undefined &&
      getTimelineClipKind(clip, source) === "audio" &&
      track?.audioEnabled !== false;
  });

  useEffect(() => {
    for (const clip of clips) {
      const elapsed = Math.max(0, Math.min(getClipDuration(clip), playhead - clip.timelineStart));
      const animatedVolume = getClipKeyframedValue(clip, "volume", elapsed, clip.audioVolume ?? 100);
      const fadeGain = getClipAudioFadeGain(clip, elapsed);
      const volume = Math.max(0, Math.min(1, animatedVolume / 100)) * fadeGain;
      const video = videoRefs.current.get(clip.id);
      const audio = audioRefs.current.get(clip.id);
      if (video) video.volume = volume;
      if (audio) audio.volume = volume;
    }
  }, [clips, playhead]);

  useEffect(() => {
    if (!isTauri() || isAndroid) return;
    for (const source of media) {
      if (
        !source.path ||
        source.waveformPeaks !== undefined ||
        waveformRequestsRef.current.has(source.id) ||
        (source.kind !== "audio" && source.kind !== "video")
      ) continue;
      waveformRequestsRef.current.add(source.id);
      void invoke<AudioWaveformData>("get_audio_waveform", { path: source.path, bars: 960 })
        .then((waveform) => {
          if (!mediaRef.current.some((item) => item.id === source.id)) return;
          syncMedia(mediaRef.current.map((item) =>
            item.id === source.id
              ? { ...item, waveformPeaks: waveform.peaks, waveformPeakLevel: waveform.peakLevel }
              : item
          ));
        })
        .catch(() => {
          if (!mediaRef.current.some((item) => item.id === source.id)) return;
          syncMedia(mediaRef.current.map((item) =>
            item.id === source.id ? { ...item, waveformPeaks: [], waveformPeakLevel: 0 } : item
          ));
        });
    }
  }, [media, isAndroid]);

  const masterVideoClip = activeVisualClips.find((clip) =>
    getTimelineClipKind(clip, media.find((item) => item.id === clip.mediaId)) === "video",
  ) ?? null;
  const selectedPreviewClip = selectedClip
    ? activeClips.find((clip) => clip.id === selectedClip.id &&
      activeVisualClips.some((item) => item.id === clip.id) &&
      tracks.find((track) => track.id === (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID))?.visible !== false) ?? null
    : null;
  const selectedPreviewElapsed = selectedPreviewClip
    ? Math.max(0, Math.min(getClipDuration(selectedPreviewClip), playhead - selectedPreviewClip.timelineStart))
    : 0;
  const selectedPreviewBaseCrop = selectedPreviewClip
    ? (previewTransformDraft?.clipId === selectedPreviewClip.id ? previewTransformDraft.crop : selectedPreviewClip.crop ?? DEFAULT_CROP_TRANSFORM)
    : DEFAULT_CROP_TRANSFORM;
  const selectedPreviewCrop = selectedPreviewClip ? {
    ...selectedPreviewBaseCrop,
    zoom: getClipKeyframedValue(selectedPreviewClip, "scale", selectedPreviewElapsed, selectedPreviewBaseCrop.zoom),
    positionX: getClipKeyframedValue(selectedPreviewClip, "positionX", selectedPreviewElapsed, selectedPreviewBaseCrop.positionX),
    positionY: getClipKeyframedValue(selectedPreviewClip, "positionY", selectedPreviewElapsed, selectedPreviewBaseCrop.positionY),
    rotation: getClipKeyframedValue(selectedPreviewClip, "rotation", selectedPreviewElapsed, selectedPreviewBaseCrop.rotation ?? 0),
  } : DEFAULT_CROP_TRANSFORM;
  const selectedPreviewBaseOverlay = selectedPreviewClip
    ? (previewTransformDraft?.clipId === selectedPreviewClip.id ? previewTransformDraft.overlay : selectedPreviewClip.overlay ?? DEFAULT_IMAGE_OVERLAY)
    : DEFAULT_IMAGE_OVERLAY;
  const selectedPreviewOverlay = selectedPreviewClip ? {
    ...selectedPreviewBaseOverlay,
    scale: getClipKeyframedValue(selectedPreviewClip, "scale", selectedPreviewElapsed, selectedPreviewBaseOverlay.scale),
    positionX: getClipKeyframedValue(selectedPreviewClip, "positionX", selectedPreviewElapsed, selectedPreviewBaseOverlay.positionX),
    positionY: getClipKeyframedValue(selectedPreviewClip, "positionY", selectedPreviewElapsed, selectedPreviewBaseOverlay.positionY),
  } : DEFAULT_IMAGE_OVERLAY;
  const selectedImagePosition = getImageOverlayPositionPercent(selectedPreviewOverlay);

  useEffect(() => {
    setFrameSizeInput(String(Math.round(crop.zoom * 100)));
  }, [selectedClipId, crop.zoom]);

  function resizeTimelineFromPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    timelineResizeRef.current = {
      startY: event.clientY,
      startHeight: timelinePanelHeight,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function resizeTimelineFromPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = timelineResizeRef.current;
    if (!drag) return;
    const maxHeight = Math.max(190, window.innerHeight - (window.innerHeight <= 700 ? 78 : 88) - 34 - 8 - 230);
    const nextHeight = Math.max(180, Math.min(maxHeight, drag.startHeight + drag.startY - event.clientY));
    setTimelinePanelHeight(nextHeight);
  }

  function finishTimelineResize(event: ReactPointerEvent<HTMLDivElement>) {
    timelineResizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function handleTimelineResizeKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 60 : 24;
    const maxHeight = Math.max(190, window.innerHeight - (window.innerHeight <= 700 ? 78 : 88) - 34 - 8 - 230);
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setTimelinePanelHeight((height) => Math.min(maxHeight, height + step));
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setTimelinePanelHeight((height) => Math.max(180, height - step));
    } else if (event.key === "Home") {
      event.preventDefault();
      setTimelinePanelHeight(180);
    } else if (event.key === "End") {
      event.preventDefault();
      setTimelinePanelHeight(maxHeight);
    }
  }

  function beginPanelResize(panel: "media" | "inspector", event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    const panelElement = panel === "media"
      ? event.currentTarget.previousElementSibling
      : event.currentTarget.nextElementSibling;
    const startWidth = panelElement instanceof HTMLElement ? panelElement.getBoundingClientRect().width
      : panel === "media" ? mediaPanelWidth : inspectorPanelWidth;
    panelResizeRef.current = { panel, startX: event.clientX, startWidth };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function movePanelResize(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = panelResizeRef.current;
    const workspaceWidth = workspaceRef.current?.getBoundingClientRect().width ?? window.innerWidth;
    if (!drag) return;
    const delta = event.clientX - drag.startX;
    const maximum = Math.max(
      drag.panel === "media" ? 155 : 170,
      Math.min(drag.panel === "media" ? 480 : 420, workspaceWidth * (drag.panel === "media" ? 0.36 : 0.28)),
    );
    const nextWidth = Math.max(
      drag.panel === "media" ? 155 : 170,
      Math.min(maximum, drag.startWidth + (drag.panel === "media" ? delta : -delta)),
    );
    if (drag.panel === "media") setMediaPanelWidth(nextWidth);
    else setInspectorPanelWidth(nextWidth);
  }

  function finishPanelResize(event: ReactPointerEvent<HTMLDivElement>) {
    panelResizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function handlePanelResizeKeyDown(panel: "media" | "inspector", event: ReactKeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 40 : 16;
    const workspaceWidth = workspaceRef.current?.getBoundingClientRect().width ?? window.innerWidth;
    const maximum = Math.max(
      panel === "media" ? 155 : 170,
      Math.min(panel === "media" ? 480 : 420, workspaceWidth * (panel === "media" ? 0.36 : 0.28)),
    );
    const update = (current: number, change: number) => Math.max(panel === "media" ? 155 : 170, Math.min(maximum, current + change));
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const direction = event.key === "ArrowRight" ? 1 : -1;
      const panelDirection = panel === "media" ? direction : -direction;
      if (panel === "media") setMediaPanelWidth((width) => update(width, panelDirection * step));
      else setInspectorPanelWidth((width) => update(width, panelDirection * step));
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const width = event.key === "Home" ? (panel === "media" ? 155 : 170) : maximum;
      if (panel === "media") setMediaPanelWidth(width);
      else setInspectorPanelWidth(width);
    }
  }

  function syncMedia(next: MediaItem[]) {
    mediaRef.current = next;
    setMedia(next);
  }
  function syncTracks(next: ProjectTrack[]) {
    const ordered = orderTracksForTimelineLayers(next);
    tracksRef.current = ordered;
    setTracks(ordered);
  }
  function toggleTrackVisibility(trackId: string) {
    const track = tracksRef.current.find((item) => item.id === trackId);
    if (!track) return;
    const visible = track.visible === false;
    syncTracks(tracksRef.current.map((item) => item.id === trackId ? { ...item, visible } : item));
    setMessage(visible ? track.name + " is visible." : track.name + " is hidden.");
  }
  function toggleTrackAudio(trackId: string) {
    const track = tracksRef.current.find((item) => item.id === trackId);
    if (!track) return;
    const audioEnabled = track.audioEnabled === false;
    syncTracks(tracksRef.current.map((item) => item.id === trackId ? { ...item, audioEnabled } : item));
    setMessage(audioEnabled ? track.name + " audio enabled." : track.name + " audio muted.");
  }
  function trackPrefix(kind: TrackKind): string {
    return kind === "video" ? "Video"
      : kind === "overlay" ? "Images"
        : kind === "audio" ? "Audio"
          : kind === "caption" ? "Captions" : "Track";
  }
  function createTrack(kind: TrackKind, namePrefix?: string): ProjectTrack {
    const prefix = namePrefix ?? trackPrefix(kind);
    let number = 1;
    while (tracksRef.current.some((track) => track.name === `${prefix} ${number}`)) number += 1;
    return {
      id: makeId(),
      name: `${prefix} ${number}`,
      kind,
      visible: true,
      audioEnabled: true,
    };
  }
  function isTrackEmpty(trackId: string): boolean {
    return !clipsRef.current.some((clip) => (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID) === trackId)
      && !captionsRef.current.some((caption) => caption.trackId === trackId);
  }
  function canDropOnTrack(track: ProjectTrack, kind: TrackKind): boolean {
    return track.kind === kind || (track.kind === "general" && isTrackEmpty(track.id));
  }
  function claimTrackKind(trackId: string, kind: TrackKind): boolean {
    const track = tracksRef.current.find((item) => item.id === trackId);
    if (!track) return false;
    if (track.kind === kind) return true;
    if (track.kind !== "general" || !isTrackEmpty(trackId)) return false;
    const prefix = trackPrefix(kind);
    let number = 1;
    while (tracksRef.current.some((item) => item.id !== trackId && item.name === `${prefix} ${number}`)) number += 1;
    syncTracks(tracksRef.current.map((item) => item.id === trackId
      ? { ...item, name: `${prefix} ${number}`, kind }
      : item));
    return true;
  }
  function trackKindForMedia(kind: MediaKind): TrackKind {
    return kind === "image" ? "overlay" : kind === "audio" ? "audio" : "video";
  }
  function getTimelineClipKind(clip: TimelineClip, source?: MediaItem): MediaKind {
    const track = tracksRef.current.find((item) => item.id === (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID));
    if (track?.kind === "audio") return "audio";
    if (track?.kind === "overlay") return "image";
    if (track?.kind === "video") return "video";
    return source?.kind ?? "video";
  }
  function trackKindForClip(clip: TimelineClip, source?: MediaItem): TrackKind {
    return trackKindForMedia(getTimelineClipKind(clip, source));
  }
  function getOrCreateTrack(kind: TrackKind): ProjectTrack {
    const existing = tracksRef.current.find((track) =>
      track.kind === kind && !(kind === "audio" && track.name.startsWith("Extracted Audio ")),
    );
    if (existing) return existing;
    const general = tracksRef.current.find((track) => track.kind === "general" && isTrackEmpty(track.id));
    if (general) {
      claimTrackKind(general.id, kind);
      return tracksRef.current.find((track) => track.id === general.id) ?? general;
    }
    const created = createTrack(kind);
    syncTracks([...tracksRef.current, created]);
    return created;
  }
  function deleteMediaSource(mediaId: string) {
    const source = mediaRef.current.find((item) => item.id === mediaId);
    if (!source) return;
    const sourceClips = clipsRef.current.filter((clip) => clip.mediaId === mediaId);
    if (sourceClips.length && !window.confirm(
      `Remove "${source.fileName}" from the Media Library and delete its ${sourceClips.length} timeline clip(s)? The original file on your device will not be deleted.`,
    )) return;

    const removedClipIds = new Set(sourceClips.map((clip) => clip.id));
    for (const clipId of removedClipIds) {
      videoRefs.current.get(clipId)?.pause();
      audioRefs.current.get(clipId)?.pause();
      videoRefs.current.delete(clipId);
      audioRefs.current.delete(clipId);
    }
    const nextClips = clipsRef.current.filter((clip) => clip.mediaId !== mediaId);
    const nextTracks = pruneEmptyTracks(tracksRef.current, nextClips);
    syncMedia(mediaRef.current.filter((item) => item.id !== mediaId));
    syncTracks(nextTracks);
    resetClips(nextClips);
    const remainingSelectedClipIds = selectedClipIds.filter((id) => !removedClipIds.has(id));
    setSelectedClipIds(remainingSelectedClipIds);
    if (selectedClipId && removedClipIds.has(selectedClipId)) {
      setSelectedClipId(remainingSelectedClipIds.at(-1) ?? nextClips[0]?.id ?? null);
    }
    setPlayhead(Math.min(playhead, getTimelineDuration(nextClips)));
    if (source.url.startsWith("blob:")) URL.revokeObjectURL(source.url);
    if (sourceClips.length) setPlaying(false);
    setMessage(`Removed ${source.fileName} from the Media Library. The original file was kept.`);
  }

  function deleteTrack(trackId: string) {
    const track = tracksRef.current.find((item) => item.id === trackId);
    if (!track) return;
    const trackClips = clipsRef.current.filter((clip) => (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID) === trackId);
    const trackCaptions = captionsRef.current.filter((caption) => caption.trackId === trackId);
    const itemCount = trackClips.length + trackCaptions.length;
    if (itemCount && !window.confirm(`Delete ${track.name} and its ${itemCount} item(s)? Source files will remain in the Media Library.`)) return;
    const nextClips = clipsRef.current.filter((clip) => (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID) !== trackId);
    const nextCaptions = captionsRef.current.filter((caption) => caption.trackId !== trackId);
    const nextTracks = pruneEmptyTracks(
      tracksRef.current.filter((item) => item.id !== trackId),
      nextClips,
      nextCaptions,
    );
    syncTracks(nextTracks);
    if (trackClips.length) resetClips(nextClips);
    if (trackCaptions.length) syncCaptions(nextCaptions);
    const remainingClipIds = selectedClipIds.filter((id) => !trackClips.some((clip) => clip.id === id));
    const remainingCaptionIds = selectedCaptionIds.filter((id) => !trackCaptions.some((caption) => caption.id === id));
    setSelectedClipIds(remainingClipIds);
    setSelectedCaptionIds(remainingCaptionIds);
    if (selectedClipId && trackClips.some((clip) => clip.id === selectedClipId)) {
      setSelectedClipId(remainingClipIds.at(-1) ?? nextClips[0]?.id ?? null);
    }
    if (selectedCaptionId && trackCaptions.some((caption) => caption.id === selectedCaptionId)) {
      setSelectedCaptionId(remainingCaptionIds.at(-1) ?? null);
    }
    setPlayhead(Math.min(playhead, Math.max(
      getTimelineDuration(nextClips),
      nextCaptions.reduce((end, caption) => Math.max(end, caption.end), 0),
    )));
    setMessage(`${track.name} deleted.`);
  }
  function syncClips(next: TimelineClip[]) {
    const compoundCounts = new Map<string, number>();
    for (const clip of next) {
      if (clip.compoundId) compoundCounts.set(clip.compoundId, (compoundCounts.get(clip.compoundId) ?? 0) + 1);
    }
    const withoutSingletonGroups = next.map((clip) => {
      if (!clip.compoundId || (compoundCounts.get(clip.compoundId) ?? 0) > 1) return clip;
      const copy = { ...clip };
      delete copy.compoundId;
      return copy;
    });
    const normalized = withoutSingletonGroups.map((clip) => {
      if (!clip.transitionOut) return clip;
      const copy = { ...clip };
      delete copy.transitionOut;
      return copy;
    });
    clipsRef.current = normalized;
    setClips(normalized);
    syncTransitions(transitionsRef.current);
  }
  function syncTransitions(next: TimelineTransition[]) {
    const normalized = normalizeTimelineTransitions(next, clipsRef.current);
    transitionsRef.current = normalized;
    setTransitions(normalized);
  }
  function syncCaptions(next: CaptionCue[]) {
    captionsRef.current = next;
    setCaptions(next);
  }
  function ensureCaptionTrack(): ProjectTrack {
    return getOrCreateTrack("caption");
  }
  function isolateCaptionStylesForSelection(captionIds: readonly string[]) {
    const selectedIds = new Set(captionIds);
    if (!selectedIds.size) return;
    const selectedCues = captionsRef.current.filter((caption) => selectedIds.has(caption.id));
    const outsideStyleIds = new Set(captionsRef.current
      .filter((caption) => !selectedIds.has(caption.id))
      .map((caption) => caption.styleId));
    const replacements = new Map<string, string>();
    const addedStyles: CaptionStyle[] = [];
    for (const caption of selectedCues) {
      if (!outsideStyleIds.has(caption.styleId) || replacements.has(caption.styleId)) continue;
      const source = getCaptionStyle(captionStyles, caption.styleId);
      const id = `custom-${makeId()}`;
      replacements.set(caption.styleId, id);
      addedStyles.push({ ...source, id, name: `${source.name} (Selected)` });
    }
    if (replacements.size) {
      setCaptionStyles((styles) => [...styles, ...addedStyles]);
      const nextCaptions = captionsRef.current.map((caption) => {
        const replacement = selectedIds.has(caption.id) ? replacements.get(caption.styleId) : undefined;
        return replacement ? { ...caption, styleId: replacement } : caption;
      });
      syncCaptions(nextCaptions);
    }
    const primary = selectedCues.find((caption) => caption.id === selectedCaptionId)
      ?? selectedCues[0];
    if (primary) setDefaultCaptionStyleId(replacements.get(primary.styleId) ?? primary.styleId);
  }
  function addCaptionAtPlayhead() {
    const track = ensureCaptionTrack();
    const cue = {
      ...createCaptionCue(track.id, playhead, ""),
      styleId: defaultCaptionStyleId,
    };
    commitCaptions([...captionsRef.current, cue]);
    setSelectedCaptionId(cue.id);
    setSelectedCaptionIds([cue.id]);
    setWorkspaceTab("captions");
    setCaptionSection("captions");
    setMessage("Caption added. Edit its text and timing in the Inspector.");
  }
  function selectCaption(caption: CaptionCue, additive = false) {
    let nextIds: string[];
    if (additive) {
      nextIds = selectedCaptionIds.includes(caption.id)
        ? selectedCaptionIds.filter((id) => id !== caption.id)
        : [...selectedCaptionIds, caption.id];
    } else {
      nextIds = [caption.id];
    }
    const primaryId = nextIds.includes(caption.id) ? caption.id : nextIds[nextIds.length - 1] ?? null;
    setSelectedCaptionIds(nextIds);
    setSelectedCaptionId(primaryId);
    setTransformTab("resize");
    setCropSelectionRect(null);
    setPreviewTransformDraft(null);
    if (!additive) {
      setSelectedClipId(null);
      setSelectedClipIds([]);
    }
    if (styleEditingScope === "selected" && nextIds.length) {
      isolateCaptionStylesForSelection(nextIds);
    } else if (primaryId) {
      const primaryCue = captionsRef.current.find((item) => item.id === primaryId);
      if (primaryCue) setDefaultCaptionStyleId(primaryCue.styleId);
    }
    setWorkspaceTab("captions");
    setCaptionSection("captions");
  }
  function setCaptionStyleScope(scope: "all" | "selected") {
    if (scope === "selected") {
      const ids = selectedCaptionIds.length ? selectedCaptionIds : selectedCaptionId ? [selectedCaptionId] : [];
      if (!ids.length) {
        setMessage("Select one or more subtitles on the timeline first.");
        return;
      }
      isolateCaptionStylesForSelection(ids);
    }
    setStyleEditingScope(scope);
  }
  function updateCaption(captionId: string, patch: Partial<CaptionCue>) {
    syncCaptions(captionsRef.current.map((caption) => {
      if (caption.id !== captionId) return caption;
      const next = { ...caption, ...patch };
      if (next.end <= next.start) {
        if (patch.start !== undefined) next.end = next.start + 0.1;
        else next.start = Math.max(0, next.end - 0.1);
      }
      return next;
    }));
  }
  function deleteSelectedCaption() {
    const ids = new Set(selectedCaptionIds.length ? selectedCaptionIds : selectedCaptionId ? [selectedCaptionId] : []);
    if (!ids.size) return;
    const next = captionsRef.current.filter((caption) => !ids.has(caption.id));
    commitCaptions(next);
    setSelectedCaptionId(null);
    setSelectedCaptionIds([]);
    setMessage(`${ids.size} subtitle${ids.size === 1 ? "" : "s"} deleted.`);
  }
  function chooseCaptionStyle(styleId: string) {
    setDefaultCaptionStyleId(styleId);
    // An explicit multi-selection takes priority so a preset is applied to every
    // selected subtitle, even when the style editor is in its default "all" mode.
    const selectedIds = selectedCaptionIds.length
      ? selectedCaptionIds
      : selectedCaptionId ? [selectedCaptionId] : [];
    const ids = new Set(
      selectedIds.length
        ? selectedIds
        : styleEditingScope === "all"
          ? captionsRef.current.map((caption) => caption.id)
          : [],
    );
    if (ids.size) {
      commitCaptions(captionsRef.current.map((caption) => ids.has(caption.id) ? { ...caption, styleId } : caption));
    }
  }
  function updateCaptionStyle(styleId: string, patch: Partial<CaptionStyle>) {
    const targetStyleIds = styleEditingScope === "selected"
      ? new Set(captionsRef.current
        .filter((caption) => selectedCaptionIds.includes(caption.id) || (!selectedCaptionIds.length && caption.id === selectedCaptionId))
        .map((caption) => caption.styleId))
      : new Set(captionStyles.map((style) => style.id));
    if (!targetStyleIds.size) targetStyleIds.add(styleId);
    setCaptionStyles((styles) => styles.map((style) =>
      targetStyleIds.has(style.id) ? { ...style, ...patch } : style,
    ));
  }
  function createCaptionStyle() {
    const base = getCaptionStyle(captionStyles, defaultCaptionStyleId);
    const nextNumber = captionStyles.filter((style) => style.id.startsWith("custom-")).length + 1;
    const customStyle: CaptionStyle = {
      ...base,
      id: `custom-${makeId()}`,
      name: `My Style ${nextNumber}`,
    };
    setCaptionStyles((styles) => [...styles, customStyle]);
    setDefaultCaptionStyleId(customStyle.id);
    setCaptionSection("styles");
    setMessage(`${customStyle.name} created. Customize it in the Styles panel.`);
  }
  function renameCaptionStyle(styleId: string, name: string) {
    const safeName = name.slice(0, 40);
    setCaptionStyles((styles) => styles.map((style) =>
      style.id === styleId ? { ...style, name: safeName } : style,
    ));
  }
  function deleteCaptionStyle(styleId: string) {
    const style = captionStyles.find((item) => item.id === styleId);
    if (!style || !style.id.startsWith("custom-")) return;
    const replacement = CAPTION_STYLE_PRESETS.find((item) => item.id === DEFAULT_CAPTION_STYLE_ID) ?? CAPTION_STYLE_PRESETS[0];
    setCaptionStyles((styles) => styles.filter((item) => item.id !== styleId));
    syncCaptions(captionsRef.current.map((caption) =>
      caption.styleId === styleId ? { ...caption, styleId: replacement.id } : caption,
    ));
    if (defaultCaptionStyleId === styleId) setDefaultCaptionStyleId(replacement.id);
    setMessage(`${style.name} deleted. Existing captions were switched to ${replacement.name}.`);
  }
  function syncHistoryState() {
    setHistoryState({
      canUndo: undoStackRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
    });
  }
  function pushTimelineHistory() {
    undoStackRef.current = [...undoStackRef.current, {
      clips: clipsRef.current, transitions: transitionsRef.current,
      captions: captionsRef.current, captionStyles,
    }].slice(-50);
    redoStackRef.current = [];
  }
  function commitClips(next: TimelineClip[]) {
    pushTimelineHistory();
    const compactTracks = pruneEmptyTracks(tracksRef.current, next, captionsRef.current);
    if (compactTracks.length !== tracksRef.current.length) syncTracks(compactTracks);
    syncClips(next);
    syncHistoryState();
  }
  function commitTransitions(next: TimelineTransition[]) {
    pushTimelineHistory();
    syncTransitions(next);
    syncHistoryState();
  }
  function commitCaptions(next: CaptionCue[]) {
    pushTimelineHistory();
    const compactTracks = pruneEmptyTracks(tracksRef.current, clipsRef.current, next);
    if (compactTracks.length !== tracksRef.current.length) syncTracks(compactTracks);
    syncCaptions(next);
    syncHistoryState();
  }
  function commitTimelineItems(nextClips: TimelineClip[], nextCaptions: CaptionCue[]) {
    pushTimelineHistory();
    const compactTracks = pruneEmptyTracks(tracksRef.current, nextClips, nextCaptions);
    if (compactTracks.length !== tracksRef.current.length) syncTracks(compactTracks);
    syncClips(nextClips);
    syncCaptions(nextCaptions);
    syncHistoryState();
  }
  function resetClips(next: TimelineClip[]) {
    undoStackRef.current = [];
    redoStackRef.current = [];
    syncClips(next);
    syncHistoryState();
  }
  function resetProjectState(
    nextMedia: MediaItem[],
    nextClips: TimelineClip[],
    nextTransitions: TimelineTransition[],
    nextTracks: ProjectTrack[],
    nextCaptions: CaptionCue[] = [],
  ) {
    syncMedia(nextMedia);
    resetClips(nextClips);
    syncTransitions(nextTransitions);
    syncCaptions(nextCaptions);
    syncTracks(nextTracks);
    setSelectedClipId(nextClips[0]?.id ?? null);
    setSelectedClipIds([]);
    setSelectedCaptionId(null);
    setSelectedCaptionIds([]);
    setSelectedTransitionId(null);
    setTransitionTimelinePreview(null);
    setPlayhead(0);
    setPlaying(false);
  }

  async function addMediaSource(fileName: string, url: string, path: string | null, kind: MediaKind, restoredId?: string) {
    try {
      const item = await probeMedia(fileName, url, path, kind, restoredId);
      syncMedia([...mediaRef.current, item]);
      if (kind === "video" && item.path) {
        enqueueAutomaticMediaProxy(item.id);
      }

      if (kind === "video") {
        void createMediaThumbnailStrip(item).then((thumbnailUrls) => {
          if (!thumbnailUrls.length || !mediaRef.current.some((source) => source.id === item.id)) return;
          syncMedia(mediaRef.current.map((source) => source.id === item.id
            ? { ...source, thumbnailUrls, thumbnailUrl: thumbnailUrls[0] }
            : source));
        });
      }

      if (kind === "video" && mediaRef.current.filter((source) => source.kind === "video").length === 1) {
        const supported = isSupportedOriginalResolution(item.width, item.height);
        setExportSettings((current) => ({
          ...current,
          resolution: supported ? "original" : "1080p",
        }));
      }

      setMessage(`${fileName} imported to the Media Library. Select it to add it to the timeline.`);
    } catch (error) {
      if (url.startsWith("blob:")) URL.revokeObjectURL(url);
      setMessage(error instanceof Error ? error.message : "Could not import this media file.");
    }
  }

  async function createMediaProxy(mediaId: string, scale: 0.5 | 0.25): Promise<boolean> {
    const source = mediaRef.current.find((item) => item.id === mediaId);
    if (!source || source.kind !== "video" || source.proxyUrl || !source.path) return false;
    if (!isTauri() || isAndroid) return false;

    try {
      const proxyPath = await invoke<string>("generate_media_proxy", {
        path: source.path,
        scale,
      });
      if (!mediaRef.current.some((item) => item.id === mediaId)) return false;
      const proxyUrl = convertFileSrc(proxyPath);
      syncMedia(mediaRef.current.map((item) => item.id === mediaId
        ? { ...item, proxyPath, proxyUrl, proxyScale: scale }
        : item));
      return true;
    } catch (error) {
      setMessage("Could not prepare a lighter preview for " + source.fileName + ". The original video will remain in use. " + String(error));
      return false;
    }
  }

  function enqueueAutomaticMediaProxy(mediaId: string) {
    if (!isTauri() || isAndroid) return;
    const source = mediaRef.current.find((item) => item.id === mediaId);
    if (!source || source.kind !== "video" || !source.path || source.proxyUrl) return;

    const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    const deviceProfile = {
      logicalCores: navigator.hardwareConcurrency || 4,
      memoryGiB: Number.isFinite(deviceMemory) ? deviceMemory : undefined,
    };
    if (!shouldGenerateAutomaticProxy(source.width, source.height, deviceProfile)) return;
    if (automaticProxyQueuedIdsRef.current.has(mediaId)) return;

    automaticProxyQueuedIdsRef.current.add(mediaId);
    automaticProxyQueueRef.current.push(mediaId);
    void processAutomaticProxyQueue();
  }

  async function processAutomaticProxyQueue() {
    if (!isTauri() || isAndroid || exportingRef.current || automaticProxyQueueRunningRef.current) return;
    automaticProxyQueueRunningRef.current = true;
    try {
      while (!exportingRef.current && automaticProxyQueueRef.current.length > 0) {
        const mediaId = automaticProxyQueueRef.current.shift();
        if (!mediaId) continue;
        automaticProxyQueuedIdsRef.current.delete(mediaId);
        const source = mediaRef.current.find((item) => item.id === mediaId);
        if (!source || source.kind !== "video" || !source.path || source.proxyUrl) continue;
        await createMediaProxy(mediaId, automaticProxyScale(source.width, source.height));
      }
    } finally {
      automaticProxyQueueRunningRef.current = false;
      // The queue resumes after export; only one proxy is ever encoded at a time.
      if (!exportingRef.current && automaticProxyQueueRef.current.length > 0) {
        void processAutomaticProxyQueue();
      }
    }
  }

  function addExistingMediaToTimeline(item: MediaItem) {
    const kind = trackKindForMedia(item.kind ?? "video");
    const track = getOrCreateTrack(kind);
    const timelineStart = getTrackDuration(clipsRef.current, track.id);
    const clip: TimelineClip = {
      id: makeId(),
      mediaId: item.id,
      trackId: track.id,
      sourceStart: 0,
      sourceEnd: item.kind === "image" ? 5 : item.durationSeconds,
      timelineStart,
      crop: DEFAULT_CROP_TRANSFORM,
      overlay: item.kind === "image" ? { ...DEFAULT_IMAGE_OVERLAY } : undefined,
    };
    commitClips([...clipsRef.current, clip]);
    setSelectedClipId(clip.id);
    setSelectedTransitionId(null);
    setSelectedClipIds([clip.id]);
    setPlayhead(timelineStart);
    setMessage(`Added another ${item.kind} clip from ${item.fileName} to ${track.name}.`);
  }

  async function importBrowserFiles(files: FileList | null) {
    if (!files) return;
    for (const file of Array.from(files)) {
      const kind = mediaKindFromFile(file);
      if (!kind) {
        setMessage(`Unsupported media type: ${file.name}`);
        continue;
      }
      await addMediaSource(file.name, URL.createObjectURL(file), null, kind);
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (isAndroid) setMobilePanelOpen(false);
  }

  async function chooseMedia() {
    if (isAndroid) {
      fileInputRef.current?.click();
      return;
    }
    if (!isTauri()) {
      fileInputRef.current?.click();
      return;
    }
    try {
      const selected = await open({
        multiple: true,
        directory: false,
        filters: [
          { name: "Media files", extensions: ["mp4", "mov", "m4v", "mkv", "webm", "avi", "png", "jpg", "jpeg", "webp", "bmp", "mp3", "wav", "aac", "m4a", "ogg", "flac"] },
        ],
      });
      if (!selected) return;
      const paths = Array.isArray(selected) ? selected : [selected];
      for (const path of paths) {
        const name = path.split(/[\\/]/).pop() || path;
        await addMediaSource(name, convertFileSrc(path), path, mediaKindFromName(name));
      }
    } catch (error) {
      setMessage("Could not open the media picker: " + String(error));
    }
  }

  function updateClipAnimatedProperty(clipId: string, property: KeyframeProperty, value: number) {
    const clip = clipsRef.current.find((item) => item.id === clipId);
    if (!clip) return;
    const source = mediaRef.current.find((item) => item.id === clip.mediaId);
    const kind = source ? getTimelineClipKind(clip, source) : "video";
    const elapsed = Math.max(0, Math.min(getClipDuration(clip), playhead - clip.timelineStart));
    const hasAnimation = clip.keyframes?.some((item) => item.property === property) ?? false;
    let next = clip;
    if (hasAnimation) {
      next = upsertClipKeyframe(clip, property, elapsed, value, makeId());
    } else if (property === "opacity") {
      next = { ...clip, opacity: Math.max(0, Math.min(1, value)) };
    } else if (property === "volume") {
      next = { ...clip, audioVolume: Math.max(0, Math.min(200, value)) };
    } else if (kind === "image" && (property === "positionX" || property === "positionY" || property === "scale")) {
      const overlay = { ...(clip.overlay ?? DEFAULT_IMAGE_OVERLAY) };
      if (property === "positionX") overlay.positionX = Math.max(0, Math.min(100, value));
      else if (property === "positionY") overlay.positionY = Math.max(0, Math.min(100, value));
      else overlay.scale = Math.max(MIN_IMAGE_OVERLAY_SCALE, Math.min(MAX_IMAGE_OVERLAY_SCALE, value));
      next = { ...clip, overlay };
    } else if (property === "scale" || property === "positionX" || property === "positionY" || property === "rotation") {
      const cropValue = normalizeCropTransform(clip.crop ?? DEFAULT_CROP_TRANSFORM);
      const patch: Partial<CropTransform> = property === "scale"
        ? { zoom: Math.max(0.25, Math.min(10, value)), fitMode: value > 1 ? "fill" : "fit" }
        : property === "positionX" ? { positionX: Math.max(0, Math.min(100, value)) }
          : property === "positionY" ? { positionY: Math.max(0, Math.min(100, value)) }
            : { rotation: ((value % 360) + 360) % 360 };
      next = { ...clip, crop: normalizeCropTransform({ ...cropValue, ...patch }) };
    }
    commitClips(clipsRef.current.map((item) => item.id === clipId ? next : item));
  }

  function toggleClipKeyframe(property: KeyframeProperty) {
    if (!selectedClip) return;
    const time = selectedClipElapsed;
    const existing = selectedClip.keyframes?.find((item) =>
      item.property === property && Math.abs(item.time - time) < 0.02
    );
    const currentValue = property === "scale"
      ? (selectedClipKind === "image" ? selectedOverlay.scale : crop.zoom)
      : property === "positionX"
        ? (selectedClipKind === "image" ? selectedOverlay.positionX : crop.positionX)
        : property === "positionY"
          ? (selectedClipKind === "image" ? selectedOverlay.positionY : crop.positionY)
          : property === "rotation"
            ? crop.rotation ?? 0
            : property === "opacity" ? selectedOpacity : selectedVolume;
    const next = existing
      ? removeClipKeyframe(selectedClip, property, existing.time)
      : upsertClipKeyframe(
          selectedClip,
          property,
          time,
          getClipKeyframedValue(selectedClip, property, time, currentValue),
          makeId(),
        );
    commitClips(clipsRef.current.map((item) => item.id === selectedClip.id ? next : item));
  }

  function renderKeyframeButton(property: KeyframeProperty, label: string) {
    if (!selectedClip) return null;
    const atCurrentTime = selectedClip.keyframes?.some((item) =>
      item.property === property && Math.abs(item.time - selectedClipElapsed) < 0.02
    ) ?? false;
    return <button
      type="button"
      className={`keyframe-diamond ${atCurrentTime ? "active" : ""}`}
      onClick={() => toggleClipKeyframe(property)}
      title={atCurrentTime ? `Remove ${label} keyframe at ${formatTime(selectedClipElapsed)}` : `Add ${label} keyframe at ${formatTime(selectedClipElapsed)}`}
      aria-label={atCurrentTime ? `Remove keyframe for ${label}` : `Add keyframe for ${label}`}
      aria-pressed={atCurrentTime}
    >◇</button>;
  }

  function updateCrop(patch: Partial<CropTransform>) {
    if (!selectedClip) return;
    if (patch.zoom !== undefined) updateClipAnimatedProperty(selectedClip.id, "scale", patch.zoom);
    if (patch.positionX !== undefined) updateClipAnimatedProperty(selectedClip.id, "positionX", patch.positionX);
    if (patch.positionY !== undefined) updateClipAnimatedProperty(selectedClip.id, "positionY", patch.positionY);
    if (patch.rotation !== undefined) updateClipAnimatedProperty(selectedClip.id, "rotation", patch.rotation);
    if (patch.fitMode !== undefined || patch.mirrorHorizontal !== undefined) {
      const current = clipsRef.current.find((item) => item.id === selectedClip.id) ?? selectedClip;
      const staticPatch: Partial<CropTransform> = {
        ...(patch.fitMode !== undefined ? { fitMode: patch.fitMode } : {}),
        ...(patch.mirrorHorizontal !== undefined ? { mirrorHorizontal: patch.mirrorHorizontal } : {}),
      };
      const next = {
        ...current,
        crop: normalizeCropTransform({ ...(current.crop ?? DEFAULT_CROP_TRANSFORM), ...staticPatch }),
      };
      commitClips(clipsRef.current.map((item) => item.id === selectedClip.id ? next : item));
    }
  }

  function applyCropSelection() {
    const selection = cropSelectionRect;
    const clip = selectedClipId ? clipsRef.current.find((item) => item.id === selectedClipId) : undefined;
    const source = clip ? mediaRef.current.find((item) => item.id === clip.mediaId) : undefined;
    if (!selection || selection.clipId !== selectedClipId || !clip || source?.kind !== "video") {
      setMessage("Draw a crop frame around the area you want to keep first.");
      return;
    }
    const cropMask: CropViewport = {
      left: selection.left,
      top: selection.top,
      width: selection.width,
      height: selection.height,
    };
    commitClips(clipsRef.current.map((item) => item.id === clip.id
      ? { ...item, cropMask }
      : item));
    setCropSelectionRect(null);
    setPreviewTransformDraft(null);
    setTransformTab("resize");
    setMessage("Crop applied. The video is now visible only inside the selected window; lower tracks remain visible outside it.");
  }

  function removeSelectedCropMask() {
    if (!selectedClip || !selectedClip.cropMask) return;
    commitClips(clipsRef.current.map((item) => {
      if (item.id !== selectedClip.id) return item;
      const next = { ...item };
      delete next.cropMask;
      return next;
    }));
    setCropSelectionRect(null);
    setTransformTab("resize");
    setMessage("Crop window removed. The full video layer is visible again.");
  }

  function activateCropTool() {
    if (!selectedClip || selectedClipKind !== "video") return;
    setTransformTab("crop");
    setPreviewTransformDraft(null);
    setPlaying(false);
    setCropSelectionRect(selectedClip.cropMask
      ? { ...selectedClip.cropMask, clipId: selectedClip.id }
      : null);
    if (playhead < selectedClip.timelineStart || playhead >= getClipEnd(selectedClip)) {
      setPlayhead(selectedClip.timelineStart);
    }
  }

  function updateResize(percent: number) {
    if (!selectedClip) return;
    const value = Math.max(25, Math.min(1000, Math.round(percent)));
    setFrameSizeInput(String(value));
    const snappedToFit = value >= 97 && value <= 103;
    const zoom = snappedToFit ? 1 : value / 100;
    updateCrop({
      zoom,
      fitMode: zoom > 1 ? "fill" : "fit",
      ...(snappedToFit ? { positionX: 50, positionY: 50 } : {}),
    });
  }

  function rotateSelected(degrees: -90 | 90) {
    if (!selectedClip || selectedClipKind === "audio") return;
    const current = crop.rotation ?? 0;
    const next = ((current + degrees + 360) % 360) as 0 | 90 | 180 | 270;
    updateCrop({ rotation: next });
  }

  function applySelectedTimelineTransform(action: "mirror" | "rotate") {
    const targetIds = new Set(selectedEffectTargets.map((clip) => clip.id));
    if (!targetIds.size) {
      setMessage("Select a video or image clip on the timeline first.");
      return;
    }

    const targets = clipsRef.current.filter((clip) => targetIds.has(clip.id));
    const mirrorEnabled = action === "mirror"
      ? !targets.every((clip) => normalizeCropTransform(clip.crop ?? DEFAULT_CROP_TRANSFORM).mirrorHorizontal)
      : false;

    const nextClips = clipsRef.current.map((clip) => {
      if (!targetIds.has(clip.id)) return clip;
      const current = normalizeCropTransform(clip.crop ?? DEFAULT_CROP_TRANSFORM);
      const nextCrop: CropTransform = action === "mirror"
        ? { ...current, mirrorHorizontal: mirrorEnabled }
        : {
            ...current,
            rotation: (((current.rotation ?? 0) + 90) % 360) as 0 | 90 | 180 | 270,
          };
      return { ...clip, crop: normalizeCropTransform(nextCrop) };
    });

    commitClips(nextClips);
    setMessage(action === "mirror"
      ? (mirrorEnabled
        ? `Mirrored ${targets.length} selected visual clip${targets.length === 1 ? "" : "s"} horizontally.`
        : `Restored ${targets.length} selected visual clip${targets.length === 1 ? "" : "s"} to normal orientation.`)
      : `Rotated ${targets.length} selected visual clip${targets.length === 1 ? "" : "s"} 90° clockwise.`);
  }

  function updateImageOverlay(patch: Partial<ImageOverlayTransform>) {
    if (!selectedClip || selectedClipKind !== "image") return;
    if (patch.scale !== undefined) updateClipAnimatedProperty(selectedClip.id, "scale", patch.scale);
    if (patch.positionX !== undefined) updateClipAnimatedProperty(selectedClip.id, "positionX", patch.positionX);
    if (patch.positionY !== undefined) updateClipAnimatedProperty(selectedClip.id, "positionY", patch.positionY);
    if (patch.offsetX !== undefined || patch.offsetY !== undefined) {
      const current = clipsRef.current.find((item) => item.id === selectedClip.id) ?? selectedClip;
      const overlay = {
        ...(current.overlay ?? DEFAULT_IMAGE_OVERLAY),
        ...(patch.offsetX !== undefined ? { offsetX: patch.offsetX } : {}),
        ...(patch.offsetY !== undefined ? { offsetY: patch.offsetY } : {}),
      };
      commitClips(clipsRef.current.map((item) => item.id === selectedClip.id ? { ...item, overlay } : item));
    }
  }

  function applyClipEffect(type: ClipEffectType) {
    const targetIds = new Set(selectedEffectTargetIds);
    if (!targetIds.size) {
      setMessage("Select a video or image clip before applying an effect.");
      return;
    }
    const preset = CLIP_EFFECT_PRESETS.find((item) => item.type === type);
    if (!preset) return;
    const effectId = makeId();
    let applied = 0;
    const next = clipsRef.current.map((clip) => {
      if (!targetIds.has(clip.id)) return clip;
      const source = mediaRef.current.find((item) => item.id === clip.mediaId);
      const track = tracksRef.current.find((item) => item.id === (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID));
      if (!source || source.kind === "audio" || track?.kind === "audio") return clip;
      const effects = clip.effects ?? [];
      if (effects.some((effect) => effect.type === type) || effects.length >= 8) return clip;
      applied += 1;
      return {
        ...clip,
        effects: [...effects, { id: effectId, type, intensity: preset.defaultIntensity }],
      };
    });
    if (!applied) {
      setMessage("That effect is already applied, or the selected clip has reached its effect limit.");
      return;
    }
    commitClips(next);
    setMessage(`Applied ${preset.name} to ${applied} clip${applied === 1 ? "" : "s"}.`);
  }

  function updateClipEffect(effectId: string, intensity: number) {
    const targetIds = new Set(selectedEffectTargetIds);
    const safeIntensity = Math.max(0, Math.min(100, Math.round(intensity)));
    commitClips(clipsRef.current.map((clip) => {
      if (!targetIds.has(clip.id) || !clip.effects?.some((effect) => effect.id === effectId)) return clip;
      return {
        ...clip,
        effects: clip.effects.map((effect) => effect.id === effectId
          ? { ...effect, intensity: safeIntensity }
          : effect),
      };
    }));
  }

  function removeClipEffect(effectId: string) {
    const targetIds = new Set(selectedEffectTargetIds);
    commitClips(clipsRef.current.map((clip) => {
      if (!targetIds.has(clip.id) || !clip.effects?.some((effect) => effect.id === effectId)) return clip;
      return { ...clip, effects: clip.effects.filter((effect) => effect.id !== effectId) };
    }));
    setMessage("Effect removed.");
  }

  function beginAudioVolumeAdjustment() {
    if (audioVolumeHistoryActiveRef.current) return;
    pushTimelineHistory();
    audioVolumeHistoryActiveRef.current = true;
    syncHistoryState();
  }

  function updateSelectedClipAudioVolume(volume: number) {
    const ids = new Set(selectedClipIds.length ? selectedClipIds : selectedClipId ? [selectedClipId] : []);
    if (!ids.size) return;
    if (!audioVolumeHistoryActiveRef.current) beginAudioVolumeAdjustment();
    const safeVolume = Math.max(0, Math.min(200, Math.round(volume)));
    syncClips(clipsRef.current.map((clip) => {
      if (!ids.has(clip.id)) return clip;
      const source = mediaRef.current.find((item) => item.id === clip.mediaId);
      const kind = source ? getTimelineClipKind(clip, source) : "video";
      if (kind !== "video" && kind !== "audio") return clip;
      if (clip.keyframes?.some((item) => item.property === "volume")) {
        const elapsed = Math.max(0, Math.min(getClipDuration(clip), playhead - clip.timelineStart));
        return upsertClipKeyframe(clip, "volume", elapsed, safeVolume, makeId());
      }
      return { ...clip, audioVolume: safeVolume };
    }));
  }

  function finishAudioVolumeAdjustment() {
    if (!audioVolumeHistoryActiveRef.current) return;
    audioVolumeHistoryActiveRef.current = false;
    syncHistoryState();
  }

  function updateSelectedClipAudioFade(direction: "in" | "out", seconds: number) {
    const ids = new Set(selectedClipIds.length ? selectedClipIds : selectedClipId ? [selectedClipId] : []);
    if (!ids.size) return;
    if (!audioVolumeHistoryActiveRef.current) beginAudioVolumeAdjustment();
    const safeSeconds = Math.round(Math.max(0, Math.min(5, seconds)) * 100) / 100;
    syncClips(clipsRef.current.map((clip) => {
      if (!ids.has(clip.id)) return clip;
      const source = mediaRef.current.find((item) => item.id === clip.mediaId);
      const kind = source ? getTimelineClipKind(clip, source) : "video";
      if (kind !== "video" && kind !== "audio") return clip;
      return direction === "in"
        ? { ...clip, audioFadeInSeconds: safeSeconds }
        : { ...clip, audioFadeOutSeconds: safeSeconds };
    }));
  }

  function setClipAudioVolumeFromPointer(
    clipId: string,
    event: ReactPointerEvent<HTMLSpanElement>,
  ) {
    const clipElement = event.currentTarget.closest(".clip-block");
    if (!(clipElement instanceof HTMLElement)) return;
    const bounds = clipElement.getBoundingClientRect();
    const usableTop = 8;
    const usableBottom = Math.max(usableTop + 1, bounds.height - 6);
    const vertical = Math.max(0, Math.min(1,
      (event.clientY - bounds.top - usableTop) / (usableBottom - usableTop),
    ));
    const volume = Math.max(0, Math.min(200, Math.round((1 - vertical) * 200)));
    syncClips(clipsRef.current.map((clip) =>
      clip.id === clipId ? { ...clip, audioVolume: volume } : clip,
    ));
  }

  function beginClipAudioVolumeDrag(
    event: ReactPointerEvent<HTMLSpanElement>,
    clip: TimelineClip,
  ) {
    event.preventDefault();
    event.stopPropagation();
    audioVolumeDragRef.current = { clipId: clip.id, pointerId: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelectedClipId(clip.id);
    setSelectedClipIds([clip.id]);
    setSelectedCaptionId(null);
    setSelectedCaptionIds([]);
    setSelectedTransitionId(null);
    beginAudioVolumeAdjustment();
    setClipAudioVolumeFromPointer(clip.id, event);
  }

  function moveClipAudioVolumeDrag(event: ReactPointerEvent<HTMLSpanElement>) {
    const drag = audioVolumeDragRef.current;
    event.stopPropagation();
    if (!drag || drag.pointerId !== event.pointerId) return;
    setClipAudioVolumeFromPointer(drag.clipId, event);
  }

  function finishClipAudioVolumeDrag(event: ReactPointerEvent<HTMLSpanElement>) {
    event.stopPropagation();
    const drag = audioVolumeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    audioVolumeDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    finishAudioVolumeAdjustment();
  }

  function toggleSelectedClipAudioMute() {
    const ids = new Set(selectedClipIds.length ? selectedClipIds : selectedClipId ? [selectedClipId] : []);
    const targets = clipsRef.current.filter((clip) => {
      if (!ids.has(clip.id)) return false;
      const source = mediaRef.current.find((item) => item.id === clip.mediaId);
      const kind = source ? getTimelineClipKind(clip, source) : "video";
      return kind === "video" || kind === "audio";
    });
    if (!targets.length) return;
    const shouldMute = !targets.every((clip) => clip.audioMuted === true);
    commitClips(clipsRef.current.map((clip) =>
      ids.has(clip.id) && targets.some((target) => target.id === clip.id)
        ? { ...clip, audioMuted: shouldMute }
        : clip,
    ));
    setMessage(shouldMute ? "Selected clip audio muted." : "Selected clip audio enabled.");
  }

  function extractAudioFromTimelineClip(clipId: string) {
    const sourceClip = clipsRef.current.find((clip) => clip.id === clipId);
    const sourceMedia = sourceClip
      ? mediaRef.current.find((item) => item.id === sourceClip.mediaId)
      : undefined;
    if (!sourceClip || !sourceMedia || getTimelineClipKind(sourceClip, sourceMedia) !== "video") return;
    if (sourceClip.audioEnabled === false) {
      setMessage("Audio has already been separated from this video clip.");
      return;
    }

    const audioTrack = createTrack("audio", "Extracted Audio");
    const audioClipId = makeId();
    try {
      const nextClips = extractAudioFromClip(
        clipsRef.current,
        sourceClip.id,
        audioTrack.id,
        audioClipId,
      );
      syncTracks([...tracksRef.current, audioTrack]);
      commitClips(nextClips);
      setSelectedClipId(audioClipId);
      setSelectedClipIds([audioClipId]);
      setSelectedCaptionId(null);
      setSelectedCaptionIds([]);
      setSelectedTransitionId(null);
      setPlayhead(sourceClip.timelineStart);
      setPlaying(false);
      setMessage(`Audio extracted to ${audioTrack.name}; the video clip is now muted.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not extract audio from this clip.");
    }
  }

  function extractSelectedAudio() {
    if (selectedClip) extractAudioFromTimelineClip(selectedClip.id);
  }

  function compoundSelectedTimelineClips(clipIds: readonly string[]) {
    const expandedIds = expandCompoundClipIds(clipsRef.current, clipIds);
    if (expandedIds.length < 2) {
      setMessage("Select at least two timeline clips before creating a compound clip.");
      return;
    }
    try {
      const next = compoundTimelineClips(clipsRef.current, expandedIds, makeId());
      commitClips(next);
      setSelectedClipIds(expandedIds);
      setSelectedClipId(expandedIds.at(-1) ?? null);
      setSelectedCaptionId(null);
      setSelectedCaptionIds([]);
      setSelectedTransitionId(null);
      setMessage(`Compound clip created from ${expandedIds.length} clips. Their original tracks and timing were preserved.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not create the compound clip.");
    }
  }

  function uncompoundSelectedTimelineClips(clipIds: readonly string[]) {
    const expandedIds = expandCompoundClipIds(clipsRef.current, clipIds);
    const selectedCompoundIds = new Set(
      clipsRef.current
        .filter((clip) => expandedIds.includes(clip.id) && clip.compoundId)
        .map((clip) => clip.compoundId as string),
    );
    if (!selectedCompoundIds.size) return;
    const groupClipIds = clipsRef.current
      .filter((clip) => clip.compoundId && selectedCompoundIds.has(clip.compoundId))
      .map((clip) => clip.id);
    const next = uncompoundTimelineClips(clipsRef.current, groupClipIds);
    commitClips(next);
    setSelectedClipIds(groupClipIds);
    setSelectedClipId(groupClipIds.at(-1) ?? null);
    setMessage(`Compound clip separated into ${groupClipIds.length} original clips. Their tracks and timing were preserved.`);
  }

  function undoTimeline() {
    const previous = undoStackRef.current.pop();
    if (!previous) return;
    redoStackRef.current = [...redoStackRef.current, {
      clips: clipsRef.current, transitions: transitionsRef.current,
      captions: captionsRef.current, captionStyles,
    }].slice(-50);
    syncClips(previous.clips);
    syncTransitions(previous.transitions);
    syncCaptions(previous.captions);
    setCaptionStyles(previous.captionStyles);
    const currentClipIds = selectedClipIds.length ? selectedClipIds : selectedClipId ? [selectedClipId] : [];
    const restoredClipIds = currentClipIds.filter((id) => previous.clips.some((item) => item.id === id));
    setSelectedClipIds(restoredClipIds);
    setSelectedClipId(restoredClipIds.at(-1) ?? null);
    const restoredCaptionIds = selectedCaptionIds.filter((id) => previous.captions.some((item) => item.id === id));
    setSelectedCaptionIds(restoredCaptionIds);
    if (selectedCaptionId && !restoredCaptionIds.includes(selectedCaptionId)) {
      setSelectedCaptionId(restoredCaptionIds.at(-1) ?? null);
    }
    const end = Math.max(getTimelineDuration(previous.clips), previous.captions.reduce((max, item) => Math.max(max, item.end), 0));
    setPlayhead((current) => Math.min(current, end));
    setPlaying(false);
    syncHistoryState();
    setMessage("Undo complete.");
  }
  function redoTimeline() {
    const next = redoStackRef.current.pop();
    if (!next) return;
    undoStackRef.current = [...undoStackRef.current, {
      clips: clipsRef.current, transitions: transitionsRef.current,
      captions: captionsRef.current, captionStyles,
    }].slice(-50);
    syncClips(next.clips);
    syncTransitions(next.transitions);
    syncCaptions(next.captions);
    setCaptionStyles(next.captionStyles);
    const currentClipIds = selectedClipIds.length ? selectedClipIds : selectedClipId ? [selectedClipId] : [];
    const restoredClipIds = currentClipIds.filter((id) => next.clips.some((item) => item.id === id));
    setSelectedClipIds(restoredClipIds);
    setSelectedClipId(restoredClipIds.at(-1) ?? null);
    const restoredCaptionIds = selectedCaptionIds.filter((id) => next.captions.some((item) => item.id === id));
    setSelectedCaptionIds(restoredCaptionIds);
    if (selectedCaptionId && !restoredCaptionIds.includes(selectedCaptionId)) {
      setSelectedCaptionId(restoredCaptionIds.at(-1) ?? null);
    }
    const end = Math.max(getTimelineDuration(next.clips), next.captions.reduce((max, item) => Math.max(max, item.end), 0));
    setPlayhead((current) => Math.min(current, end));
    setPlaying(false);
    syncHistoryState();
    setMessage("Redo complete.");
  }

  function persistRecentProjects(next: RecentProject[]) {
    setRecentProjects(next);
    try {
      window.localStorage.setItem(RECENT_PROJECTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Recent-project history is optional; project files remain the source of truth.
    }
  }

  function rememberRecentProject(path: string, name: string) {
    const next: RecentProject[] = [
      { path, name, lastOpenedAt: new Date().toISOString() },
      ...recentProjects.filter((item) => item.path.toLowerCase() !== path.toLowerCase()),
    ].slice(0, MAX_RECENT_PROJECTS);
    persistRecentProjects(next);
  }

  function removeRecentProject(path: string) {
    persistRecentProjects(recentProjects.filter((item) => item.path.toLowerCase() !== path.toLowerCase()));
  }

  function confirmProjectReplacement(): boolean {
    if (!hasActiveProject || (mediaRef.current.length === 0 && clipsRef.current.length === 0)) return true;
    return window.confirm("Opening a different project or starting a new one will replace the current workspace. Save first if you need to keep these changes.");
  }

  function startNewProject() {
    if (!confirmProjectReplacement()) return;
    setPendingRelink(null);
    for (const item of mediaRef.current) {
      if (item.url.startsWith("blob:")) URL.revokeObjectURL(item.url);
    }
    resetProjectState([], [], [], initialTracks, []);
    setCaptionStyles(CAPTION_STYLE_PRESETS.map((style) => ({ ...style })));
    setDefaultCaptionStyleId(DEFAULT_CAPTION_STYLE_ID);
    setWorkspaceTab("media");
    setCaptionSection("captions");
    setProjectName("Untitled project");
    setProjectId(null);
    setProjectCreatedAt(null);
    setProjectPath(null);
    setRatio("16:9");
    setExportSettings({
      mode: "video",
      resolution: "original",
      fps: "original",
      customFps: 30,
      format: "mp4",
      audioFormat: "mp3",
    });
    setTimelinePixelsPerSecond(TIMELINE_PIXELS_PER_SECOND);
    setHasActiveProject(true);
    setShowHome(false);
    setMessage("New project ready. Import video, images, or audio to start editing.");
  }

  function buildProjectDocument(projectFilePath: string | null = projectPath): ProjectDocument {
    const now = new Date().toISOString();
    const project = createEmptyProject(projectName, projectId ?? undefined, projectCreatedAt ?? now);
    project.updatedAt = now;
    project.settings.aspectRatio = ratio;
    project.settings.exportResolution = exportSettings.resolution;
    project.settings.exportFps = exportSettings.fps;
    project.settings.customFps = exportSettings.customFps;
    project.settings.exportFormat = exportSettings.format;
    project.settings.exportMode = exportSettings.mode;
    project.settings.audioFormat = exportSettings.audioFormat;
    project.media = mediaRef.current.map((item) => ({
      id: item.id,
      fileName: item.fileName,
      durationSeconds: item.durationSeconds,
      kind: item.kind,
      sourcePath: item.path ?? undefined,
      relativePath: item.path && projectFilePath
        ? getRelativeMediaPath(projectFilePath, item.path)
        : undefined,
    }));
    project.tracks = tracksRef.current;
    project.clips = clipsRef.current;
    project.transitions = transitionsRef.current;
    project.captions = captionsRef.current;
    project.captionStyles = captionStyles;
    project.defaultCaptionStyleId = defaultCaptionStyleId;
    return project;
  }

  async function saveProject() {
    if (!isTauri()) {
      setMessage("Project saving is available in the desktop app.");
      return;
    }
    if (mediaRef.current.some((item) => !item.path)) {
      setMessage("Re-import browser-only media using the desktop file picker before saving this project.");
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
      const project = buildProjectDocument(path);
      await invoke("save_project_file", { path, contents: serializeProjectDocument(project) });
      setProjectId(project.id);
      setProjectCreatedAt(project.createdAt);
      setProjectPath(path);
      setHasActiveProject(true);
      rememberRecentProject(path, project.name);
      setMessage("Project saved: " + path);
    } catch (error) {
      setMessage("Could not save project: " + String(error));
    }
  }

  async function restoreResolvedProject(
    project: ProjectDocument,
    selectedPath: string,
    resolvedPaths: Record<string, string>,
  ): Promise<boolean> {
    try {
      const restoredMedia = await Promise.all(project.media.map(async (source) => {
        const sourcePath = resolvedPaths[source.id] ?? source.sourcePath;
        if (!sourcePath) throw new Error(`Missing original file path for ${source.fileName}.`);
        const kind = source.kind ?? "video";
        const fileName = getPathFileName(sourcePath) || source.fileName;
        const item = await probeMedia(fileName, convertFileSrc(sourcePath), sourcePath, kind, source.id);
        const requiredSourceEnd = project.clips
          .filter((clip) => clip.mediaId === source.id)
          .reduce((maximum, clip) => Math.max(maximum, clip.sourceEnd), 0);
        if (kind !== "image" && item.durationSeconds + 0.05 < requiredSourceEnd) {
          throw new Error(
            `"${fileName}" is shorter than the source range used by this project's clips. Choose the original full-length media file.`,
          );
        }
        return item;
      }));

      const restoredTracks = [...(project.tracks.length ? project.tracks : initialTracks)];
      const restoredClips = project.clips.map((clip) => ({
        ...clip,
        trackId: clip.trackId ?? DEFAULT_VIDEO_TRACK_ID,
      }));
      const mediaIds = new Set(restoredMedia.map((item) => item.id));
      if (restoredClips.some((clip) => !mediaIds.has(clip.mediaId))) {
        throw new Error("The project references media files that could not be restored.");
      }

      resetProjectState(restoredMedia, restoredClips, project.transitions, restoredTracks, project.captions);
      setCaptionStyles(project.captionStyles);
      setDefaultCaptionStyleId(project.defaultCaptionStyleId);
      for (const item of restoredMedia) {
        if (item.kind !== "video") continue;
        if (item.path) enqueueAutomaticMediaProxy(item.id);
        void createMediaThumbnailStrip(item).then((thumbnailUrls) => {
          if (!thumbnailUrls.length || !mediaRef.current.some((source) => source.id === item.id)) return;
          syncMedia(mediaRef.current.map((source) => source.id === item.id
            ? { ...source, thumbnailUrls, thumbnailUrl: thumbnailUrls[0] }
            : source));
        });
      }
      setProjectName(project.name);
      setProjectId(project.id);
      setProjectCreatedAt(project.createdAt);
      setProjectPath(selectedPath);
      setRatio(project.settings.aspectRatio);
      setExportSettings({
        mode: project.settings.exportMode,
        resolution: project.settings.exportResolution,
        fps: project.settings.exportFps,
        customFps: project.settings.customFps,
        format: project.settings.exportFormat,
        audioFormat: project.settings.audioFormat,
      });
      setHasActiveProject(true);
      setShowHome(false);
      setPendingRelink(null);
      rememberRecentProject(selectedPath, project.name);
      setMessage("Project opened: " + project.name);
      return true;
    } catch (error) {
      const detail = String(error);
      setMessage("Could not restore project media: " + detail);
      setPendingRelink((current) => current ? { ...current, error: detail, busyMediaId: null } : current);
      return false;
    }
  }

  async function restoreProjectFromPath(selectedPath: string): Promise<boolean> {
    try {
      const contents = await invoke<string>("load_project_file", { path: selectedPath });
      const project = parseProjectDocument(contents);
      const sourceCandidates = project.media.map((source) => {
        const candidates = source.sourcePath ? [source.sourcePath] : [];
        if (source.relativePath) {
          const relativeCandidate = resolveRelativeMediaPath(selectedPath, source.relativePath);
          if (relativeCandidate && !candidates.includes(relativeCandidate)) candidates.push(relativeCandidate);
        }
        return { id: source.id, candidates };
      });
      const pathsToCheck = sourceCandidates.flatMap((source) => source.candidates);
      const existingPaths = pathsToCheck.length
        ? await invoke<boolean[]>("check_media_paths", { paths: pathsToCheck })
        : [];
      if (existingPaths.length !== pathsToCheck.length) {
        throw new Error("Could not verify the project's media paths. Please try opening the project again.");
      }

      const resolvedPaths: Record<string, string> = {};
      const missingIds: string[] = [];
      let pathIndex = 0;
      for (const source of sourceCandidates) {
        let resolvedPath: string | undefined;
        for (let candidateIndex = 0; candidateIndex < source.candidates.length; candidateIndex += 1) {
          const candidate = source.candidates[candidateIndex];
          const exists = existingPaths[pathIndex];
          pathIndex += 1;
          if (!resolvedPath && exists && candidate) resolvedPath = candidate;
        }
        if (resolvedPath) resolvedPaths[source.id] = resolvedPath;
        else missingIds.push(source.id);
      }

      if (missingIds.length) {
        setPendingRelink({
          project,
          projectPath: selectedPath,
          resolvedPaths,
          missingIds,
          busyMediaId: null,
          error: null,
        });
        setMessage(`${missingIds.length} media file(s) are missing. Relink them to open the project.`);
        return true;
      }

      return restoreResolvedProject(project, selectedPath, resolvedPaths);
    } catch (error) {
      setMessage("Could not open project: " + String(error));
      return false;
    }
  }

  async function chooseRelinkMediaFile(mediaId: string) {
    const pending = pendingRelink;
    if (!pending || pending.busyMediaId) return;
    const source = pending.project.media.find((item) => item.id === mediaId);
    if (!source) return;

    setPendingRelink({ ...pending, busyMediaId: mediaId, error: null });
    try {
      const kind = source.kind ?? "video";
      const extensions = kind === "image"
        ? ["png", "jpg", "jpeg", "webp", "gif", "bmp", "tif", "tiff"]
        : kind === "audio"
          ? ["mp3", "wav", "aac", "m4a", "ogg", "flac", "opus", "wma", "aiff"]
          : ["mp4", "mov", "mkv", "webm", "avi", "m4v", "wmv", "mpg", "mpeg", "ts"];
      const selection = await open({
        multiple: false,
        directory: false,
        filters: [{ name: kind.toUpperCase() + " media", extensions }],
      });
      if (typeof selection !== "string") return;

      const selectedExists = await invoke<boolean[]>("check_media_paths", { paths: [selection] });
      if (!selectedExists[0]) throw new Error("The selected file could not be found.");
      const selectedName = getPathFileName(selection);
      if (mediaKindFromName(selectedName) !== kind) {
        throw new Error(`Choose a ${kind} file for "${source.fileName}".`);
      }

      const nextPaths: Record<string, string> = { ...pending.resolvedPaths, [mediaId]: selection };
      const usedPaths = new Set(Object.values(nextPaths).map((path) => path.toLowerCase()));
      const remainingSources = pending.missingIds
        .filter((id) => id !== mediaId && !nextPaths[id])
        .map((id) => pending.project.media.find((item) => item.id === id))
        .filter((item): item is ProjectMedia => Boolean(item));
      let automaticallyLinked = 0;
      const directory = getPathDirectory(selection);
      if (directory && remainingSources.length) {
        try {
          const matches = await invoke<Array<string | null>>("find_media_files_in_directory", {
            directory,
            fileNames: remainingSources.map((item) => item.fileName),
          });
          for (let index = 0; index < remainingSources.length; index += 1) {
            const candidate = matches[index];
            const target = remainingSources[index];
            if (!candidate || !target) continue;
            if (usedPaths.has(candidate.toLowerCase())) continue;
            if (mediaKindFromName(getPathFileName(candidate)) !== (target.kind ?? "video")) continue;
            nextPaths[target.id] = candidate;
            usedPaths.add(candidate.toLowerCase());
            automaticallyLinked += 1;
          }
        } catch {
          // Manual relinking remains available if the directory scan is unavailable.
        }
      }

      setPendingRelink({ ...pending, resolvedPaths: nextPaths, busyMediaId: null, error: null });
      const totalLinked = Object.keys(nextPaths).filter((id) => pending.missingIds.includes(id)).length;
      setMessage(
        automaticallyLinked
          ? `Linked "${selectedName}" and automatically found ${automaticallyLinked} other file(s) in the same folder. ${totalLinked}/${pending.missingIds.length} missing files linked.`
          : `Linked "${selectedName}". ${totalLinked}/${pending.missingIds.length} missing files linked.`,
      );
    } catch (error) {
      setPendingRelink({ ...pending, busyMediaId: null, error: String(error) });
    } finally {
      setPendingRelink((current) => current ? { ...current, busyMediaId: null } : current);
    }
  }

  async function finishPendingProjectRelink() {
    const pending = pendingRelink;
    if (!pending || pending.busyMediaId) return;
    const unresolved = pending.missingIds.filter((id) => !pending.resolvedPaths[id]);
    if (unresolved.length) {
      setPendingRelink({ ...pending, error: `${unresolved.length} file(s) still need to be linked.` });
      return;
    }

    setPendingRelink({ ...pending, busyMediaId: "finishing", error: null });
    const updatedProject: ProjectDocument = {
      ...pending.project,
      media: pending.project.media.map((source) => {
        const path = pending.resolvedPaths[source.id];
        if (!path) return source;
        return {
          ...source,
          fileName: getPathFileName(path) || source.fileName,
          sourcePath: path,
          relativePath: getRelativeMediaPath(pending.projectPath, path),
        };
      }),
    };
    const restored = await restoreResolvedProject(updatedProject, pending.projectPath, pending.resolvedPaths);
    if (!restored) {
      setPendingRelink((current) => current ? { ...current, busyMediaId: null } : current);
    }
  }

  async function openProject() {
    if (!isTauri()) {
      setMessage("Opening project files is available in the desktop app.");
      return;
    }
    if (!confirmProjectReplacement()) return;
    try {
      const selectedPath = await open({
        multiple: false,
        directory: false,
        filters: [{ name: "EasyVideoCut project", extensions: ["evc"] }],
      });
      if (typeof selectedPath !== "string") return;
      await restoreProjectFromPath(selectedPath);
    } catch (error) {
      setMessage("Could not open project: " + String(error));
    }
  }

  async function openRecentProject(path: string) {
    if (!confirmProjectReplacement()) return;
    const restored = await restoreProjectFromPath(path);
    if (!restored) removeRecentProject(path);
  }

  function getSnapThresholdSeconds() {
    // A very small 1 px increase makes snapping easier to catch without
    // changing the feel of the timeline.
    return Math.max(0.09, Math.min(0.48, 9 / timelinePixelsPerSecond));
  }

  function getTimelineSnapPoints(excludeClipIds?: string | readonly string[]) {
    const excluded = new Set(
      typeof excludeClipIds === "string" ? [excludeClipIds] : excludeClipIds ?? [],
    );
    return clipsRef.current
      .filter((clip) => !excluded.has(clip.id))
      .flatMap((clip) => [clip.timelineStart, getClipEnd(clip)]);
  }

  function getCaptionSnapPoints(excludeCaptionId: string) {
    return collectCaptionSnapPoints(captionsRef.current, getTimelineSnapPoints(), playhead, excludeCaptionId);
  }
  function snapCaptionEdgeTime(value: number, captionId: string) {
    return snapEnabled ? snapTimeToPoints(value, getCaptionSnapPoints(captionId), getSnapThresholdSeconds()) : value;
  }
  function snapCaptionStartTime(value: number, duration: number, captionId: string) {
    if (!snapEnabled) return value;
    return snapTimeToPoints(value, getCaptionSnapPoints(captionId).flatMap((point) => [point, point - duration]), getSnapThresholdSeconds());
  }

  function snapTimelineTime(value: number, excludeClipIds?: string | readonly string[]) {
    if (!snapEnabled) return value;
    const captionEdges = captionsRef.current.flatMap((caption) => [caption.start, caption.end]);
    return snapTimeToPoints(value, [...getTimelineSnapPoints(excludeClipIds), ...captionEdges], getSnapThresholdSeconds());
  }

  function handleTimelineWheel(event: ReactWheelEvent<HTMLDivElement>) {
    if (!event.ctrlKey) return;
    event.preventDefault();
    const direction = event.deltaY < 0 ? 1.15 : 1 / 1.15;
    const nextZoom = Math.max(
      MIN_TIMELINE_PIXELS_PER_SECOND,
      Math.min(MAX_TIMELINE_PIXELS_PER_SECOND,
        Math.round((timelinePixelsPerSecond * direction) * 2) / 2),
    );
    if (nextZoom === timelinePixelsPerSecond) return;

    const bounds = event.currentTarget.getBoundingClientRect();
    const viewportX = event.clientX - bounds.left;
    const timeSeconds = Math.max(
      0,
      (viewportX + event.currentTarget.scrollLeft - TIMELINE_LABEL_WIDTH) / timelinePixelsPerSecond,
    );
    // Keep the point under the mouse steady while zooming.
    timelineZoomAnchorRef.current = { timeSeconds, viewportX };
    setTimelinePixelsPerSecond(nextZoom);
  }

  useEffect(() => {
    const anchor = timelineZoomAnchorRef.current;
    if (!anchor) return;
    const timeline = timelineScrollRef.current;
    if (timeline) {
      timeline.scrollLeft = Math.max(
        0,
        TIMELINE_LABEL_WIDTH + anchor.timeSeconds * timelinePixelsPerSecond - anchor.viewportX,
      );
    }
    timelineZoomAnchorRef.current = null;
  }, [timelinePixelsPerSecond]);

  function updatePlayhead(value: number) {
    setPlayhead(Math.max(0, Math.min(value, timelineCanvasDuration)));
  }

  function updatePlayheadFromTrackPointer(clientX: number, trackBoundsLeft: number) {
    const rawTime = timelinePixelsToTime(clientX - trackBoundsLeft, timelinePixelsPerSecond);
    updatePlayhead(snapTimelineTime(rawTime));
  }

  function clearTimelineSelection() {
    setSelectedClipId(null);
    setSelectedClipIds([]);
    setSelectedCaptionId(null);
    setSelectedCaptionIds([]);
    setSelectedTransitionId(null);
  }

  function activateResizeForClip(clip: TimelineClip) {
    const source = mediaRef.current.find((item) => item.id === clip.mediaId);
    const kind = getTimelineClipKind(clip, source);
    if (kind === "video" || kind === "image") {
      setTransformTab("resize");
      setCropSelectionRect(null);
      setPreviewTransformDraft(null);
    } else {
      setTransformTab(null);
    }
  }

  function updatePlayheadFromHandlePointer(clientX: number) {
    const timeline = timelineScrollRef.current;
    if (!timeline) return;
    const bounds = timeline.getBoundingClientRect();
    const timelineX = clientX - bounds.left + timeline.scrollLeft - TIMELINE_LABEL_WIDTH;
    const rawTime = timelinePixelsToTime(timelineX, timelinePixelsPerSecond);
    updatePlayhead(snapTimelineTime(rawTime));
  }

  function beginCaptionMarquee(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest(".timeline-ruler, .track-label, .track-control, .clip-block, .caption-timeline-block, .clip-resize-handle, .caption-resize-handle, .timeline-playhead-handle")) return;
    const scrollElement = event.currentTarget;
    const listElement = scrollElement.querySelector<HTMLDivElement>(".track-list");
    if (!listElement) return;
    event.preventDefault();
    captionMarqueeRef.current = {
      pointerId: event.pointerId,
      listElement,
      scrollElement,
      startClientX: event.clientX,
      startClientY: event.clientY,
      moved: false,
    };
    scrollElement.setPointerCapture(event.pointerId);
  }

  function moveCaptionMarquee(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = captionMarqueeRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - drag.startClientX;
    const deltaY = event.clientY - drag.startClientY;
    if (!drag.moved && Math.abs(deltaX) < 4 && Math.abs(deltaY) < 4) return;
    drag.moved = true;
    event.preventDefault();
    setCaptionMarqueeRect({
      left: Math.min(drag.startClientX, event.clientX),
      top: Math.min(drag.startClientY, event.clientY),
      width: Math.abs(event.clientX - drag.startClientX),
      height: Math.abs(event.clientY - drag.startClientY),
    });
  }

  function finishCaptionMarquee(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = captionMarqueeRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.moved) {
      event.preventDefault();
      const left = Math.min(drag.startClientX, event.clientX);
      const right = Math.max(drag.startClientX, event.clientX);
      const top = Math.min(drag.startClientY, event.clientY);
      const bottom = Math.max(drag.startClientY, event.clientY);
      const intersectsMarquee = (element: HTMLElement) => {
        const bounds = element.getBoundingClientRect();
        return bounds.right >= left && bounds.left <= right
          && bounds.bottom >= top && bounds.top <= bottom;
      };
      const selectedClipIdsInBox = Array.from(drag.listElement.querySelectorAll<HTMLElement>(".clip-block"))
        .filter(intersectsMarquee)
        .map((element) => element.dataset.clipId)
        .filter((id): id is string => Boolean(id));
      const selectedCaptionIdsInBox = Array.from(drag.listElement.querySelectorAll<HTMLElement>(".caption-timeline-block"))
        .filter(intersectsMarquee)
        .map((element) => element.dataset.captionId)
        .filter((id): id is string => Boolean(id));
      const compoundAwareClipIds = expandCompoundClipIds(clipsRef.current, selectedClipIdsInBox);
      const primaryClipId = compoundAwareClipIds.at(-1) ?? null;
      const primaryCaptionId = selectedCaptionIdsInBox.at(-1) ?? null;
      setSelectedClipIds(compoundAwareClipIds);
      setSelectedClipId(primaryClipId);
      setSelectedCaptionIds(selectedCaptionIdsInBox);
      setSelectedCaptionId(primaryCaptionId);
      if (primaryCaptionId) {
        const primaryCue = captionsRef.current.find((caption) => caption.id === primaryCaptionId);
        if (primaryCue) setDefaultCaptionStyleId(primaryCue.styleId);
        setWorkspaceTab("captions");
        setCaptionSection("captions");
        if (styleEditingScope === "selected") isolateCaptionStylesForSelection(selectedCaptionIdsInBox);
      }
      setMessage(compoundAwareClipIds.length || selectedCaptionIdsInBox.length
        ? `${compoundAwareClipIds.length} clips and ${selectedCaptionIdsInBox.length} subtitles selected.`
        : "Selection cleared.");
      suppressTimelineClickRef.current = true;
      window.setTimeout(() => { suppressTimelineClickRef.current = false; }, 0);
    } else {
      clearTimelineSelection();
      setMessage("Selection cleared.");
    }
    captionMarqueeRef.current = null;
    setCaptionMarqueeRect(null);
    if (drag.scrollElement.hasPointerCapture(event.pointerId)) {
      drag.scrollElement.releasePointerCapture(event.pointerId);
    }
  }

  function cancelCaptionMarquee(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = captionMarqueeRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    captionMarqueeRef.current = null;
    setCaptionMarqueeRect(null);
    if (drag.scrollElement.hasPointerCapture(event.pointerId)) {
      drag.scrollElement.releasePointerCapture(event.pointerId);
    }
  }

  function startPlayheadDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    playheadDragRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    updatePlayheadFromHandlePointer(event.clientX);
  }

  function movePlayheadDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!playheadDragRef.current) return;
    updatePlayheadFromHandlePointer(event.clientX);
  }

  function finishPlayheadDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!playheadDragRef.current) return;
    playheadDragRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function beginClipResize(
    event: ReactPointerEvent<HTMLSpanElement>,
    clip: TimelineDisplayClip,
    edge: "start" | "end",
  ) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);

    // Keep the current multi-selection when its resize handle is used.
    // Otherwise begin a new single-clip selection.
    const selectedBaseIds = selectedClipIds.includes(clip.id) ? selectedClipIds : [clip.id];
    const selectedIds = expandCompoundClipIds(clipsRef.current, selectedBaseIds);
    const selectedClips = clipsRef.current.filter((item) => selectedIds.includes(item.id));
    const initialClips = selectedClips.some((item) => item.id === clip.id) ? selectedClips : [clip];
    const clipIds = initialClips.map((item) => item.id);
    const resizeAnchor = clip.compoundDisplay
      ? initialClips.reduce((anchor, candidate) => {
          if (edge === "start") return candidate.timelineStart < anchor.timelineStart ? candidate : anchor;
          return getClipEnd(candidate) > getClipEnd(anchor) ? candidate : anchor;
        }, initialClips[0] ?? clip)
      : initialClips.find((item) => item.id === clip.id) ?? clip;

    clipResizeRef.current = {
      clipId: clip.id,
      resizeAnchorClipId: resizeAnchor.id,
      clipIds,
      edge,
      startX: event.clientX,
      initialClips,
      nextClips: clipsRef.current,
      moved: false,
    };
    setSelectedClipId(clip.id);
    setSelectedTransitionId(null);
    setSelectedClipIds(clipIds);
    setSelectedCaptionId(null);
    setSelectedCaptionIds([]);
    setClipResizePreview({ clipId: clip.id, clips: clipsRef.current });
  }

  function moveClipResize(event: ReactPointerEvent<HTMLSpanElement>) {
    const drag = clipResizeRef.current;
    if (!drag) return;
    event.preventDefault();
    event.stopPropagation();

    const primaryClip = drag.initialClips.find((clip) => clip.id === (drag.resizeAnchorClipId ?? drag.clipId));
    if (!primaryClip) return;
    const delta = timelineDeltaPixelsToTime(event.clientX - drag.startX, timelinePixelsPerSecond);
    const initialEdge = drag.edge === "start" ? primaryClip.timelineStart : getClipEnd(primaryClip);
    const snappedEdge = snapTimelineTime(initialEdge + delta, drag.clipIds);
    const sharedDelta = snappedEdge - initialEdge;

    const constraints: Record<string, { isStillImage: boolean; maxSourceEnd?: number }> = {};
    for (const selectedClip of drag.initialClips) {
      const item = mediaRef.current.find((source) => source.id === selectedClip.mediaId);
      if (!item) return;
      constraints[selectedClip.id] = {
        isStillImage: item.kind === "image",
        maxSourceEnd: item.kind === "image" ? undefined : item.durationSeconds,
      };
    }

    const nextClips = resizeSelectedClipsByDelta(
      clipsRef.current,
      drag.clipIds,
      sharedDelta,
      drag.edge,
      constraints,
    );
    drag.nextClips = nextClips;
    drag.moved = drag.initialClips.some((initialClip) => {
      const nextClip = nextClips.find((candidate) => candidate.id === initialClip.id);
      if (!nextClip) return false;
      const initialEdge = drag.edge === "start" ? initialClip.timelineStart : getClipEnd(initialClip);
      const nextEdge = drag.edge === "start" ? nextClip.timelineStart : getClipEnd(nextClip);
      return Math.abs(nextEdge - initialEdge) >= 0.01;
    });
    setClipResizePreview({ clipId: drag.clipId, clips: nextClips });
  }

  function finishClipResize(event: ReactPointerEvent<HTMLSpanElement>) {
    const drag = clipResizeRef.current;
    if (!drag) return;
    event.preventDefault();
    event.stopPropagation();
    if (drag.moved) {
      commitClips(drag.nextClips);
      const primaryClip = drag.nextClips.find((clip) => clip.id === (drag.resizeAnchorClipId ?? drag.clipId));
      const edgeTime = primaryClip
        ? (drag.edge === "start" ? primaryClip.timelineStart : getClipEnd(primaryClip))
        : 0;
      setMessage(
        `Trimmed ${drag.edge} of ${drag.clipIds.length} selected clip${drag.clipIds.length === 1 ? "" : "s"} to ${formatTime(edgeTime)}.`,
      );
    }
    clipResizeRef.current = null;
    setClipResizePreview(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function beginCaptionDrag(event: ReactPointerEvent<HTMLButtonElement>, caption: CaptionCue) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const keepGroup = selectedCaptionIds.includes(caption.id);
    if (!keepGroup) selectCaption(caption);
    const captionIds = keepGroup ? selectedCaptionIds : [caption.id];
    const initialCaptions = captionsRef.current.filter((item) => captionIds.includes(item.id));
    const groupCaptions = initialCaptions.length ? initialCaptions : [caption];
    const initialClips = keepGroup ? clipsRef.current.filter((item) => selectedClipIds.includes(item.id)) : [];
    const primary = groupCaptions.find((item) => item.id === caption.id) ?? groupCaptions[0];
    const sourceTrackId = primary.trackId;
    const groupTrackIds = new Set([
      ...groupCaptions.map((item) => item.trackId),
      ...initialClips.map((item) => item.trackId ?? DEFAULT_VIDEO_TRACK_ID),
    ]);
    const groupKinds = new Set<string>([
      "caption",
      ...initialClips.map((item) => getTimelineClipKind(item, mediaRef.current.find((source) => source.id === item.mediaId))),
    ]);
    const row = event.currentTarget.closest<HTMLElement>(".track-area");
    const rowBounds = row?.getBoundingClientRect();

    captionDragRef.current = {
      captionId: primary.id,
      captionIds: groupCaptions.map((item) => item.id),
      initialCaptions: groupCaptions,
      nextCaptions: groupCaptions,
      clipIds: initialClips.map((item) => item.id),
      initialClips,
      nextClipStarts: Object.fromEntries(initialClips.map((item) => [item.id, item.timelineStart])),
      startX: event.clientX,
      startY: event.clientY,
      sourceRowCenterY: rowBounds ? rowBounds.top + rowBounds.height / 2 : event.clientY,
      sourceTrackId,
      targetTrackId: sourceTrackId,
      newTrack: null,
      insertBefore: false,
      preserveTrackLayout: groupTrackIds.size > 1 || groupKinds.size > 1,
      moved: false,
    };
    setWorkspaceTab("captions");
    setCaptionSection("captions");
    setCaptionTimelinePreview(groupCaptions);
    setCaptionDragPreview(null);
    setClipDragPreview(null);
    suppressCaptionClickRef.current = false;
  }

  function moveCaptionDragPointer(event: ReactPointerEvent<HTMLButtonElement>, caption: CaptionCue) {
    const drag = captionDragRef.current;
    if (!drag || drag.captionId !== caption.id) return;
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (!drag.moved && Math.abs(deltaX) < 3 && Math.abs(deltaY) < 3) return;
    drag.moved = true;

    const hoveredRow = document.elementFromPoint(event.clientX, event.clientY)
      ?.closest(".track-area[data-track-id]") as HTMLElement | null;
    const hoveredTrackId = hoveredRow?.dataset.trackId;
    const hoveredTrack = hoveredTrackId ? tracksRef.current.find((track) => track.id === hoveredTrackId) : undefined;
    const verticalOffset = event.clientY - drag.sourceRowCenterY;
    if (drag.preserveTrackLayout) {
      drag.newTrack = null;
      drag.targetTrackId = drag.sourceTrackId;
      drag.insertBefore = false;
    } else if (hoveredTrack && canDropOnTrack(hoveredTrack, "caption")) {
      drag.newTrack = null;
      drag.targetTrackId = hoveredTrack.id;
      drag.insertBefore = false;
    } else if (Math.abs(verticalOffset) >= 24) {
      if (!drag.newTrack || drag.newTrack.kind !== "caption") drag.newTrack = createTrack("caption");
      drag.targetTrackId = drag.newTrack.id;
      drag.insertBefore = verticalOffset < 0;
    } else {
      drag.newTrack = null;
      drag.targetTrackId = drag.sourceTrackId;
      drag.insertBefore = false;
    }

    const primary = drag.initialCaptions.find((item) => item.id === drag.captionId) ?? drag.initialCaptions[0];
    const raw = Math.max(0, primary.start + timelineDeltaPixelsToTime(deltaX, timelinePixelsPerSecond));
    const snappedStart = Math.max(0, snapCaptionStartTime(raw, primary.end - primary.start, drag.captionId));
    const earliest = Math.min(
      ...drag.initialCaptions.map((item) => item.start),
      ...drag.initialClips.map((item) => item.timelineStart),
    );
    const requestedDelta = snappedStart - primary.start;
    const targetCaptionTrackIds = Object.fromEntries(drag.initialCaptions.map((item) => [
      item.id,
      drag.preserveTrackLayout ? item.trackId : drag.targetTrackId,
    ]));
    const collisionSafeDelta = constrainCaptionMoveDelta(
      captionsRef.current,
      drag.captionIds,
      requestedDelta,
      targetCaptionTrackIds,
    );
    const delta = Math.max(-earliest, collisionSafeDelta);
    drag.nextCaptions = drag.initialCaptions.map((item) => ({
      ...item, start: item.start + delta, end: item.end + delta,
    }));
    drag.nextClipStarts = Object.fromEntries(drag.initialClips.map((item) => [item.id, item.timelineStart + delta]));
    setCaptionTimelinePreview(drag.nextCaptions);
    setClipDragPreview(drag.initialClips.length ? {
      clipId: drag.initialClips[0].id,
      clipIds: drag.clipIds,
      timelineStart: drag.nextClipStarts[drag.initialClips[0].id],
      timelineStarts: drag.nextClipStarts,
      sourceTrackId: drag.initialClips[0].trackId ?? DEFAULT_VIDEO_TRACK_ID,
      targetTrackId: drag.targetTrackId,
      newTrack: null,
      insertBefore: drag.insertBefore,
      preserveTrackLayout: drag.preserveTrackLayout,
      sourceTrackIds: Object.fromEntries(drag.initialClips.map((item) => [item.id, item.trackId ?? DEFAULT_VIDEO_TRACK_ID])),
    } : null);
    setCaptionDragPreview({
      captionId: drag.captionId,
      captionIds: drag.captionIds,
      sourceTrackId: drag.sourceTrackId,
      targetTrackId: drag.targetTrackId,
      newTrack: drag.newTrack,
      insertBefore: drag.insertBefore,
      preserveTrackLayout: drag.preserveTrackLayout,
    });
  }

  function finishCaptionDrag(event: ReactPointerEvent<HTMLButtonElement>, caption: CaptionCue) {
    const drag = captionDragRef.current;
    if (!drag || drag.captionId !== caption.id) return;
    if (drag.moved) {
      let targetTrackId = drag.targetTrackId;
      if (drag.newTrack && !drag.preserveTrackLayout) {
        const nextTracks = [...tracksRef.current];
        const sourceIndex = nextTracks.findIndex((track) => track.id === drag.sourceTrackId);
        const insertAt = sourceIndex < 0 ? nextTracks.length : sourceIndex + (drag.insertBefore ? 0 : 1);
        nextTracks.splice(insertAt, 0, drag.newTrack);
        syncTracks(nextTracks);
        targetTrackId = drag.newTrack.id;
      }

      let actualDelta = drag.nextCaptions[0].start - drag.initialCaptions[0].start;
      if (drag.preserveTrackLayout) {
        const movedClips = drag.clipIds.length
          ? moveClipsTogetherPreservingTracks(clipsRef.current, drag.clipIds, actualDelta)
          : clipsRef.current;
        if (drag.clipIds.length) {
          const originalClip = drag.initialClips[0];
          const movedPrimary = movedClips.find((item) => item.id === originalClip.id);
          if (movedPrimary) actualDelta = movedPrimary.timelineStart - originalClip.timelineStart;
        }
        const movedCaptionIds = new Set(drag.captionIds);
        const movedCaptions = captionsRef.current.map((item) => movedCaptionIds.has(item.id)
          ? { ...item, start: item.start + actualDelta, end: item.end + actualDelta }
          : item);
        if (drag.clipIds.length) commitTimelineItems(movedClips, movedCaptions);
        else commitCaptions(movedCaptions);
      } else {
        if (!claimTrackKind(targetTrackId, "caption")) {
          setMessage("This track is already assigned to another media type.");
        } else {
          let movedClips = clipsRef.current;
          if (drag.clipIds.length) {
            movedClips = drag.clipIds.length > 1
              ? moveClipsTogether(clipsRef.current, drag.clipIds, targetTrackId, actualDelta)
              : moveClip(clipsRef.current, drag.clipIds[0], targetTrackId, drag.initialClips[0].timelineStart + actualDelta);
            const before = drag.initialClips.find((item) => item.id === drag.clipIds[0]);
            const after = movedClips.find((item) => item.id === drag.clipIds[0]);
            if (before && after) actualDelta = after.timelineStart - before.timelineStart;
          }
          const movedCaptionIds = new Set(drag.captionIds);
          const movedCaptions = captionsRef.current.map((item) => movedCaptionIds.has(item.id)
            ? { ...item, trackId: targetTrackId, start: item.start + actualDelta, end: item.end + actualDelta }
            : item);
          if (drag.clipIds.length) commitTimelineItems(movedClips, movedCaptions);
          else commitCaptions(movedCaptions);
        }
      }

      setSelectedCaptionId(drag.captionId);
      setSelectedCaptionIds(drag.captionIds);
      if (drag.clipIds.length) {
        setSelectedClipId(drag.clipIds.at(-1) ?? null);
        setSelectedClipIds(drag.clipIds);
      }
      suppressCaptionClickRef.current = true;
      window.setTimeout(() => { suppressCaptionClickRef.current = false; }, 0);
      setMessage(drag.preserveTrackLayout
        ? "Moved the selected items together while keeping their separate tracks."
        : `Moved ${drag.captionIds.length} subtitles${drag.clipIds.length ? ` and ${drag.clipIds.length} clips` : ""} together to ${tracksRef.current.find((track) => track.id === targetTrackId)?.name ?? "the selected track"}.`);
    }
    captionDragRef.current = null;
    setCaptionTimelinePreview(null);
    setCaptionDragPreview(null);
    setClipDragPreview(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }
  function beginCaptionResize(event: ReactPointerEvent<HTMLSpanElement>, caption: CaptionCue, edge: "start" | "end") {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelectedCaptionId(caption.id);
    setSelectedTransitionId(null);
    setSelectedCaptionIds([caption.id]);
    setSelectedClipId(null);
    setSelectedClipIds([]);
    setWorkspaceTab("captions");
    setCaptionSection("captions");
    captionResizeRef.current = { captionId: caption.id, edge, startX: event.clientX, initialCaption: caption, nextCaption: caption, moved: false };
    suppressCaptionClickRef.current = false;
    setCaptionTimelinePreview([caption]);
  }
  function moveCaptionResize(event: ReactPointerEvent<HTMLSpanElement>) {
    const drag = captionResizeRef.current;
    if (!drag) return;
    event.preventDefault();
    event.stopPropagation();
    const delta = timelineDeltaPixelsToTime(event.clientX - drag.startX, timelinePixelsPerSecond);
    if (drag.edge === "start") {
      const raw = drag.initialCaption.start + delta;
      const snapped = snapCaptionEdgeTime(raw, drag.captionId);
      const start = Math.min(drag.initialCaption.end - MIN_CAPTION_DURATION_SECONDS, Math.max(0, snapped));
      drag.nextCaption = { ...drag.initialCaption, start };
    } else {
      const raw = drag.initialCaption.end + delta;
      const snapped = snapCaptionEdgeTime(raw, drag.captionId);
      const end = Math.max(drag.initialCaption.start + MIN_CAPTION_DURATION_SECONDS, snapped);
      drag.nextCaption = { ...drag.initialCaption, end };
    }
    drag.moved = drag.edge === "start"
      ? Math.abs(drag.nextCaption.start - drag.initialCaption.start) >= 0.01
      : Math.abs(drag.nextCaption.end - drag.initialCaption.end) >= 0.01;
    setCaptionTimelinePreview([drag.nextCaption]);
  }
  function finishCaptionResize(event: ReactPointerEvent<HTMLSpanElement>) {
    const drag = captionResizeRef.current;
    if (!drag) return;
    event.preventDefault();
    event.stopPropagation();
    if (drag.moved) {
      commitCaptions(captionsRef.current.map((item) => item.id === drag.captionId ? drag.nextCaption : item));
      const edge = drag.edge === "start" ? drag.nextCaption.start : drag.nextCaption.end;
      setPlayhead(edge);
      suppressCaptionClickRef.current = true;
      window.setTimeout(() => { suppressCaptionClickRef.current = false; }, 0);
      setMessage(`Caption ${drag.edge} set to ${formatTime(edge)}.`);
    }
    captionResizeRef.current = null;
    setCaptionTimelinePreview(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }


  function beginCaptionFontSizeResize(event: ReactPointerEvent<HTMLButtonElement>, caption: CaptionCue) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const selectedIds = styleEditingScope === "selected" && selectedCaptionIds.length
      ? selectedCaptionIds
      : [caption.id];
    const styleIds = styleEditingScope === "selected" && selectedIds.length
      ? [...new Set(captionsRef.current
        .filter((item) => selectedIds.includes(item.id))
        .map((item) => item.styleId))]
      : captionStyles.map((style) => style.id);
    if (!styleIds.includes(caption.styleId)) styleIds.push(caption.styleId);
    const initialSizes = Object.fromEntries(styleIds.map((id) => [
      id,
      getCaptionStyle(captionStyles, id).fontSize,
    ]));
    pushTimelineHistory();
    syncHistoryState();
    captionFontSizeDragRef.current = { startX: event.clientX, startY: event.clientY, styleIds, initialSizes, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function moveCaptionFontSizeResize(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = captionFontSizeDragRef.current;
    if (!drag) return;
    event.preventDefault();
    event.stopPropagation();
    const anchorSize = drag.initialSizes[drag.styleIds[0]] ?? 36;
    const outwardDelta = (event.clientX - drag.startX) + (event.clientY - drag.startY);
    const size = Math.max(8, Math.min(160, Math.round(anchorSize + outwardDelta * 0.25)));
    drag.moved = drag.moved || drag.styleIds.some((id) => drag.initialSizes[id] !== size);
    setCaptionStyles((styles) => styles.map((style) =>
      drag.styleIds.includes(style.id) ? { ...style, fontSize: size } : style,
    ));
  }
  function finishCaptionFontSizeResize(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = captionFontSizeDragRef.current;
    if (!drag) return;
    event.preventDefault();
    event.stopPropagation();
    if (drag.moved) {
      const size = drag.styleIds[0]
        ? getCaptionStyle(captionStyles, drag.styleIds[0]).fontSize
        : 36;
      setMessage(`Subtitle font size: ${size}px.`);
    }
    captionFontSizeDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function beginClipDrag(event: ReactPointerEvent<HTMLButtonElement>, clip: TimelineClip) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);

    const keepGroup = selectedClipIds.includes(clip.id);
    const selectedBaseIds = keepGroup ? selectedClipIds : [clip.id];
    const clipIds = expandCompoundClipIds(clipsRef.current, selectedBaseIds);
    const initialClips = clipsRef.current.filter((item) => clipIds.includes(item.id));
    const groupClips = initialClips.length ? initialClips : [clip];
    const captionIds = keepGroup ? selectedCaptionIds : [];
    const initialCaptions = captionsRef.current.filter((item) => captionIds.includes(item.id));
    const sourceTrackId = clip.trackId ?? DEFAULT_VIDEO_TRACK_ID;
    const groupTrackIds = new Set([
      ...groupClips.map((item) => item.trackId ?? DEFAULT_VIDEO_TRACK_ID),
      ...initialCaptions.map((item) => item.trackId),
    ]);
    const groupKinds = new Set<string>([
      ...groupClips.map((item) => getTimelineClipKind(item, mediaRef.current.find((source) => source.id === item.mediaId))),
      ...(initialCaptions.length ? ["caption"] : []),
    ]);
    setSelectedClipId(clip.id);
    setSelectedTransitionId(null);
    setSelectedClipIds(groupClips.map((item) => item.id));
    activateResizeForClip(clip);
    if (!keepGroup) {
      setSelectedCaptionId(null);
      setSelectedCaptionIds([]);
    }

    const row = event.currentTarget.closest<HTMLElement>(".track-area");
    const rowBounds = row?.getBoundingClientRect();
    clipDragRef.current = {
      clipId: clip.id,
      clipIds: groupClips.map((item) => item.id),
      initialClips: groupClips,
      captionIds,
      initialCaptions,
      sourceTrackId,
      targetTrackId: sourceTrackId,
      startX: event.clientX,
      startY: event.clientY,
      sourceRowCenterY: rowBounds ? rowBounds.top + rowBounds.height / 2 : event.clientY,
      startTimeline: clip.timelineStart,
      nextTimelineStart: clip.timelineStart,
      nextTimelineStarts: Object.fromEntries(groupClips.map((item) => [item.id, item.timelineStart])),
      nextCaptions: initialCaptions,
      newTrack: null,
      insertBefore: false,
      preserveTrackLayout: groupTrackIds.size > 1 || groupKinds.size > 1,
      moved: false,
    };
    setDraggedClipId(clip.id);
    setCaptionTimelinePreview(initialCaptions.length ? initialCaptions : null);
    setCaptionDragPreview(null);
    setClipDragPreview(null);
  }

  function moveClipDragPointer(event: ReactPointerEvent<HTMLButtonElement>, clip: TimelineClip) {
    const drag = clipDragRef.current;
    if (!drag || drag.clipId !== clip.id) return;
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (!drag.moved && Math.abs(deltaX) < 3 && Math.abs(deltaY) < 3) return;
    drag.moved = true;

    const item = mediaRef.current.find((source) => source.id === clip.mediaId);
    const kind = trackKindForClip(clip, item);
    const verticalOffset = event.clientY - drag.sourceRowCenterY;
    const hoveredRow = document.elementFromPoint(event.clientX, event.clientY)
      ?.closest(".track-area[data-track-id]") as HTMLElement | null;
    const hoveredTrackId = hoveredRow?.dataset.trackId;
    const hoveredTrack = hoveredTrackId ? tracksRef.current.find((track) => track.id === hoveredTrackId) : undefined;

    if (drag.preserveTrackLayout) {
      drag.newTrack = null;
      drag.targetTrackId = drag.sourceTrackId;
      drag.insertBefore = false;
    } else if (hoveredTrack && canDropOnTrack(hoveredTrack, kind)) {
      drag.newTrack = null;
      drag.targetTrackId = hoveredTrack.id;
      drag.insertBefore = false;
    } else if (Math.abs(verticalOffset) >= 24) {
      if (!drag.newTrack || drag.newTrack.kind !== kind) drag.newTrack = createTrack(kind);
      drag.targetTrackId = drag.newTrack.id;
      drag.insertBefore = verticalOffset < 0;
    } else {
      drag.newTrack = null;
      drag.targetTrackId = drag.sourceTrackId;
      drag.insertBefore = false;
    }

    const rawStart = Math.max(0, drag.startTimeline + timelineDeltaPixelsToTime(deltaX, timelinePixelsPerSecond));
    const snappedStart = snapEnabled
      ? Math.max(0, snapClipStartTime(rawStart, getClipDuration(clip), clipsRef.current, drag.clipIds, [playhead], getSnapThresholdSeconds()))
      : rawStart;
    const earliest = Math.min(
      ...drag.initialClips.map((item) => item.timelineStart),
      ...drag.initialCaptions.map((item) => item.start),
    );
    const requestedDelta = snappedStart - drag.startTimeline;
    const targetTrackIds = Object.fromEntries(drag.initialClips.map((item) => [
      item.id,
      drag.preserveTrackLayout ? (item.trackId ?? DEFAULT_VIDEO_TRACK_ID) : drag.targetTrackId,
    ]));
    const collisionSafeDelta = constrainTimelineMoveDelta(
      clipsRef.current,
      drag.clipIds,
      requestedDelta,
      targetTrackIds,
    );
    const delta = Math.max(-earliest, collisionSafeDelta);
    drag.nextTimelineStart = drag.startTimeline + delta;
    drag.nextTimelineStarts = Object.fromEntries(
      drag.initialClips.map((item) => [item.id, item.timelineStart + delta]),
    );
    drag.nextCaptions = drag.initialCaptions.map((item) => ({
      ...item,
      start: item.start + delta,
      end: item.end + delta,
    }));

    setCaptionTimelinePreview(drag.nextCaptions.length ? drag.nextCaptions : null);
    setCaptionDragPreview(drag.initialCaptions.length ? {
      captionId: drag.initialCaptions[0].id,
      captionIds: drag.captionIds,
      sourceTrackId: drag.initialCaptions[0].trackId,
      targetTrackId: drag.targetTrackId,
      newTrack: drag.newTrack,
      insertBefore: drag.insertBefore,
    } : null);
    setClipDragPreview({
      clipId: drag.clipId,
      clipIds: drag.clipIds,
      timelineStart: drag.nextTimelineStart,
      timelineStarts: drag.nextTimelineStarts,
      sourceTrackId: drag.sourceTrackId,
      targetTrackId: drag.targetTrackId,
      newTrack: drag.newTrack,
      insertBefore: drag.insertBefore,
      preserveTrackLayout: drag.preserveTrackLayout,
      sourceTrackIds: Object.fromEntries(drag.initialClips.map((item) => [item.id, item.trackId ?? DEFAULT_VIDEO_TRACK_ID])),
    });
  }

  function finishClipDrag(event: ReactPointerEvent<HTMLButtonElement>, clip: TimelineClip) {
    const drag = clipDragRef.current;
    if (!drag || drag.clipId !== clip.id) return;
    if (drag.moved) {
      let targetTrackId = drag.targetTrackId;
      if (drag.newTrack && !drag.preserveTrackLayout) {
        const nextTracks = [...tracksRef.current];
        const sourceIndex = nextTracks.findIndex((track) => track.id === drag.sourceTrackId);
        const insertAt = sourceIndex < 0 ? nextTracks.length : sourceIndex + (drag.insertBefore ? 0 : 1);
        nextTracks.splice(insertAt, 0, drag.newTrack);
        syncTracks(nextTracks);
        targetTrackId = drag.newTrack.id;
      }

      const primaryMedia = mediaRef.current.find((item) => item.id === drag.clipId);
      const originalPrimary = drag.initialClips.find((item) => item.id === drag.clipId);
      const primaryKind = trackKindForClip(originalPrimary ?? clip, primaryMedia);
      let actualDelta = drag.nextTimelineStart - drag.startTimeline;
      if (drag.preserveTrackLayout) {
        const movedClips = moveClipsTogetherPreservingTracks(clipsRef.current, drag.clipIds, actualDelta);
        const movedPrimary = movedClips.find((item) => item.id === drag.clipId);
        if (originalPrimary && movedPrimary) actualDelta = movedPrimary.timelineStart - originalPrimary.timelineStart;
        const movedCaptionIds = new Set(drag.captionIds);
        const movedCaptions = captionsRef.current.map((item) => movedCaptionIds.has(item.id)
          ? { ...item, start: item.start + actualDelta, end: item.end + actualDelta }
          : item);
        if (drag.captionIds.length) commitTimelineItems(movedClips, movedCaptions);
        else commitClips(movedClips);
      } else if (!claimTrackKind(targetTrackId, primaryKind)) {
        setMessage("This track is already assigned to another media type.");
      } else {
        const singleClipOnly = drag.clipIds.length === 1 && drag.captionIds.length === 0;
        if (singleClipOnly) {
          moveClipToTrack(drag.clipId, targetTrackId, drag.nextTimelineStart);
        } else {
          const movedClips = drag.clipIds.length > 1
            ? moveClipsTogether(clipsRef.current, drag.clipIds, targetTrackId, actualDelta)
            : moveClip(clipsRef.current, drag.clipId, targetTrackId, drag.nextTimelineStart);
          const movedPrimary = movedClips.find((item) => item.id === drag.clipId);
          if (originalPrimary && movedPrimary) actualDelta = movedPrimary.timelineStart - originalPrimary.timelineStart;
          const movedCaptions = drag.captionIds.length
            ? captionsRef.current.map((item) => drag.captionIds.includes(item.id)
              ? { ...item, trackId: targetTrackId, start: item.start + actualDelta, end: item.end + actualDelta }
              : item)
            : captionsRef.current;
          if (drag.captionIds.length) commitTimelineItems(movedClips, movedCaptions);
          else commitClips(movedClips);
        }
      }
      setSelectedClipId(drag.clipId);
      setSelectedClipIds(drag.clipIds);
      if (drag.captionIds.length) {
        setSelectedCaptionId(drag.captionIds.at(-1) ?? null);
        setSelectedCaptionIds(drag.captionIds);
      }
      setMessage(drag.preserveTrackLayout
        ? "Moved the selected items together while keeping their separate tracks."
        : `Moved ${drag.clipIds.length} clip${drag.clipIds.length === 1 ? "" : "s"}${drag.captionIds.length ? ` and ${drag.captionIds.length} subtitles` : ""} together to ${tracksRef.current.find((track) => track.id === targetTrackId)?.name ?? "the selected track"}.`);
    } else {
      setSelectedClipId(clip.id);
    setSelectedTransitionId(null);
      setSelectedClipIds(drag.clipIds);
    }
    clipDragRef.current = null;
    setClipDragPreview(null);
    setCaptionDragPreview(null);
    setCaptionTimelinePreview(null);
    setDraggedClipId(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function beginPreviewTransform(
    event: ReactPointerEvent<HTMLElement>,
    clip: TimelineClip,
    mode: "move" | "resize" | "rotate" | "crop" | "crop-move" | "crop-resize",
    cropHandle?: CropSelectionHandle,
  ) {
    if (event.button !== 0) return;
    const frame = previewFrameRef.current;
    const item = mediaRef.current.find((source) => source.id === clip.mediaId);
    const mediaKind = item?.kind ?? "video";
    if (!frame || !item || mediaKind === "audio") return;
    event.preventDefault();
    event.stopPropagation();
    const initialCrop = normalizeCropTransform(clip.crop ?? DEFAULT_CROP_TRANSFORM);
    const initialOverlay = { ...(clip.overlay ?? DEFAULT_IMAGE_OVERLAY) };
    const frameBounds = frame.getBoundingClientRect();
    const targetBounds = event.currentTarget.parentElement?.getBoundingClientRect() ?? frameBounds;
    const centerX = targetBounds.left + targetBounds.width / 2;
    const centerY = targetBounds.top + targetBounds.height / 2;
    const startAngle = Math.atan2(event.clientY - centerY, event.clientX - centerX) * 180 / Math.PI;
    const startFrameX = Math.max(0, Math.min(frameBounds.width, event.clientX - frameBounds.left));
    const startFrameY = Math.max(0, Math.min(frameBounds.height, event.clientY - frameBounds.top));
    const initialCropSelection = mode === "crop-move" || mode === "crop-resize"
      ? (cropSelectionRect?.clipId === clip.id
        ? { left: cropSelectionRect.left, top: cropSelectionRect.top, width: cropSelectionRect.width, height: cropSelectionRect.height }
        : clip.cropMask ?? null)
      : null;
    previewDragRef.current = {
      clipId: clip.id,
      mediaKind,
      mode,
      cropHandle,
      initialCropSelection,
      startX: event.clientX,
      startY: event.clientY,
      startFrameX,
      startFrameY,
      startAngle,
      centerX,
      centerY,
      frameWidth: frame.getBoundingClientRect().width,
      frameHeight: frame.getBoundingClientRect().height,
      initialCrop,
      initialOverlay,
      moved: false,
    };
    setSelectedClipId(clip.id);
    setSelectedTransitionId(null);
    setSelectedClipIds([clip.id]);
    setSelectedCaptionId(null);
    setSelectedCaptionIds([]);
    if (mode === "crop") {
      setCropSelectionRect(null);
      setPreviewTransformDraft(null);
    } else if (mode === "crop-move" || mode === "crop-resize") {
      setPreviewTransformDraft(null);
    } else {
      setPreviewTransformDraft({
        clipId: clip.id,
        crop: initialCrop,
        overlay: initialOverlay,
        guides: { x: false, y: false },
      });
    }
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function movePreviewTransform(event: ReactPointerEvent<HTMLElement>, clip: TimelineClip) {
    const drag = previewDragRef.current;
    if (!drag || drag.clipId !== clip.id) return;
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (drag.mode === "crop" || drag.mode === "crop-move" || drag.mode === "crop-resize") {
      const frame = previewFrameRef.current;
      if (!frame) return;
      const bounds = frame.getBoundingClientRect();
      if (drag.mode === "crop") {
        const endX = Math.max(0, Math.min(bounds.width, event.clientX - bounds.left));
        const endY = Math.max(0, Math.min(bounds.height, event.clientY - bounds.top));
        const selection = createCropSelection(
          drag.startFrameX,
          drag.startFrameY,
          endX,
          endY,
          bounds.width,
          bounds.height,
        );
        drag.moved = selection !== null;
        setCropSelectionRect(selection ? { ...selection, clipId: clip.id } : null);
        return;
      }
      const initial = drag.initialCropSelection;
      if (!initial) return;
      const deltaX = (event.clientX - drag.startX) / Math.max(1, bounds.width) * 100;
      const deltaY = (event.clientY - drag.startY) / Math.max(1, bounds.height) * 100;
      const selection = drag.mode === "crop-move"
        ? moveCropSelection(initial, deltaX, deltaY)
        : resizeCropSelection(initial, drag.cropHandle ?? "se", deltaX, deltaY);
      drag.moved = Math.abs(deltaX) > 0 || Math.abs(deltaY) > 0;
      setCropSelectionRect({ ...selection, clipId: clip.id });
      return;
    }
    if (!drag.moved && Math.abs(deltaX) < 2 && Math.abs(deltaY) < 2) return;
    drag.moved = true;
    if (drag.mode === "rotate") {
      const currentAngle = Math.atan2(event.clientY - drag.centerY, event.clientX - drag.centerX) * 180 / Math.PI;
      let deltaAngle = currentAngle - drag.startAngle;
      if (deltaAngle > 180) deltaAngle -= 360;
      if (deltaAngle < -180) deltaAngle += 360;
      const rotation = Math.round(((drag.initialCrop.rotation ?? 0) + deltaAngle) * 10) / 10;
      setPreviewTransformDraft({ clipId: clip.id, crop: normalizeCropTransform({ ...drag.initialCrop, rotation }), overlay: drag.initialOverlay, guides: { x: false, y: false } });
      return;
    }
    if (drag.mode === "resize") {
      if (drag.mediaKind === "image") {
        const scale = Math.min(MAX_IMAGE_OVERLAY_SCALE, Math.max(MIN_IMAGE_OVERLAY_SCALE, drag.initialOverlay.scale + (deltaX + deltaY) / (2 * drag.frameWidth)));
        setPreviewTransformDraft({
          clipId: clip.id,
          crop: drag.initialCrop,
          overlay: { ...drag.initialOverlay, scale },
          guides: { x: false, y: false },
        });
      } else {
        const requestedZoom = Math.min(10, Math.max(0.25, drag.initialCrop.zoom + (deltaX + deltaY) / (2 * drag.frameWidth)));
        const snappedToFit = requestedZoom >= 0.97 && requestedZoom <= 1.03;
        const zoom = snappedToFit ? 1 : requestedZoom;
        setPreviewTransformDraft({
          clipId: clip.id,
          crop: {
            ...drag.initialCrop,
            zoom,
            fitMode: zoom > 1 ? "fill" : "fit",
            ...(snappedToFit ? { positionX: 50, positionY: 50 } : {}),
          },
          overlay: drag.initialOverlay,
          guides: { x: false, y: false },
        });
      }
      return;
    }
    if (drag.mediaKind === "image") {
      const rawOffsetX = (drag.initialOverlay.offsetX ?? 0) + deltaX / drag.frameWidth * 100;
      const rawOffsetY = (drag.initialOverlay.offsetY ?? 0) + deltaY / drag.frameHeight * 100;
      const snappedOffsetX = snapEnabled
        ? snapImageOverlayOffsetToCenter(
          drag.initialOverlay, "x", rawOffsetX, drag.frameWidth, PREVIEW_CENTER_SNAP_THRESHOLD_PX,
        )
        : null;
      const snappedOffsetY = snapEnabled
        ? snapImageOverlayOffsetToCenter(
          drag.initialOverlay, "y", rawOffsetY, drag.frameHeight, PREVIEW_CENTER_SNAP_THRESHOLD_PX,
        )
        : null;
      setPreviewTransformDraft({
        clipId: clip.id,
        crop: drag.initialCrop,
        overlay: {
          ...drag.initialOverlay,
          offsetX: snappedOffsetX ?? rawOffsetX,
          offsetY: snappedOffsetY ?? rawOffsetY,
        },
        guides: { x: snappedOffsetX !== null, y: snappedOffsetY !== null },
      });
    } else {
      const rawPositionX = Math.min(100, Math.max(0, drag.initialCrop.positionX - deltaX / drag.frameWidth * 100));
      const rawPositionY = Math.min(100, Math.max(0, drag.initialCrop.positionY - deltaY / drag.frameHeight * 100));
      const snappedPositionX = snapEnabled
        ? snapCropPositionToCenter(rawPositionX, drag.initialCrop.zoom, drag.frameWidth, PREVIEW_CENTER_SNAP_THRESHOLD_PX)
        : null;
      const snappedPositionY = snapEnabled
        ? snapCropPositionToCenter(rawPositionY, drag.initialCrop.zoom, drag.frameHeight, PREVIEW_CENTER_SNAP_THRESHOLD_PX)
        : null;
      setPreviewTransformDraft({
        clipId: clip.id,
        crop: {
          ...drag.initialCrop,
          positionX: snappedPositionX ?? rawPositionX,
          positionY: snappedPositionY ?? rawPositionY,
        },
        overlay: drag.initialOverlay,
        guides: { x: snappedPositionX !== null, y: snappedPositionY !== null },
      });
    }
  }

  function finishPreviewTransform(event: ReactPointerEvent<HTMLElement>, clip: TimelineClip) {
    const drag = previewDragRef.current;
    if (!drag || drag.clipId !== clip.id) return;
    if (drag.mode === "crop" || drag.mode === "crop-move" || drag.mode === "crop-resize") {
      previewDragRef.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      return;
    }
    const draft = previewTransformDraft;
    if (drag.moved && draft?.clipId === clip.id) {
      commitClips(clipsRef.current.map((item) => item.id === clip.id
        ? { ...item, crop: draft.crop, overlay: drag.mediaKind === "image" ? draft.overlay : item.overlay }
        : item));
    }
    previewDragRef.current = null;
    setPreviewTransformDraft(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function splitAtPlayhead() {
    const clipIds = selectedClipIds.length ? selectedClipIds : selectedClipId ? [selectedClipId] : [];
    const captionIds = selectedCaptionIds.length ? selectedCaptionIds : selectedCaptionId ? [selectedCaptionId] : [];
    const hasSelection = clipIds.length > 0 || captionIds.length > 0;
    const targetClipIds = [...clipIds];
    if (!hasSelection) {
      const clipAtPlayhead = findClipAtTimelineTime(clipsRef.current, playhead);
      if (clipAtPlayhead) targetClipIds.push(clipAtPlayhead.id);
    }

    let splitClipCount = 0;
    const nextClipSelection: string[] = [];
    const nextClips = clipsRef.current.flatMap((clip) => {
      if (!targetClipIds.includes(clip.id)) return [clip];
      const parts = splitClip(clip, playhead);
      if (!parts) {
        nextClipSelection.push(clip.id);
        return [clip];
      }
      splitClipCount += 1;
      nextClipSelection.push(parts[1].id);
      return parts;
    });

    let splitCaptionCount = 0;
    const nextCaptionSelection: string[] = [];
    const nextCaptions = captionsRef.current.flatMap((caption) => {
      if (!captionIds.includes(caption.id)
        || playhead <= caption.start + MIN_CAPTION_DURATION_SECONDS
        || playhead >= caption.end - MIN_CAPTION_DURATION_SECONDS) {
        if (captionIds.includes(caption.id)) nextCaptionSelection.push(caption.id);
        return [caption];
      }
      splitCaptionCount += 1;
      const first: CaptionCue = { ...caption, end: playhead };
      const second: CaptionCue = { ...caption, id: makeId(), start: playhead };
      nextCaptionSelection.push(second.id);
      return [first, second];
    });

    if (!splitClipCount && !splitCaptionCount) {
      setMessage(hasSelection
        ? "Move the playhead inside at least one selected clip or subtitle before splitting."
        : "Move the playhead inside a clip before splitting.");
      return;
    }
    commitTimelineItems(nextClips, nextCaptions);
    setSelectedClipIds(nextClipSelection);
    setSelectedClipId(nextClipSelection.at(-1) ?? null);
    setSelectedCaptionIds(nextCaptionSelection);
    setSelectedCaptionId(nextCaptionSelection.at(-1) ?? null);
    if (splitCaptionCount) {
      setWorkspaceTab("captions");
      setCaptionSection("captions");
    }
    setMessage(`Split ${splitClipCount} clip${splitClipCount === 1 ? "" : "s"} and ${splitCaptionCount} subtitle${splitCaptionCount === 1 ? "" : "s"}.`);
  }

  function trimSelectedTimelineItems(edge: "start" | "end") {
    const clipIds = selectedClipIds.length ? selectedClipIds : selectedClipId ? [selectedClipId] : [];
    const captionIds = selectedCaptionIds.length ? selectedCaptionIds : selectedCaptionId ? [selectedCaptionId] : [];
    if (!clipIds.length && !captionIds.length) return;

    const result = trimTimelineSelectionAtTime(
      clipsRef.current,
      captionsRef.current,
      clipIds,
      captionIds,
      playhead,
      edge,
      snapCaptionEdgeTime,
    );
    const trimmedClipCount = result.trimmedClipIds.length;
    const trimmedCaptionCount = result.trimmedCaptionIds.length;
    if (!trimmedClipCount && !trimmedCaptionCount) {
      setMessage("Place the playhead inside the selected clips or subtitles, away from their edges, before trimming.");
      return;
    }

    // Commit both collections together so one Undo restores the entire group.
    commitTimelineItems(result.clips, result.captions);
    if (edge === "end") {
      const nextDuration = Math.max(
        getTimelineDuration(result.clips),
        result.captions.reduce((end, caption) => Math.max(end, caption.end), 0),
      );
      setPlayhead(Math.min(playhead, nextDuration));
    }

    const trimmedItems = [
      trimmedClipCount ? `${trimmedClipCount} clip${trimmedClipCount === 1 ? "" : "s"}` : "",
      trimmedCaptionCount ? `${trimmedCaptionCount} subtitle${trimmedCaptionCount === 1 ? "" : "s"}` : "",
    ].filter(Boolean).join(" and ");
    const selectedItemCount =
      clipsRef.current.filter((clip) => clipIds.includes(clip.id)).length +
      captionsRef.current.filter((caption) => captionIds.includes(caption.id)).length;
    const skippedCount = Math.max(0, selectedItemCount - trimmedClipCount - trimmedCaptionCount);
    setMessage(
      `Trimmed the ${edge} of ${trimmedItems} to the playhead${skippedCount
        ? `; ${skippedCount} selected item${skippedCount === 1 ? " was" : "s were"} unchanged because the playhead was outside its range or too close to an edge`
        : ""}.`,
    );
  }
  function trimStart() {
    trimSelectedTimelineItems("start");
  }
  function trimEnd() {
    trimSelectedTimelineItems("end");
  }
  function selectTimelineTransition(transitionId: string) {
    const transition = transitionsRef.current.find((item) => item.id === transitionId);
    if (!transition) return;
    setSelectedTransitionId(transitionId);
    setSelectedClipId(null);
    setSelectedClipIds([]);
    setSelectedCaptionId(null);
    setSelectedCaptionIds([]);
    setTransitionDuration(transition.durationSeconds);
    setTransitionWarmth(transition.warmth ?? 70);
    setWorkspaceTab("transitions");
  }

  function previewTimelineTransition(transitionId: string) {
    const transition = transitionsRef.current.find((item) => item.id === transitionId);
    if (!transition) return;
    selectTimelineTransition(transitionId);
    // Start early enough for both video layers to load before the dissolve begins.
    setPlayhead(Math.max(0, transition.timelineStart - TRANSITION_PRELOAD_SECONDS));
    setPlaying(true);
    setMessage(transition.type === "dip-black" ? "Previewing Fade Through Black…" : transition.type === "light-leak" ? "Previewing Light Leak…" : "Previewing transition…");
  }

  function beginTimelineTransitionDrag(event: ReactPointerEvent<HTMLElement>, transition: TimelineTransition) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    selectTimelineTransition(transition.id);
    transitionDragRef.current = {
      transitionId: transition.id,
      mode: "move",
      startX: event.clientX,
      initial: transition,
      next: transition,
      moved: false,
    };
  }

  function beginTimelineTransitionResize(
    event: ReactPointerEvent<HTMLElement>,
    transition: TimelineTransition,
    edge: "start" | "end",
  ) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    selectTimelineTransition(transition.id);
    transitionDragRef.current = {
      transitionId: transition.id,
      mode: "resize",
      edge,
      startX: event.clientX,
      initial: transition,
      next: transition,
      moved: false,
    };
  }

  function moveTimelineTransitionPointer(event: ReactPointerEvent<HTMLElement>) {
    const drag = transitionDragRef.current;
    if (!drag || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const deltaSeconds = timelineDeltaPixelsToTime(event.clientX - drag.startX, timelinePixelsPerSecond);
    if (Math.abs(deltaSeconds) < 0.01 && !drag.moved) return;
    let next: TimelineTransition | null = null;
    if (drag.mode === "resize") {
      const sign = drag.edge === "start" ? -1 : 1;
      const durationSeconds = Math.max(0.1, Math.min(4, drag.initial.durationSeconds + sign * deltaSeconds * 2));
      next = { ...drag.initial, durationSeconds, timelineStart: Math.max(0, drag.initial.timelineStart + (drag.initial.durationSeconds - durationSeconds) / 2) };
      const normalized = normalizeTimelineTransitions(
        transitionsRef.current.map((item) => item.id === drag.transitionId ? next! : item),
        clipsRef.current,
      );
      next = normalized.find((item) => item.id === drag.transitionId) ?? null;
    } else {
      const center = drag.initial.timelineStart + drag.initial.durationSeconds / 2 + deltaSeconds;
      const tolerance = Math.max(0.12, Math.min(0.45, 14 / timelinePixelsPerSecond));
      const pair = getAdjacentClipPairAtTime(clipsRef.current, drag.initial.trackId, center, tolerance);
      if (pair && isVisualTransitionPair(pair, drag.initial.trackId)) {
        next = {
          ...drag.initial,
          fromClipId: pair[0].id,
          toClipId: pair[1].id,
          trackId: drag.initial.trackId,
          timelineStart: Math.max(0, pair[1].timelineStart - drag.initial.durationSeconds / 2),
        };
      }
    }
    drag.next = next;
    drag.moved = true;
    setTransitionTimelinePreview(next
      ? normalizeTimelineTransitions(
          [...transitionsRef.current.filter((item) => item.id !== drag.transitionId), next],
          clipsRef.current,
        )
      : transitionsRef.current.filter((item) => item.id !== drag.transitionId));
  }

  function finishTimelineTransitionPointer(event: ReactPointerEvent<HTMLElement>) {
    const drag = transitionDragRef.current;
    if (!drag) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    transitionDragRef.current = null;
    setTransitionTimelinePreview(null);
    if (!drag.moved) {
      selectTimelineTransition(drag.transitionId);
      return;
    }
    suppressTransitionClickRef.current = true;
    if (!drag.next) {
      setMessage("This transition cannot be placed there. Keep it on a valid cut between adjacent clips.");
      return;
    }
    const updated = normalizeTimelineTransitions(
      [...transitionsRef.current.filter((item) => item.id !== drag.transitionId), drag.next],
      clipsRef.current,
    );
    if (!updated.some((item) => item.id === drag.transitionId)) {
      setMessage("This transition overlaps another transition or does not fit the selected clips.");
      return;
    }
    commitTransitions(updated);
    setSelectedTransitionId(drag.transitionId);
    setTransitionDuration(drag.next.durationSeconds);
    setMessage(drag.mode === "move" ? "Transition moved to the selected cut." : "Transition duration changed.");
  }

  function updateSelectedTimelineTransition() {
    const selected = transitionsRef.current.find((item) => item.id === selectedTransitionId);
    if (!selected) return;
    try {
      const updated = normalizeTimelineTransitions(transitionsRef.current.map((item) =>
        item.id === selected.id
          ? { ...item, durationSeconds: transitionDuration, ...(selected.type === "light-leak" ? { warmth: transitionWarmth } : {}) }
          : item,
      ), clipsRef.current);
      if (!updated.some((item) => item.id === selected.id)) throw new RangeError("This transition no longer fits between its two clips.");
      commitTransitions(updated);
      setMessage(selected.type === "light-leak" ? "Light Leak settings updated." : "Transition duration updated.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update this transition.");
    }
  }

  function isVisualTransitionPair(pair: [TimelineClip, TimelineClip], trackId: string) {
    const track = tracksRef.current.find((item) => item.id === trackId);
    return (track?.kind === "video" || track?.kind === "overlay") && pair.every((clip) => {
      const source = mediaRef.current.find((item) => item.id === clip.mediaId);
      return source && getTimelineClipKind(clip, source) !== "audio";
    });
  }

  function getTransitionDropPair(trackId: string, clientX: number, trackElement: HTMLElement) {
    const localX = clientX - trackElement.getBoundingClientRect().left;
    const timelineTime = timelinePixelsToTime(localX, timelinePixelsPerSecond);
    // Resolve the nearest valid cut on this track. Presets can be dropped over
    // a clip body; the preview shows which adjacent-clip boundary will receive it.
    const tolerance = getTimelineDuration(clipsRef.current) + 1;
    const pair = getAdjacentClipPairAtTime(clipsRef.current, trackId, timelineTime, tolerance);
    return pair && isVisualTransitionPair(pair, trackId) ? pair : null;
  }

  function resolveTransitionDropAtPoint(clientX: number, clientY: number) {
    const trackElements = Array.from(
      document.querySelectorAll<HTMLElement>(".track-content[data-track-id]"),
    );
    const trackElement = trackElements.find((element) => {
      const bounds = element.getBoundingClientRect();
      return clientX >= bounds.left && clientX <= bounds.right
        && clientY >= bounds.top && clientY <= bounds.bottom;
    });
    const trackId = trackElement?.dataset.trackId;
    if (!trackElement || !trackId) return null;
    const pair = getTransitionDropPair(trackId, clientX, trackElement);
    if (!pair) return null;
    return {
      target: {
        trackId,
        fromClipId: pair[0].id,
        toClipId: pair[1].id,
        cutTime: pair[1].timelineStart,
      },
      pair,
    };
  }

  function beginTransitionPresetDrag(
    event: ReactPointerEvent<HTMLButtonElement>,
    type: ClipTransitionType,
    durationSeconds: number,
  ) {
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    event.stopPropagation();

    const sourceElement = event.currentTarget;
    sourceElement.classList.add("dragging");
    setTransitionPresetDragVisual({ type, x: event.clientX, y: event.clientY });
    setTransitionDuration(durationSeconds);
    setTransitionDropTarget(null);
    transitionPresetDragRef.current = {
      type,
      durationSeconds,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      sourceElement,
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", handleMove, true);
      window.removeEventListener("pointerup", handleUp, true);
      window.removeEventListener("pointercancel", handleCancel, true);
      window.removeEventListener("blur", handleBlur);
      sourceElement.classList.remove("dragging");
      transitionPresetDragRef.current = null;
      setTransitionDropTarget(null);
      setTransitionPresetDragVisual(null);
    };

    const handleMove = (pointerEvent: PointerEvent) => {
      const drag = transitionPresetDragRef.current;
      if (!drag || drag.pointerId !== pointerEvent.pointerId) return;
      setTransitionPresetDragVisual({ type: drag.type, x: pointerEvent.clientX, y: pointerEvent.clientY });
      if (!drag.moved && Math.hypot(
        pointerEvent.clientX - drag.startX,
        pointerEvent.clientY - drag.startY,
      ) < 4) return;

      drag.moved = true;
      const resolved = resolveTransitionDropAtPoint(pointerEvent.clientX, pointerEvent.clientY);
      setTransitionDropTarget(resolved?.target ?? null);
    };

    const handleUp = (pointerEvent: PointerEvent) => {
      const drag = transitionPresetDragRef.current;
      if (!drag || drag.pointerId !== pointerEvent.pointerId) return;
      const didMove = drag.moved;
      const resolved = didMove
        ? resolveTransitionDropAtPoint(pointerEvent.clientX, pointerEvent.clientY)
        : null;
      cleanup();
      if (!didMove) return;

      if (!resolved) {
        setMessage("Drop the transition over a video track, near a cut between two adjacent clips.");
        return;
      }

      try {
        const nextTransition = createTimelineTransition(
          resolved.pair,
          drag.type,
          drag.durationSeconds,
          makeId(),
        );
        commitTransitions([...transitionsRef.current, nextTransition]);
        setSelectedTransitionId(nextTransition.id);
        setWorkspaceTab("transitions");
        setMessage(drag.type === "light-leak" ? "Light Leak added between clips." : drag.type === "dip-black" ? "Fade Through Black added between clips." : "Transition added between clips.");
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Could not add this transition.");
      }
    };

    const handleCancel = (pointerEvent: PointerEvent) => {
      const drag = transitionPresetDragRef.current;
      if (!drag || drag.pointerId !== pointerEvent.pointerId) return;
      cleanup();
    };

    const handleBlur = () => {
      if (transitionPresetDragRef.current?.pointerId === event.pointerId) cleanup();
    };

    window.addEventListener("pointermove", handleMove, true);
    window.addEventListener("pointerup", handleUp, true);
    window.addEventListener("pointercancel", handleCancel, true);
    window.addEventListener("blur", handleBlur);
  }

  function deleteTimelineTransition(transitionId: string) {
    commitTransitions(transitionsRef.current.filter((item) => item.id !== transitionId));
    if (selectedTransitionId === transitionId) setSelectedTransitionId(null);
    setTransitionTimelinePreview(null);
    setMessage("Transition removed.");
  }

  function deleteSelectedClip() {
    const ids = new Set(selectedClipIds.length ? selectedClipIds : selectedClipId ? [selectedClipId] : []);
    if (!ids.size) return;
    const next = [...ids].reduce((current, id) => removeClip(current, id), clipsRef.current);
    commitClips(next);
    setSelectedClipId(null);
    setSelectedClipIds([]);
    setPlayhead(Math.min(playhead, getTimelineDuration(next)));
    setMessage(`${ids.size} clip${ids.size === 1 ? "" : "s"} deleted.`);
  }
  function deleteSelectedTimelineItems() {
    const clipIds = new Set(selectedClipIds.length ? selectedClipIds : selectedClipId ? [selectedClipId] : []);
    const captionIds = new Set(selectedCaptionIds.length ? selectedCaptionIds : selectedCaptionId ? [selectedCaptionId] : []);
    if (selectedTransitionId && !clipIds.size && !captionIds.size) {
      deleteTimelineTransition(selectedTransitionId);
      return;
    }
    if (clipIds.size && captionIds.size) {
      const nextClips = clipsRef.current.filter((clip) => !clipIds.has(clip.id));
      const nextCaptions = captionsRef.current.filter((caption) => !captionIds.has(caption.id));
      commitTimelineItems(nextClips, nextCaptions);
      setSelectedClipId(null); setSelectedClipIds([]);
      setSelectedCaptionId(null); setSelectedCaptionIds([]);
      setPlayhead((current) => Math.min(current, Math.max(getTimelineDuration(nextClips), nextCaptions.reduce((end, cue) => Math.max(end, cue.end), 0))));
      setMessage(`Deleted ${clipIds.size} clips and ${captionIds.size} subtitles.`);
    } else if (clipIds.size) {
      deleteSelectedClip();
    } else if (captionIds.size) {
      deleteSelectedCaption();
    }
  }

  function moveClipToTrack(clipId: string, trackId: string, timelineStart: number) {
    try {
      const clip = clipsRef.current.find((item) => item.id === clipId);
      const mediaItem = clip ? mediaRef.current.find((item) => item.id === clip.mediaId) : undefined;
      const clipKind = clip && mediaItem ? trackKindForClip(clip, mediaItem) : trackKindForMedia(mediaItem?.kind ?? "video");
      if (!claimTrackKind(trackId, clipKind)) {
        setMessage("This track is already assigned to another media type.");
        return;
      }
      const next = moveClip(clipsRef.current, clipId, trackId, timelineStart);
      commitClips(next);
      setSelectedClipId(clipId);
      setMessage("Clip moved to the selected layer.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not move clip.");
    }
  }

  function handleClipTimeUpdate(clip: TimelineClip, sourceTime: number, isMaster: boolean) {
    if (!isMaster) return;
    const localTime = Math.max(0, Math.min(sourceTime - clip.sourceStart, getClipDuration(clip)));
    const next = clip.timelineStart + localTime;
    setPlayhead(Math.min(next, duration));
  }

  function togglePlayback() {
    const nextPlaying = !playing;
    if (!nextPlaying) {
      for (const element of videoRefs.current.values()) element.pause();
      for (const element of audioRefs.current.values()) element.pause();
      setPlaying(false);
      return;
    }

    const time = playhead;
    for (const clip of clipsRef.current) {
      if (time < clip.timelineStart || time >= getClipEnd(clip)) continue;
      const item = mediaRef.current.find((source) => source.id === clip.mediaId);
      const track = tracksRef.current.find((candidate) => candidate.id === (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID));
      if (!item || !track) continue;
      const targetTime = clip.sourceStart + Math.max(0, time - clip.timelineStart);

      const clipKind = getTimelineClipKind(clip, item);
      if (clipKind === "audio") {
        if (clip.audioEnabled === false || clip.audioMuted === true || track.audioEnabled === false) continue;
        const element = audioRefs.current.get(clip.id);
        if (!element) continue;
        if (Math.abs(element.currentTime - targetTime) > 0.75) {
          try { element.currentTime = targetTime; } catch { /* wait for metadata */ }
        }
        void element.play().catch(() => setMessage(`Could not play audio on ${track.name}.`));
      }
    }
    for (const clip of previewVisualClips) {
      const item = mediaRef.current.find((source) => source.id === clip.mediaId);
      const track = tracksRef.current.find((candidate) => candidate.id === (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID));
      if (!item || !track || getTimelineClipKind(clip, item) !== "video") continue;
      const element = videoRefs.current.get(clip.id);
      if (!element) continue;
      const activeTransitions = transitionTimelinePreview ?? transitionsRef.current;
      const activeTransition = getTimelineTransitionPreviewState(activeTransitions, clip.id, time);
      if (time < clip.timelineStart - 0.001 && activeTransition === null) {
        element.pause();
        if (element.readyState >= 1 && Math.abs(element.currentTime - clip.sourceStart) > 0.04) {
          try { element.currentTime = clip.sourceStart; } catch { /* wait for metadata */ }
        }
        continue;
      }
      const dipBlackHold = getTimelineDipBlackHoldState(clip, activeTransitions, time);
      const holdTransitionFrame = dipBlackHold !== null || isTransitionSourceExhausted(clip, activeTransitions, time, item.durationSeconds);
      const targetTime = dipBlackHold === "outgoing"
        ? Math.max(clip.sourceStart, clip.sourceEnd - 0.001)
        : getTimelineTransitionSourceTime(clip, activeTransitions, time, item.durationSeconds);
      if (holdTransitionFrame) {
        heldTransitionClipIdsRef.current.add(clip.id);
        element.pause();
        if (Math.abs(element.currentTime - targetTime) > 0.04) {
          try { element.currentTime = targetTime; } catch { /* wait for metadata */ }
        }
        continue;
      }
      const wasHeldForTransition = heldTransitionClipIdsRef.current.delete(clip.id);
      const seekTolerance = wasHeldForTransition ? 0.05 : activeTransition ? 0.12 : 0.75;
      if (Math.abs(element.currentTime - targetTime) > seekTolerance) {
        try { element.currentTime = targetTime; } catch { /* wait for metadata */ }
      }
      void element.play().catch(() => {
        setMessage(`Could not play video on ${track.name}.`);
        setPlaying(false);
      });
    }
    setPlaying(true);
  }

  useEffect(() => {
    for (const clip of activeClips) {
      const item = mediaRef.current.find((source) => source.id === clip.mediaId);
      if (!item) continue;
      const track = tracksRef.current.find((candidate) => candidate.id === (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID));
      if (!track) continue;
      const targetTime = clip.sourceStart + Math.max(0, playhead - clip.timelineStart);

      const clipKind = getTimelineClipKind(clip, item);
      if (clipKind === "audio") {
        // All enabled audio lanes play alongside the video and each other.
        const element = audioRefs.current.get(clip.id);
        if (!element) continue;
        if (clip.audioEnabled === false || clip.audioMuted === true || track.audioEnabled === false || !playing) {
          element.pause();
          continue;
        }
        // Do not chase the video playhead on every timeupdate; only correct real drift/seeks.
        if (Math.abs(element.currentTime - targetTime) > 0.75) {
          try { element.currentTime = targetTime; } catch { /* wait for metadata */ }
        }
        if (element.paused) {
          void element.play().catch(() => setMessage(`Could not play audio on ${track.name}.`));
        }
      }
    }
    for (const clip of previewVisualClips) {
      const item = mediaRef.current.find((source) => source.id === clip.mediaId);
      const track = tracksRef.current.find((candidate) => candidate.id === (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID));
      const element = videoRefs.current.get(clip.id);
      if (!item || !track || !element || getTimelineClipKind(clip, item) !== "video") continue;
      const activeTransitions = transitionTimelinePreview ?? transitionsRef.current;
      const activeTransition = getTimelineTransitionPreviewState(activeTransitions, clip.id, playhead);
      if (playhead < clip.timelineStart - 0.001 && activeTransition === null) {
        element.pause();
        if (element.readyState >= 1 && Math.abs(element.currentTime - clip.sourceStart) > 0.04) {
          try { element.currentTime = clip.sourceStart; } catch { /* wait for metadata */ }
        }
        continue;
      }
      const dipBlackHold = getTimelineDipBlackHoldState(clip, activeTransitions, playhead);
      const holdTransitionFrame = dipBlackHold !== null || isTransitionSourceExhausted(clip, activeTransitions, playhead, item.durationSeconds);
      const targetTime = dipBlackHold === "outgoing"
        ? Math.max(clip.sourceStart, clip.sourceEnd - 0.001)
        : getTimelineTransitionSourceTime(clip, activeTransitions, playhead, item.durationSeconds);
      if (holdTransitionFrame) {
        heldTransitionClipIdsRef.current.add(clip.id);
        if (Math.abs(element.currentTime - targetTime) > 0.04) {
          try { element.currentTime = targetTime; } catch { /* wait for metadata */ }
        }
        element.pause();
        continue;
      }
      const wasHeldForTransition = heldTransitionClipIdsRef.current.delete(clip.id);
      const seekTolerance = wasHeldForTransition ? 0.05 : activeTransition ? 0.12 : 0.75;
      if (Math.abs(element.currentTime - targetTime) > seekTolerance) {
        try { element.currentTime = targetTime; } catch { /* wait for metadata */ }
      }
      if (!playing) {
        element.pause();
        continue;
      }
      if (element.paused) {
        void element.play().catch(() => {
          setMessage(`Could not play video on ${track.name}.`);
          setPlaying(false);
        });
      }
    }
  }, [activeClips, previewVisualClips, playhead, playing, media, tracks]);

  useEffect(() => {
    if (!isTauri()) {
      setMediaTools({ ready: false, message: "Desktop app required for export" });
      return;
    }
    if (isAndroid) {
      setMediaTools({ ready: false, message: "Android export engine is not ready yet" });
      return;
    }
    let active = true;
    invoke<MediaToolsStatus>("get_media_tools_status")
      .then(() => { if (active) setMediaTools({ ready: true, message: "FFmpeg ready" }); })
      .catch(() => { if (active) setMediaTools({ ready: false, message: "Install FFmpeg + FFprobe for export" }); });
    return () => { active = false; };
  }, [isAndroid]);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlistenDownload: (() => void) | undefined;
    let unlistenTranscription: (() => void) | undefined;

    void refreshTranscriptionModels().catch((error) => {
      if (!disposed) setTranscriptionError(String(error));
    });
    void listen<{ modelId: string; receivedBytes: number; totalBytes: number; done: boolean }>(
      "transcription-model-progress",
      (event) => {
        const payload = event.payload;
        const progress = payload.totalBytes > 0
          ? Math.min(1, payload.receivedBytes / payload.totalBytes)
          : 0;
        setModelDownloadProgress({
          stage: payload.done ? "Model downloaded and verified" : "Downloading transcription model",
          progress,
          receivedBytes: payload.receivedBytes,
          totalBytes: payload.totalBytes,
        });
      },
    ).then((unlisten) => {
      if (disposed) unlisten(); else unlistenDownload = unlisten;
    }).catch((error) => {
      if (!disposed) setTranscriptionError(String(error));
    });
    void listen<{ stage: string; progress: number }>("transcription-progress", (event) => {
      setTranscriptionProgress({
        stage: event.payload.stage,
        progress: Math.max(0, Math.min(1, event.payload.progress)),
      });
    }).then((unlisten) => {
      if (disposed) unlisten(); else unlistenTranscription = unlisten;
    }).catch((error) => {
      if (!disposed) setTranscriptionError(String(error));
    });

    return () => {
      disposed = true;
      unlistenDownload?.();
      unlistenTranscription?.();
    };
  }, []);

  function copySelectedTimelineItems(): boolean {
    const clipIds = selectedClipIds.length
      ? new Set(selectedClipIds)
      : selectedClipId ? new Set([selectedClipId]) : new Set<string>();
    const captionIds = selectedCaptionIds.length
      ? new Set(selectedCaptionIds)
      : selectedCaptionId ? new Set([selectedCaptionId]) : new Set<string>();

    const copiedClips = clipsRef.current
      .filter((clip) => clipIds.has(clip.id))
      .map((clip) => {
        const source = mediaRef.current.find((item) => item.id === clip.mediaId);
        return { clip: { ...clip }, trackKind: trackKindForClip(clip, source) };
      });
    const copiedCaptions = captionsRef.current
      .filter((caption) => captionIds.has(caption.id))
      .map((caption) => ({ ...caption }));

    if (!copiedClips.length && !copiedCaptions.length) return false;
    timelineClipboardRef.current = { clips: copiedClips, captions: copiedCaptions };

    const parts = [
      copiedClips.length ? `${copiedClips.length} clip${copiedClips.length === 1 ? "" : "s"}` : "",
      copiedCaptions.length ? `${copiedCaptions.length} subtitle${copiedCaptions.length === 1 ? "" : "s"}` : "",
    ].filter(Boolean);
    setMessage(`Copied ${parts.join(" and ")}.`);
    return true;
  }

  function pasteCopiedTimelineItems(): boolean {
    const copied = timelineClipboardRef.current;
    if (!copied.clips.length && !copied.captions.length) return false;

    const sourceAnchor = Math.min(
      ...copied.clips.map(({ clip }) => clip.timelineStart),
      ...copied.captions.map((caption) => caption.start),
    );
    const nextTracks = [...tracksRef.current];
    const targetTrackIds = new Map<string, string>();

    const getTargetTrackId = (sourceTrackId: string, kind: TrackKind): string => {
      const key = `${kind}:${sourceTrackId}`;
      const known = targetTrackIds.get(key);
      if (known) return known;

      const existing = nextTracks.find((track) =>
        track.id === sourceTrackId && track.kind === kind
      );
      if (existing) {
        targetTrackIds.set(key, existing.id);
        return existing.id;
      }

      const prefix = trackPrefix(kind);
      let number = 1;
      while (nextTracks.some((track) => track.name === `${prefix} ${number}`)) number += 1;
      const created = { ...createTrack(kind), name: `${prefix} ${number}` };
      nextTracks.push(created);
      targetTrackIds.set(key, created.id);
      return created.id;
    };

    for (const entry of copied.clips) {
      getTargetTrackId(entry.clip.trackId ?? DEFAULT_VIDEO_TRACK_ID, entry.trackKind);
    }
    for (const caption of copied.captions) {
      getTargetTrackId(caption.trackId, "caption");
    }

    let pasteStart = Math.max(0, playhead);
    for (let attempt = 0; attempt < 200; attempt += 1) {
      let nextPasteStart = pasteStart;
      let hasCollision = false;

      for (const entry of copied.clips) {
        const sourceTrackId = entry.clip.trackId ?? DEFAULT_VIDEO_TRACK_ID;
        const targetTrackId = targetTrackIds.get(`${entry.trackKind}:${sourceTrackId}`)!;
        const offset = entry.clip.timelineStart - sourceAnchor;
        const start = pasteStart + offset;
        const end = start + getClipDuration(entry.clip);
        for (const existing of clipsRef.current) {
          if ((existing.trackId ?? DEFAULT_VIDEO_TRACK_ID) !== targetTrackId) continue;
          if (start < getClipEnd(existing) - 0.001 && end > existing.timelineStart + 0.001) {
            hasCollision = true;
            nextPasteStart = Math.max(nextPasteStart, getClipEnd(existing) - offset + 0.02);
          }
        }
      }

      for (const caption of copied.captions) {
        const targetTrackId = targetTrackIds.get(`caption:${caption.trackId}`)!;
        const offset = caption.start - sourceAnchor;
        const start = pasteStart + offset;
        const end = pasteStart + caption.end - sourceAnchor;
        for (const existing of captionsRef.current) {
          if (existing.trackId !== targetTrackId) continue;
          if (start < existing.end - 0.001 && end > existing.start + 0.001) {
            hasCollision = true;
            nextPasteStart = Math.max(nextPasteStart, existing.end - offset + 0.02);
          }
        }
      }

      if (!hasCollision) break;
      pasteStart = Math.max(nextPasteStart, pasteStart + 0.02);
    }

    const pastedCompoundIds = new Map<string, string>();
    const pastedClips = copied.clips.map(({ clip, trackKind }) => {
      const sourceTrackId = clip.trackId ?? DEFAULT_VIDEO_TRACK_ID;
      let compoundId: string | undefined;
      if (clip.compoundId) {
        compoundId = pastedCompoundIds.get(clip.compoundId);
        if (!compoundId) {
          compoundId = makeId();
          pastedCompoundIds.set(clip.compoundId, compoundId);
        }
      }
      return {
        ...clip,
        ...(compoundId ? { compoundId } : {}),
        id: makeId(),
        trackId: targetTrackIds.get(`${trackKind}:${sourceTrackId}`)!,
        timelineStart: pasteStart + clip.timelineStart - sourceAnchor,
        effects: clip.effects?.map((effect) => ({ ...effect, id: makeId() })),
      };
    });
    const pastedCaptions = copied.captions.map((caption) => ({
      ...caption,
      id: makeId(),
      trackId: targetTrackIds.get(`caption:${caption.trackId}`)!,
      start: pasteStart + caption.start - sourceAnchor,
      end: pasteStart + caption.end - sourceAnchor,
    }));

    if (nextTracks.length !== tracksRef.current.length) syncTracks(nextTracks);
    commitTimelineItems(
      [...clipsRef.current, ...pastedClips],
      [...captionsRef.current, ...pastedCaptions],
    );
    setSelectedClipIds(pastedClips.map((clip) => clip.id));
    setSelectedClipId(pastedClips.at(-1)?.id ?? null);
    setSelectedCaptionIds(pastedCaptions.map((caption) => caption.id));
    setSelectedCaptionId(pastedCaptions.at(-1)?.id ?? null);
    setSelectedTransitionId(null);
    setPlayhead(pasteStart);
    const parts = [
      pastedClips.length ? `${pastedClips.length} clip${pastedClips.length === 1 ? "" : "s"}` : "",
      pastedCaptions.length ? `${pastedCaptions.length} subtitle${pastedCaptions.length === 1 ? "" : "s"}` : "",
    ].filter(Boolean);
    setMessage(`Pasted ${parts.join(" and ")}.`);
    return true;
  }
  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (transformTab === "crop" && key === "enter" && cropSelectionRect) {
        event.preventDefault();
        applyCropSelection();
        return;
      }
      if (transformTab === "crop" && key === "escape") {
        event.preventDefault();
        setCropSelectionRect(null);
        setMessage("Crop selection cleared. Drag over the preview to draw a new crop frame.");
        return;
      }
      const target = event.target as HTMLElement | null;
      const isTextEntry = target && (
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
        target.isContentEditable ||
        target.closest('[contenteditable="true"]') !== null
      );
      if (isTextEntry || event.repeat) return;

      const commandKey = (event.ctrlKey || event.metaKey) && !event.altKey;
      if (commandKey && key === "c") {
        if (copySelectedTimelineItems()) event.preventDefault();
        return;
      }
      if (commandKey && key === "v") {
        if (pasteCopiedTimelineItems()) event.preventDefault();
        return;
      }
      if (!event.ctrlKey && !event.metaKey && !event.altKey && (key === "delete" || key === "backspace")) {
        if (selectedCaptionId || selectedClipId || selectedTransitionId) {
          event.preventDefault();
          deleteSelectedTimelineItems();
        }
        return;
      }
      if (!(event.ctrlKey || event.metaKey)) return;
      if (key === "z") {
        event.preventDefault();
        if (event.shiftKey) redoTimeline(); else undoTimeline();
      } else if (key === "y") {
        event.preventDefault();
        redoTimeline();
      } else if (key === "s" && !event.shiftKey) {
        event.preventDefault();
        void saveProject();
      } else if (key === "o") {
        event.preventDefault();
        void openProject();
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [historyState, projectName, projectId, projectCreatedAt, projectPath, exportSettings, selectedClipId, selectedClipIds, selectedCaptionId, selectedCaptionIds, selectedTransitionId, clips, captions, playhead, transformTab, cropSelectionRect]);

  async function importSrtFile() {
    if (!isTauri()) return;
    try {
      const selectedPath = await open({
        multiple: false,
        directory: false,
        filters: [{ name: "SubRip subtitles", extensions: ["srt"] }],
      });
      if (typeof selectedPath !== "string") return;
      const contents = await invoke<string>("load_subtitle_file", { path: selectedPath });
      const track = ensureCaptionTrack();
      const imported = parseSrt(contents, track.id).map((caption) => ({
        ...caption,
        styleId: defaultCaptionStyleId,
      }));
      if (!imported.length) {
        setMessage("No valid subtitle cues were found in that SRT file.");
        return;
      }
      commitCaptions([...captionsRef.current, ...imported]);
      setSelectedCaptionId(imported[0].id);
      setSelectedCaptionIds([imported[0].id]);
      setSelectedClipId(null);
      setPlayhead(imported[0].start);
      setWorkspaceTab("captions");
      setCaptionSection("captions");
      setMessage(`Imported ${imported.length} subtitles from ${selectedPath.split(/[\\/]/).pop()}.`);
    } catch (error) {
      setMessage("Could not import SRT subtitles: " + String(error));
    }
  }

  async function exportSrtFile() {
    if (!isTauri()) return;
    if (!captionsRef.current.length) {
      setMessage("Add or generate captions before exporting SRT.");
      return;
    }
    try {
      const defaultName = projectName.replace(/[\\/:*?"<>|]/g, "_") + "_captions.srt";
      const selectedPath = await save({
        defaultPath: defaultName,
        filters: [{ name: "SubRip subtitles", extensions: ["srt"] }],
      });
      if (!selectedPath) return;
      const path = selectedPath.toLowerCase().endsWith(".srt") ? selectedPath : selectedPath + ".srt";
      await invoke("save_subtitle_file", {
        path,
        contents: serializeSrt(captionsRef.current),
      });
      setMessage("Subtitles exported: " + path);
    } catch (error) {
      setMessage("Could not export SRT subtitles: " + String(error));
    }
  }

  async function deleteSelectedTranscriptionModel() {
    if (!isTauri()) return;
    const selected = transcriptionModels.find((model) => model.id === selectedTranscriptionModelId);
    if (!selected?.downloaded) return;
    if (!window.confirm(`Remove the downloaded ${selected.label} model from this device? This only deletes the model file.`)) return;
    try {
      await invoke("delete_transcription_model", { modelId: selectedTranscriptionModelId });
      await refreshTranscriptionModels();
      setModelDownloadProgress(null);
      setTranscriptionError("");
      setMessage(`${selected.label} was removed from this device.`);
    } catch (error) {
      setTranscriptionError(String(error));
    }
  }

  async function cancelModelDownload() {
    if (!isTauri()) return;
    try {
      await invoke("cancel_transcription_model_download");
      setMessage("Cancelling model download…");
    } catch (error) {
      setTranscriptionError(String(error));
    }
  }

  async function cancelAutoTranscription() {
    if (!isTauri()) return;
    try {
      await invoke("cancel_transcription");
      setMessage("Cancelling transcription…");
    } catch (error) {
      setTranscriptionError(String(error));
    }
  }

  async function refreshTranscriptionModels() {
    if (!isTauri()) return;
    const info = await invoke<TranscriptionModelsResponse>("get_transcription_models");
    setTranscriptionModels(info.models);
    setActiveTranscriptionModelId(info.activeModelId);
    setSelectedTranscriptionModelId((current) =>
      info.models.some((model) => model.id === current) ? current : info.activeModelId,
    );
  }

  async function activateTranscriptionModel() {
    const selected = transcriptionModels.find((model) => model.id === selectedTranscriptionModelId);
    if (!selected?.downloaded) {
      setTranscriptionError("Download this model before selecting it.");
      return;
    }
    try {
      await invoke("set_active_transcription_model", { modelId: selectedTranscriptionModelId });
      await refreshTranscriptionModels();
      setTranscriptionError("");
      setMessage(`${selected.label} is now the active transcription model.`);
    } catch (error) {
      setTranscriptionError(String(error));
    }
  }

  async function downloadSelectedTranscriptionModel() {
    if (!isTauri() || !selectedTranscriptionModelId) return;
    setIsDownloadingModel(true);
    setModelDownloadProgress({ stage: "Starting model download", progress: 0 });
    setTranscriptionError("");
    try {
      await invoke("download_transcription_model", { modelId: selectedTranscriptionModelId });
      await refreshTranscriptionModels();
      setMessage("Transcription model downloaded and verified.");
      setModelDownloadProgress({ stage: "Download complete", progress: 1 });
    } catch (error) {
      setTranscriptionError(String(error));
      setModelDownloadProgress(null);
    } finally {
      setIsDownloadingModel(false);
    }
  }

  async function generateAutoCaptions() {
    if (!isTauri()) {
      setTranscriptionError("Auto Captions are available in the desktop app.");
      return;
    }
    const selectedIds = selectedClipIds.length ? selectedClipIds : selectedClip ? [selectedClip.id] : [];
    const clipsToTranscribe = selectedIds
      .map((id) => clipsRef.current.find((clip) => clip.id === id))
      .filter((clip): clip is TimelineClip => Boolean(clip))
      .map((clip) => ({ clip, media: mediaRef.current.find((item) => item.id === clip.mediaId) }))
      .filter((entry): entry is { clip: TimelineClip; media: MediaItem } =>
        Boolean(entry.media && (entry.media.kind === "video" || entry.media.kind === "audio"))
      );

    if (!clipsToTranscribe.length) {
      setTranscriptionError("Select one or more video/audio clips or split segments on the timeline first.");
      return;
    }
    if (clipsToTranscribe.some(({ media: item }) => !item.path)) {
      setTranscriptionError("Re-import every selected source with the desktop file picker before transcribing.");
      return;
    }
    const model = transcriptionModels.find((item) => item.id === selectedTranscriptionModelId);
    if (!model?.downloaded) {
      setTranscriptionError("Download the selected transcription model first.");
      return;
    }

    setIsTranscribing(true);
    setTranscriptionProgress({ stage: "Preparing audio", progress: 0 });
    setTranscriptionError("");
    setPlaying(false);
    try {
      if (activeTranscriptionModelId !== selectedTranscriptionModelId) {
        await invoke("set_active_transcription_model", { modelId: selectedTranscriptionModelId });
        setActiveTranscriptionModelId(selectedTranscriptionModelId);
      }
      const track = ensureCaptionTrack();
      const generatedCaptions: CaptionCue[] = [];
      let clipsWithSpeech = 0;

      for (let index = 0; index < clipsToTranscribe.length; index += 1) {
        const { clip, media: source } = clipsToTranscribe[index];
        setTranscriptionProgress({
          stage: `Transcribing segment ${index + 1} of ${clipsToTranscribe.length}: ${source.fileName}`,
          progress: index / clipsToTranscribe.length,
        });
        const result = await invoke<NativeTranscriptionSegment[]>("transcribe_audio", {
          request: {
            mediaPath: source.path,
            sourceStart: clip.sourceStart,
            durationSeconds: getClipDuration(clip),
            modelId: selectedTranscriptionModelId,
            language: transcriptionLanguage,
          },
        });
        if (!result.length) continue;

        clipsWithSpeech += 1;
        generatedCaptions.push(...result.map((segment) => {
          const start = clip.timelineStart + Math.max(0, segment.start);
          return {
            ...createCaptionCue(track.id, start, segment.text),
            end: clip.timelineStart + Math.max(segment.end, segment.start + 0.05),
            styleId: defaultCaptionStyleId,
          };
        }));
        setTranscriptionProgress({
          stage: `Processed segment ${index + 1} of ${clipsToTranscribe.length}`,
          progress: (index + 1) / clipsToTranscribe.length,
        });
      }

      if (!generatedCaptions.length) {
        setTranscriptionProgress(null);
        setTranscriptionError("No speech was detected in the selected clips.");
        return;
      }
      commitCaptions([...captionsRef.current, ...generatedCaptions]);
      setSelectedClipId(null);
      setSelectedClipIds([]);
      setSelectedCaptionId(generatedCaptions[0]?.id ?? null);
      setSelectedCaptionIds(generatedCaptions.map((caption) => caption.id));
      setWorkspaceTab("captions");
      setCaptionSection("captions");
      setTranscriptionProgress({ stage: "Captions generated", progress: 1 });
      setMessage(
        `Generated ${generatedCaptions.length} captions from ${clipsWithSpeech} of ${clipsToTranscribe.length} selected segments using ${model.label}.`
      );
    } catch (error) {
      setTranscriptionError(String(error));
      setTranscriptionProgress(null);
    } finally {
      setIsTranscribing(false);
      void refreshTranscriptionModels().catch(() => undefined);
    }
  }

  async function startExport() {
    if (!mediaTools.ready || !isTauri()) {
      setMessage("Install FFmpeg and FFprobe and use the desktop app to export.");
      return;
    }
    const usedMediaIds = new Set(clipsRef.current.map((clip) => clip.mediaId));
    const usedMedia = mediaRef.current.filter((item) => usedMediaIds.has(item.id));
    if (!usedMedia.length || clipsRef.current.length === 0) {
      setMessage("Add media to the timeline before exporting.");
      return;
    }
    if (usedMedia.some((item) => !item.path)) {
      setMessage("Re-import browser-only media using the desktop file picker before exporting.");
      return;
    }
    const visualTimelineClips = clipsRef.current
      .map((clip) => ({ clip, source: mediaRef.current.find((item) => item.id === clip.mediaId) }))
      .filter((entry): entry is { clip: TimelineClip; source: MediaItem } =>
        Boolean(entry.source && getTimelineClipKind(entry.clip, entry.source) !== "audio"),
      );
    if (exportSettings.mode === "video" && visualTimelineClips.length === 0) {
      setMessage("Video export needs at least one video or image clip on a visual track.");
      return;
    }

    const extension = exportSettings.mode === "audio" ? exportSettings.audioFormat : exportSettings.format;
    const firstVideo = visualTimelineClips.find((entry) =>
      getTimelineClipKind(entry.clip, entry.source) === "video",
    )?.source;
    const defaultStem = (firstVideo?.fileName ?? visualTimelineClips[0]?.source?.fileName ?? projectName).replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]/g, "_");
    const filters = exportSettings.mode === "audio"
      ? [{ name: `${extension.toUpperCase()} audio`, extensions: [extension] }]
      : [{ name: `${extension.toUpperCase()} video`, extensions: [extension] }];
    let unlistenExportProgress: (() => void) | null = null;
    try {
      const selectedPath = await save({ defaultPath: `${defaultStem}_edited.${extension}`, filters });
      if (!selectedPath) return;
      const outputPath = selectedPath.toLowerCase().endsWith(`.${extension}`) ? selectedPath : selectedPath + `.${extension}`;
      const source = firstVideo ?? visualTimelineClips[0]?.source;
      const size = getExportDimensions(
        ratio,
        exportSettings.resolution,
        source ? { width: source.width, height: source.height } : undefined,
      );
      const fps = exportSettings.fps === "original"
        ? null
        : exportSettings.fps === "custom"
          ? exportSettings.customFps
          : Number(exportSettings.fps);
      const previewWidth = Math.max(1, previewFrameRef.current?.clientWidth ?? size.width);
      const captionScale = size.width / previewWidth;
      const measureCanvas = document.createElement("canvas").getContext("2d");
      const exportCaptions = exportSettings.mode === "video"
        ? [...captionsRef.current]
          .filter((caption) => tracksRef.current.find((track) => track.id === caption.trackId)?.visible !== false)
          .sort((a, b) =>
            orderedTracks.findIndex((track) => track.id === b.trackId) -
            orderedTracks.findIndex((track) => track.id === a.trackId)
          )
          .filter((caption) => caption.text.trim() && caption.end > caption.start)
          .map((caption) => {
            const style = getCaptionStyle(captionStyles, caption.styleId);
            const horizontalPadding = style.backgroundOpacity > 0 ? 24 : 12;
            const maxTextWidth = Math.max(32, previewWidth * 0.92 - horizontalPadding);
            return {
              start: caption.start,
              end: caption.end,
              text: wrapCaptionTextForExport(
                style.textCase === "upper" ? caption.text.toUpperCase() : caption.text,
                style, maxTextWidth, measureCanvas,
              ),
              styleId: style.id,
            };
          })
        : [];
      const exportCaptionStyles = exportSettings.mode === "video"
        ? captionStyles.map((style) => ({
            id: style.id,
            fontFamily: style.fontFamily,
            fontSize: style.fontSize * captionScale,
            color: style.color,
            backgroundColor: style.backgroundColor,
            backgroundOpacity: style.backgroundOpacity,
            outlineColor: style.outlineColor,
            outlineWidth: style.outlineWidth * captionScale,
            bold: style.bold,
            italic: style.italic,
            alignment: style.alignment,
            positionY: style.positionY,
          }))
        : [];
      exportingRef.current = true;
      setExporting(true);
      setExportProgress({ phase: "preparing", percent: 0, elapsedSeconds: 0, remainingSeconds: null, speed: null });
      setMessage("Exporting with FFmpeg…");
      unlistenExportProgress = await listen<ExportProgress>("export-progress", (event) => setExportProgress(event.payload));
      const result = await invoke<ExportResponse>("export_timeline", {
        request: {
          captions: exportCaptions,
          captionStyles: exportCaptionStyles,
          media: usedMedia.map((item) => ({
            id: item.id,
            path: item.path,
            kind: item.kind,
            durationSeconds: item.durationSeconds,
          })),
          clips: clipsRef.current.map((clip) => {
            const track = tracksRef.current.find((item) => item.id === (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID));
            const trackKind = track?.kind ?? "video";
            return {
              mediaId: clip.mediaId,
              trackId: clip.trackId ?? DEFAULT_VIDEO_TRACK_ID,
              trackKind,
              trackOrder: Math.max(0, orderedTracks.length - 1 - orderedTracks.findIndex((item) => item.id === (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID))),
              videoEnabled: track?.visible !== false,
              audioEnabled: clip.audioEnabled !== false && clip.audioMuted !== true && track?.audioEnabled !== false,
              audioVolume: clip.audioVolume ?? 100,
              opacity: clip.opacity ?? 1,
              keyframes: clip.keyframes ?? [],
              audioFadeInSeconds: clip.audioFadeInSeconds ?? 0,
              audioFadeOutSeconds: clip.audioFadeOutSeconds ?? 0,
              sourceStart: clip.sourceStart,
              sourceEnd: clip.sourceEnd,
              timelineStart: clip.timelineStart,
              fitMode: clip.crop?.fitMode ?? "fit",
              zoom: clip.crop?.zoom ?? 1,
              rotationDegrees: clip.crop?.rotation ?? 0,
              mirrorHorizontal: clip.crop?.mirrorHorizontal ?? false,
              positionX: clip.crop?.positionX ?? 50,
              positionY: clip.crop?.positionY ?? 50,
              cropMask: clip.cropMask ?? null,
              overlayScale: clip.overlay?.scale ?? DEFAULT_IMAGE_OVERLAY.scale,
              overlayPositionX: clip.overlay?.positionX ?? DEFAULT_IMAGE_OVERLAY.positionX,
              overlayPositionY: clip.overlay?.positionY ?? DEFAULT_IMAGE_OVERLAY.positionY,
              overlayOffsetX: clip.overlay?.offsetX ?? 0,
              overlayOffsetY: clip.overlay?.offsetY ?? 0,
              effects: (clip.effects ?? []).map((effect) => ({
                effectType: effect.type,
                intensity: effect.intensity,
              })),
              id: clip.id,
              transitionToClipId: transitionsRef.current.find((item) => item.fromClipId === clip.id)?.toClipId ?? null,
              transitionType: transitionsRef.current.find((item) => item.fromClipId === clip.id)?.type ?? null,
              transitionDurationSeconds: transitionsRef.current.find((item) => item.fromClipId === clip.id)?.durationSeconds ?? null,
              transitionWarmth: transitionsRef.current.find((item) => item.fromClipId === clip.id)?.warmth ?? null,
            };
          }),
          outputPath,
          width: size.width,
          height: size.height,
          fps,
          format: exportSettings.format,
          mode: exportSettings.mode,
          audioFormat: exportSettings.audioFormat,
        },
      });
      setExportProgress((current) => current ? { ...current, phase: "complete", percent: 100, remainingSeconds: 0, speed: null } : { phase: "complete", percent: 100, elapsedSeconds: 0, remainingSeconds: 0, speed: null });
      setMessage("Export complete: " + result.outputPath);
    } catch (error) {
      setExportProgress((current) => current ? { ...current, phase: "failed" } : null);
      setMessage("Export failed: " + String(error));
    } finally {
      unlistenExportProgress?.();
      exportingRef.current = false;
      setExporting(false);
      void processAutomaticProxyQueue();
    }
  }

  function mediaIcon(kind?: MediaKind) {
    return kind === "image" ? "▧" : kind === "audio" ? "♫" : "▤";
  }
  function trackLabel(track: ProjectTrack) {
    return track.name.toUpperCase();
  }
  function isTrackVisible(trackId: string) {
    return tracks.find((track) => track.id === trackId)?.visible !== false;
  }

  function markVisualClipReady(clipId: string, ready: boolean) {
    setReadyVisualClipIds((current) => {
      if (current.has(clipId) === ready) return current;
      const next = new Set(current);
      if (ready) next.add(clipId);
      else next.delete(clipId);
      return next;
    });
  }

  function revealFullscreenControls() {
    setFullscreenControlsVisible(true);
    if (fullscreenControlsTimerRef.current !== null) {
      window.clearTimeout(fullscreenControlsTimerRef.current);
    }
    fullscreenControlsTimerRef.current = window.setTimeout(
      () => setFullscreenControlsVisible(false),
      2200,
    );
  }

  function handlePreviewPointerMove() {
    if (previewFullscreen) revealFullscreenControls();
  }

  function selectWorkspaceTab(tab: "media" | "captions" | "transitions" | "effects") {
    setWorkspaceTab(tab);
    setMobileInspectorOpen(false);
    setMobilePanelOpen(isAndroid);
  }

  async function togglePreviewFullscreen() {
    const player = previewPlayerRef.current;
    if (!player) return;
    try {
      if (document.fullscreenElement === player) {
        await document.exitFullscreen();
      } else {
        await player.requestFullscreen();
        revealFullscreenControls();
      }
    } catch (error) {
      setMessage("Could not toggle fullscreen preview: " + String(error));
    }
  }

  return (
    <main className={isAndroid ? "app-shell mobile-app" : "app-shell"}>
      {timelineContextMenu && (() => {
        const contextClip = clips.find((clip) => clip.id === timelineContextMenu.clipId);
        const contextMedia = contextClip
          ? media.find((item) => item.id === contextClip.mediaId)
          : undefined;
        if (!contextClip) return null;
        const contextClipIds = expandCompoundClipIds(clips, timelineContextMenu.clipIds);
        const contextClips = clips.filter((clip) => contextClipIds.includes(clip.id));
        const firstCompoundId = contextClips[0]?.compoundId;
        const isOneCompoundGroup = Boolean(firstCompoundId) &&
          contextClips.length > 1 &&
          contextClips.every((clip) => clip.compoundId === firstCompoundId);
        const canCompound = contextClips.length > 1 && !isOneCompoundGroup;
        const canUncompound = isOneCompoundGroup;
        const isVideoClip = Boolean(contextMedia && getTimelineClipKind(contextClip, contextMedia) === "video");
        const canExtractAudio = isVideoClip && contextClip.audioEnabled !== false;
        if (!canCompound && !canUncompound && !isVideoClip) return null;
        return <div
          className="timeline-context-menu-backdrop"
          onPointerDown={() => setTimelineContextMenu(null)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setTimelineContextMenu(null);
          }}
        >
          <div
            className="timeline-context-menu"
            role="menu"
            style={{ left: `${timelineContextMenu.left}px`, top: `${timelineContextMenu.top}px` }}
            onPointerDown={(event) => event.stopPropagation()}
            onContextMenu={(event) => event.preventDefault()}
          >
            <span className="timeline-context-menu-heading">CLIP ACTIONS</span>
            {canCompound && <button
              type="button"
              role="menuitem"
              onClick={() => {
                const clipIds = timelineContextMenu.clipIds;
                setTimelineContextMenu(null);
                compoundSelectedTimelineClips(clipIds);
              }}
            >
              <span>▧</span>
              <strong>Compound Clip</strong>
              <small>Group {contextClipIds.length} selected clips together</small>
            </button>}
            {canUncompound && <button
              type="button"
              role="menuitem"
              onClick={() => {
                const clipIds = timelineContextMenu.clipIds;
                setTimelineContextMenu(null);
                uncompoundSelectedTimelineClips(clipIds);
              }}
            >
              <span>▤</span>
              <strong>Uncompound Clip</strong>
              <small>Separate the compound group into its original clips</small>
            </button>}
            {isVideoClip && <button
              type="button"
              role="menuitem"
              disabled={!canExtractAudio}
              onClick={() => {
                const clipId = timelineContextMenu.clipId;
                setTimelineContextMenu(null);
                extractAudioFromTimelineClip(clipId);
              }}
            >
              <span>♫</span>
              <strong>Extract audio</strong>
              {canExtractAudio
                ? <small>Separate sound onto an audio track</small>
                : <small>Audio already extracted</small>}
            </button>}
          </div>
        </div>;
      })()}
      {transitionPresetDragVisual && (
        <div className="transition-drag-ghost" aria-hidden="true" style={{
          left: `${transitionPresetDragVisual.x + 16}px`,
          top: `${transitionPresetDragVisual.y + 16}px`,
        }}>
          <span className="transition-preset-preview">◑</span>
          <span className="transition-drag-ghost-copy">
            <strong>Dissolve</strong>
            <small>Release on a video cut</small>
          </span>
          <span className="transition-drag-ghost-grip">⠿</span>
        </div>
      )}
      {showHome ? (
        <section className="welcome-screen">
          <header className="welcome-topbar">
            <div className="brand"><span className="brand-mark"><span /></span>EasyVideoCut</div>
            <div className="welcome-topbar-meta"><span>{isAndroid ? "MOBILE VIDEO EDITOR" : "DESKTOP VIDEO EDITOR"}</span><span>0.1.0</span></div>
          </header>
          <div className="welcome-content">
            <div className="welcome-hero">
              <div className="welcome-intro">
                <div className="welcome-eyebrow"><span /> YOUR EDITING WORKSPACE</div>
                <h1>Ready for your next cut?</h1>
                <p>Pick up where you left off, or start with a fresh timeline.</p>
              </div>
              <div className="welcome-actions">
                <button type="button" className="welcome-action-card welcome-action-primary" onClick={startNewProject}>
                  <span className="welcome-action-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></span>
                  <span className="welcome-action-copy"><strong>New Project</strong><small>Start with an empty timeline</small></span>
                  <span className="welcome-action-arrow">↗</span>
                </button>
                {!isAndroid && <button type="button" className="welcome-action-card" onClick={() => void openProject()} disabled={!isTauri()}>
                  <span className="welcome-action-icon folder"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H10l2 2h6.5A2.5 2.5 0 0 1 21 9.5v8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z" /><path d="M3.5 10h17" /></svg></span>
                  <span className="welcome-action-copy"><strong>Open Project</strong><small>Open an existing .evc file</small></span>
                  <span className="welcome-action-arrow">↗</span>
                </button>}
                {!isAndroid && hasActiveProject && <button type="button" className="welcome-continue" onClick={() => setShowHome(false)}>
                  <span>Continue editing</span><strong>{projectName}</strong><span className="welcome-action-arrow">→</span>
                </button>}
              </div>
            </div>

            <section className="welcome-recent">
              <div className="welcome-section-heading">
                <div><span className="welcome-eyebrow">YOUR WORK</span><h2>Recent Projects</h2></div>
                <span className="welcome-recent-count">{recentProjects.length}</span>
              </div>
              {recentProjects.length ? (
                <div className="recent-projects-list">
                  {recentProjects.map((project) => (
                    <button type="button" className="recent-project-card" key={project.path} onClick={() => void openRecentProject(project.path)}>
                      <span className="recent-project-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4.5h10l6 6v9H4z" /><path d="M14 4.5v6h6M7.5 15h9M7.5 18h6" /></svg></span>
                      <span className="recent-project-details"><strong>{project.name}</strong><small>{getRecentProjectLocation(project.path)}</small></span>
                      <span className="recent-project-date">{formatRecentProjectDate(project.lastOpenedAt)}</span>
                      <span className="recent-project-arrow">↗</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="recent-projects-empty">
                  <span className="recent-empty-icon">◷</span>
                  <div><strong>No recent projects yet</strong><span>Projects you open or save will appear here for quick access.</span></div>
                </div>
              )}
            </section>
            <div className="welcome-footnote"><span>EasyVideoCut</span><i /> Your projects stay on your device.</div>
          </div>
        </section>
      ) : (
      <>
      <header className="topbar topbar-layered">
        <div className="topbar-brand-row">
          <button
            type="button"
            className="brand brand-home brand-compact"
            onClick={() => { setPlaying(false); setShowHome(true); }}
            title="Back to start screen"
          >
            <span className="brand-mark"><span /></span>
            <span>EasyVideoCut</span>
          </button>
          <span className="brand-rail-label">VIDEO EDITING STUDIO</span>
          <div className="topbar-project-actions">
            <div className="project-name">
              <input aria-label="Project name" value={projectName} onChange={(event) => setProjectName(event.target.value)} />
              <span className="save-state">{projectPath ? "Saved project" : "Unsaved project"}</span>
            </div>
            <button className="project-action" onClick={() => void openProject()} disabled={!isTauri() || isAndroid} title="Open project (Ctrl+O)">Open</button>
            <button className="project-action" onClick={() => void saveProject()} disabled={!isTauri() || isAndroid} title="Save project (Ctrl+S)">Save</button>
            <button className="export-button" onClick={() => setExportDialogOpen(true)} disabled={isAndroid || !clips.length || !mediaTools.ready || exporting} title={isAndroid ? "Android export is being prepared" : "Export video"}>
              {exporting ? "Exporting…" : "Export"}
            </button>
          </div>
        </div>
        <div className="topbar-menu-row">
          <nav className="workspace-nav" aria-label="Workspace tools">
            <button type="button" className={workspaceTab === "media" ? "workspace-tab active" : "workspace-tab"} aria-current={workspaceTab === "media" ? "page" : undefined} onClick={() => selectWorkspaceTab("media")}>
              <span className="workspace-tab-icon" aria-hidden="true">▧</span> Media
            </button>
            <button type="button" className={workspaceTab === "captions" ? "workspace-tab active" : "workspace-tab"} aria-current={workspaceTab === "captions" ? "page" : undefined} onClick={() => selectWorkspaceTab("captions")}>
              <span className="workspace-tab-icon" aria-hidden="true">◷</span> Captions
            </button>
            <button
              type="button"
              className={workspaceTab === "transitions" ? "workspace-tab active" : "workspace-tab"}
              aria-current={workspaceTab === "transitions" ? "page" : undefined}
              onClick={() => selectWorkspaceTab("transitions")}
            >
              <span className="workspace-tab-icon" aria-hidden="true">⇄</span> Transitions
            </button>
            <button
              type="button"
              className={workspaceTab === "effects" ? "workspace-tab active" : "workspace-tab"}
              aria-current={workspaceTab === "effects" ? "page" : undefined}
              onClick={() => selectWorkspaceTab("effects")}
            >
              <span className="workspace-tab-icon" aria-hidden="true">✧</span> Effects
            </button>
          </nav>
          <button type="button" className="mobile-properties-button" aria-expanded={mobileInspectorOpen} onClick={() => { setMobilePanelOpen(false); setMobileInspectorOpen((open) => !open); }}>Properties</button>
          <span className="topbar-menu-caption">EDITING WORKSPACE</span>
        </div>
      </header>

      <div
        ref={workspaceRef}
        className={`workspace${mobilePanelOpen ? " mobile-panel-open" : ""}${mobileInspectorOpen ? " mobile-inspector-open" : ""}`}
        style={isAndroid ? undefined : { gridTemplateColumns: `minmax(155px, min(${mediaPanelWidth}px, 36vw)) 7px minmax(230px, 1fr) 7px minmax(170px, min(${inspectorPanelWidth}px, 28vw))` }}
      >
        {isAndroid && (mobilePanelOpen || mobileInspectorOpen) && <button type="button" className="mobile-workspace-backdrop" aria-label="Close mobile panel" onClick={() => { setMobilePanelOpen(false); setMobileInspectorOpen(false); }} />}
        {isAndroid && (mobilePanelOpen || mobileInspectorOpen) && <button type="button" className="mobile-panel-close" onClick={() => { setMobilePanelOpen(false); setMobileInspectorOpen(false); }}>Done</button>}
        {workspaceTab === "media" ? (
        <aside className="sidebar">
          <div className="media-library-heading">
            <div>
              <div className="section-heading">MEDIA LIBRARY</div>
              <span className="media-library-subtitle">{media.length} items · Click to add to timeline</span>
            </div>
            <div className="media-library-header-actions">
              <span className="media-count">{media.length}</span>
              <LibraryViewToggle mode={libraryViewMode} onChange={setLibraryViewMode} />
            </div>
          </div>
          <div className={`media-library-list ${libraryViewMode}`}>
            {media.length ? media.map((item) => (
              <div className={`media-card ${libraryViewMode}`} key={item.id}>
                <button
                  type="button"
                  className={`media-card-open ${libraryViewMode}`}
                  onClick={() => { addExistingMediaToTimeline(item); if (isAndroid) setMobilePanelOpen(false); }}
                  title={`Click to add another ${item.kind} clip to the timeline`}
                >
                  <span className={`media-thumb media-thumb-${item.kind} ${libraryViewMode}`}>
                    {item.kind === "image" ? <img src={item.url} alt="" loading="lazy" draggable={false} />
                      : item.kind === "video" && item.thumbnailUrl ? <img src={item.thumbnailUrl} alt="" loading="lazy" draggable={false} />
                      : item.kind === "audio" ? <svg viewBox="0 0 40 28" aria-hidden="true"><path d="M2 14h2m3-6v12m4-16v20m4-13v6m4-10v14m4-18v22m4-13v6m4-9v12m4-7v2m3-5v8" /></svg>
                      : <span className="media-thumb-fallback">{mediaIcon(item.kind)}</span>}
                    {item.kind === "video" && item.thumbnailUrl && <span className="media-thumb-play">▶</span>}
                  </span>
                  <span className={`media-info ${libraryViewMode}`}>
                    <span className="media-name" title={item.fileName}>{item.fileName}</span>
                    <small>{item.kind === "image" ? "IMAGE" : item.kind === "audio" ? "AUDIO" : "VIDEO"}</small>
                  </span>
                </button>
                <button
                  type="button"
                  className={`media-remove ${libraryViewMode}`}
                  onClick={() => deleteMediaSource(item.id)}
                  title={`Remove ${item.fileName} from the Media Library`}
                  aria-label={`Remove ${item.fileName}`}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m3 3v7m6-7v7" /></svg>
                </button>
              </div>
            )) : <div className="empty-media"><span className="empty-media-icon">▧</span><strong>Your media library is empty</strong><span>Import videos, images, or audio to get started.</span></div>}
          </div>
          <div className="sidebar-import-area">
            <button className="import-button" onClick={() => void chooseMedia()}><span>＋</span> Import media</button>
            <input ref={fileInputRef} type="file" accept="video/*,image/*,audio/*" multiple hidden onChange={(event) => void importBrowserFiles(event.target.files)} />
          </div>
        </aside>
        ) : workspaceTab === "captions" ? (
          <CaptionsWorkspace
            section={captionSection}
            onSectionChange={setCaptionSection}
            captions={captions}
            selectedCaptionId={selectedCaptionId}
            selectedCaptionIds={selectedCaptionIds}
            selectedCaptionCount={selectedCaptionCount}
            styleEditingScope={styleEditingScope}
            onStyleEditingScopeChange={setCaptionStyleScope}
            defaultStyleId={defaultCaptionStyleId}
            styles={captionStyles}
            models={transcriptionModels}
            activeModelId={activeTranscriptionModelId}
            selectedModelId={selectedTranscriptionModelId}
            onModelChange={(id) => { setSelectedTranscriptionModelId(id); setTranscriptionError(""); }}
            onActivateModel={() => void activateTranscriptionModel()}
            onDownloadModel={() => void downloadSelectedTranscriptionModel()}
            onDeleteModel={() => void deleteSelectedTranscriptionModel()}
            onCancelDownload={() => void cancelModelDownload()}
            onCancelTranscription={() => void cancelAutoTranscription()}
            onGenerate={() => void generateAutoCaptions()}
            onLanguageChange={setTranscriptionLanguage}
            language={transcriptionLanguage}
            selectedSourceName={selectedClipIds.length > 1
              ? `${selectedClipIds.length} selected clips`
              : selectedClip && selectedMedia ? selectedMedia.fileName : null}
            canTranscribe={Boolean(
              (selectedClipIds.length ? selectedClipIds : selectedClip ? [selectedClip.id] : []).some((id) => {
                const clip = clips.find((item) => item.id === id);
                const source = clip ? media.find((item) => item.id === clip.mediaId) : undefined;
                return Boolean(clip && source && (source.kind === "video" || source.kind === "audio") && source.path);
              })
            )}
            isDesktop={isTauri() && !isAndroid}
            isDownloading={isDownloadingModel}
            isTranscribing={isTranscribing}
            downloadProgress={modelDownloadProgress}
            transcriptionProgress={transcriptionProgress}
            error={transcriptionError}
            onAddCaption={addCaptionAtPlayhead}
            onImportSrt={() => void importSrtFile()}
            onExportSrt={() => void exportSrtFile()}
            canExportSrt={captions.length > 0}
            onSelectCaption={selectCaption}
            onSelectStyle={chooseCaptionStyle}
            onCreateStyle={createCaptionStyle}
            onRenameStyle={renameCaptionStyle}
            onDeleteStyle={deleteCaptionStyle}
            onUpdateStyle={updateCaptionStyle}
          />
        ) : workspaceTab === "transitions" ? (
          <TransitionsWorkspace
            clips={clips}
            transitions={transitions}
            media={media.map((item) => ({ id: item.id, fileName: item.fileName }))}
            selectedTransitionId={selectedTransitionId}
            durationSeconds={transitionDuration}
            warmth={transitionWarmth}
            onDurationChange={setTransitionDuration}
            onWarmthChange={setTransitionWarmth}
            onSelect={selectTimelineTransition}
            onPreview={previewTimelineTransition}
            onUpdate={updateSelectedTimelineTransition}
            onRemove={deleteTimelineTransition}
            onPresetPointerDown={beginTransitionPresetDrag}
            viewMode={libraryViewMode}
            onViewModeChange={setLibraryViewMode}
          />
        ) : (
          <EffectsWorkspace
            viewMode={libraryViewMode}
            onViewModeChange={setLibraryViewMode}
            selectedClipName={selectedMedia?.fileName ?? null}
            selectedClipCount={selectedEffectTargets.length}
            canApply={selectedEffectTargets.length > 0}
            effects={selectedClipEffects}
            onApply={applyClipEffect}
            onUpdate={updateClipEffect}
            onRemove={removeClipEffect}
          />
        )}
        <div
          className="panel-resize-handle"
          role="separator"
          aria-orientation="vertical"
          aria-label={workspaceTab === "media" ? "Resize Media Library panel" : workspaceTab === "captions" ? "Resize Text panel" : workspaceTab === "transitions" ? "Resize Transitions panel" : "Resize Effects panel"}
          aria-valuemin={155}
          aria-valuemax={480}
          aria-valuenow={mediaPanelWidth}
          title="Drag to resize Media Library"
          tabIndex={0}
          onPointerDown={(event) => beginPanelResize("media", event)}
          onPointerMove={movePanelResize}
          onPointerUp={finishPanelResize}
          onPointerCancel={finishPanelResize}
          onKeyDown={(event) => handlePanelResizeKeyDown("media", event)}
        />

        <section className="editor">
          <div
            ref={previewPlayerRef}
            className="preview-player"
            onPointerMove={handlePreviewPointerMove}
          >
            <div className="preview-stage">
              <div ref={previewFrameRef} className={`video-frame ratio-${ratio.replace(":", "-")}`}>
              {previewVisualClips.length ? previewVisualClips.map((clip) => {
                const item = media.find((source) => source.id === clip.mediaId);
                if (!item) return null;
                const clipKind = getTimelineClipKind(clip, item);
                const storedClipCrop = previewTransformDraft?.clipId === clip.id
                  ? previewTransformDraft.crop
                  : clip.crop ?? DEFAULT_CROP_TRANSFORM;
                const clipElapsed = Math.max(0, Math.min(getClipDuration(clip), playhead - clip.timelineStart));
                const clipCrop = {
                  ...storedClipCrop,
                  zoom: getClipKeyframedValue(clip, "scale", clipElapsed, storedClipCrop.zoom),
                  positionX: getClipKeyframedValue(clip, "positionX", clipElapsed, storedClipCrop.positionX),
                  positionY: getClipKeyframedValue(clip, "positionY", clipElapsed, storedClipCrop.positionY),
                  rotation: getClipKeyframedValue(clip, "rotation", clipElapsed, storedClipCrop.rotation ?? 0),
                };
                const clipOpacity = getClipKeyframedValue(clip, "opacity", clipElapsed, clip.opacity ?? 1);
                const trackOrder = orderedTracks.findIndex((track) => track.id === (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID));
                const activeTransitions = transitionTimelinePreview ?? transitions;
                const transitionPreview = getTimelineTransitionPreviewState(activeTransitions, clip.id, playhead);
                const isUpcomingPreviewClip = playhead < clip.timelineStart - 0.001 && transitionPreview === null;
                const dipBlackHold = getTimelineDipBlackHoldState(clip, activeTransitions, playhead);
                const transitionLayerStyle = getTransitionPreviewLayerStyle(
                  transitionPreview,
                  getCropCssTransform(clipCrop),
                  readyVisualClipIds.has(clip.id),
                );
                if (clipKind === "image") {
                  const storedOverlay = previewTransformDraft?.clipId === clip.id
                    ? previewTransformDraft.overlay
                    : clip.overlay ?? DEFAULT_IMAGE_OVERLAY;
                  const overlay = {
                    ...storedOverlay,
                    scale: getClipKeyframedValue(clip, "scale", clipElapsed, storedOverlay.scale),
                    positionX: getClipKeyframedValue(clip, "positionX", clipElapsed, storedOverlay.positionX),
                    positionY: getClipKeyframedValue(clip, "positionY", clipElapsed, storedOverlay.positionY),
                  };
                  const overlayPosition = getImageOverlayPositionPercent(overlay);
                  return <img
                    key={clip.id}
                    className={`preview-layer image-overlay ${selectedClipId === clip.id ? "transformable" : ""}`}
                    src={item.url}
                    alt=""
                    onLoad={() => markVisualClipReady(clip.id, true)}
                    onError={() => markVisualClipReady(clip.id, false)}
                    onPointerDown={(event) => beginPreviewTransform(event, clip, "move")}
                    onPointerMove={(event) => movePreviewTransform(event, clip)}
                    onPointerUp={(event) => finishPreviewTransform(event, clip)}
                    onPointerCancel={(event) => finishPreviewTransform(event, clip)}
                    onClick={() => {
                      setSelectedClipId(clip.id);
                      setSelectedTransitionId(null);
                      setSelectedClipIds([clip.id]);
                      setSelectedCaptionId(null);
                      setSelectedCaptionIds([]);
                      activateResizeForClip(clip);
                    }}
                    style={{
                      zIndex: getTimelinePreviewLayerZIndex(orderedTracks.length, trackOrder, transitionPreview?.role === "incoming"),
                      display: isTrackVisible(clip.trackId ?? DEFAULT_VIDEO_TRACK_ID) ? undefined : "none",
                      left: `${overlayPosition.left}%`,
                      top: `${overlayPosition.top}%`,
                      width: `${overlay.scale * 100}%`,
                      height: `${overlay.scale * 100}%`,
                      objectFit: "contain",
                      objectPosition: "center",
                      filter: getClipEffectsCssFilter(clip.effects),
                      transform: transitionLayerStyle.transform ?? getCropCssTransform(clipCrop),
                      clipPath: transitionLayerStyle.clipPath,
                      maskImage: transitionLayerStyle.maskImage,
                      WebkitMaskImage: transitionLayerStyle.WebkitMaskImage,
                      opacity: isUpcomingPreviewClip || dipBlackHold === "incoming" ? 0 : (transitionLayerStyle.opacity ?? 1) * clipOpacity,
                      pointerEvents: isUpcomingPreviewClip ? "none" : undefined,
                    }}
                  />;
                }
                const isMaster = masterVideoClip?.id === clip.id;
                const previewVideoKey = getClipPreviewPlayerKey(clip, clips, transitionTimelinePreview ?? transitions);
                const cropMask = transformTab === "crop" && selectedClipId === clip.id
                  ? undefined
                  : clip.cropMask;
                const cropMaskClipPath = cropMask
                  ? `inset(${cropMask.top}% ${Math.max(0, 100 - cropMask.left - cropMask.width)}% ${Math.max(0, 100 - cropMask.top - cropMask.height)}% ${cropMask.left}%)`
                  : undefined;
                return <div
                  key={previewVideoKey + (item.proxyPath ? ":proxy" : ":original")}
                  className="preview-video-mask"
                  style={{
                    zIndex: getTimelinePreviewLayerZIndex(orderedTracks.length, trackOrder, transitionPreview?.role === "incoming"),
                    display: isTrackVisible(clip.trackId ?? DEFAULT_VIDEO_TRACK_ID) ? undefined : "none",
                    clipPath: cropMaskClipPath,
                    pointerEvents: isUpcomingPreviewClip ? "none" : undefined,
                  }}
                >
                  <video
                    className={`preview-layer ${selectedClipId === clip.id ? "transformable" : ""}`}
                    ref={(element) => {
                      if (element) videoRefs.current.set(clip.id, element);
                      else videoRefs.current.delete(clip.id);
                    }}
                    src={item.proxyUrl ?? item.url}
                    muted={clip.audioEnabled === false || clip.audioMuted === true || tracks.find((track) => track.id === (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID))?.audioEnabled === false || !isClipAudibleAtTime(clip, playhead)}
                    playsInline
                    preload="auto"
                    style={{
                      zIndex: 0,
                      objectFit: clipCrop.fitMode === "fit" ? "contain" : "cover",
                      objectPosition: getCropObjectPosition(clipCrop),
                      filter: getClipEffectsCssFilter(clip.effects),
                      transform: transitionLayerStyle.transform ?? getCropCssTransform(clipCrop),
                      clipPath: transitionLayerStyle.clipPath,
                      maskImage: transitionLayerStyle.maskImage,
                      WebkitMaskImage: transitionLayerStyle.WebkitMaskImage,
                      opacity: isUpcomingPreviewClip || dipBlackHold === "incoming" ? 0 : (transitionLayerStyle.opacity ?? 1) * clipOpacity,
                      pointerEvents: isUpcomingPreviewClip ? "none" : undefined,
                    }}
                    onPointerDown={(event) => beginPreviewTransform(event, clip, "move")}
                    onPointerMove={(event) => movePreviewTransform(event, clip)}
                    onPointerUp={(event) => finishPreviewTransform(event, clip)}
                    onPointerCancel={(event) => finishPreviewTransform(event, clip)}
                    onClick={() => {
                      setSelectedClipId(clip.id);
                      setSelectedTransitionId(null);
                      setSelectedClipIds([clip.id]);
                      setSelectedCaptionId(null);
                      setSelectedCaptionIds([]);
                      activateResizeForClip(clip);
                    }}
                    onLoadStart={() => markVisualClipReady(clip.id, false)}
                    onLoadedData={() => markVisualClipReady(clip.id, true)}
                    onError={() => markVisualClipReady(clip.id, false)}
                    onLoadedMetadata={(event) => {
                      const elapsed = Math.max(0, Math.min(getClipDuration(clip), playhead - clip.timelineStart));
                      const animatedVolume = getClipKeyframedValue(clip, "volume", elapsed, clip.audioVolume ?? 100);
                      event.currentTarget.volume = Math.max(0, Math.min(1, animatedVolume / 100)) *
                        getClipAudioFadeGain(clip, elapsed);
                      const activeTransitions = transitionTimelinePreview ?? transitionsRef.current;
                      const activeTransition = getTimelineTransitionPreviewState(activeTransitions, clip.id, playhead);
                      const isUpcoming = playhead < clip.timelineStart - 0.001 && activeTransition === null;
                      const dipBlackHold = getTimelineDipBlackHoldState(clip, activeTransitions, playhead);
                      const holdTransitionFrame = dipBlackHold !== null || isTransitionSourceExhausted(clip, activeTransitions, playhead, item.durationSeconds);
                      const target = isUpcoming
                        ? clip.sourceStart
                        : dipBlackHold === "outgoing"
                          ? Math.max(clip.sourceStart, clip.sourceEnd - 0.001)
                          : getTimelineTransitionSourceTime(clip, activeTransitions, playhead, item.durationSeconds);
                      try { event.currentTarget.currentTime = target; } catch { /* wait for metadata */ }
                      if (isUpcoming) {
                        event.currentTarget.pause();
                        return;
                      }
                      if (holdTransitionFrame) {
                        heldTransitionClipIdsRef.current.add(clip.id);
                        event.currentTarget.pause();
                      } else if (playing) {
                        void event.currentTarget.play().catch(() => setPlaying(false));
                      }
                    }}
                    onTimeUpdate={(event) => handleClipTimeUpdate(clip, event.currentTarget.currentTime, isMaster)}
                    onEnded={() => {
                      if (!isMaster) return;
                      const next = clipsRef.current
                        .filter((candidate) => (candidate.trackId ?? DEFAULT_VIDEO_TRACK_ID) === (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID) && candidate.timelineStart >= getClipEnd(clip))
                        .sort((a, b) => a.timelineStart - b.timelineStart)[0];
                      if (next) setPlayhead(next.timelineStart);
                      else setPlaying(false);
                    }}
                  />
                </div>;
              }) : <div className="preview-empty">
                <div className="preview-icon">▶</div><strong>Your preview</strong>
                <span>Choose a video, image, or audio item in Media to add it to your timeline.</span>
                <button onClick={() => void chooseMedia()}>Import media</button>
              </div>}
              {activeLightLeakTransition && lightLeakOpacity > 0 && <div
                className="preview-light-leak-overlay"
                aria-hidden="true"
                style={{
                  position: "absolute",
                  inset: 0,
                  zIndex: getTimelinePreviewLayerZIndex(orderedTracks.length, 0, true) + 1,
                  pointerEvents: "none",
                  opacity: lightLeakOpacity,
                  background: lightLeakBackground,
                  mixBlendMode: "screen",
                  filter: "blur(14px)",
                  willChange: "opacity, background",
                }}
              />}
              {transitionBlackOpacity > 0 && <div
                aria-hidden="true"
                style={{ position: "absolute", inset: 0, zIndex: getTimelinePreviewLayerZIndex(orderedTracks.length, 0, true) + 1, background: "#000", opacity: transitionBlackOpacity, pointerEvents: "none", willChange: "opacity" }}
              />}
              {activeCaptionCues.map((caption) => {
                const style = getCaptionStyle(captionStyles, caption.styleId);
                return <div
                  key={caption.id}
                  className={selectedCaptionIds.includes(caption.id) ? "preview-caption selected" : "preview-caption"}
                  onClick={(event) => {
                    event.stopPropagation();
                    selectCaption(caption, event.ctrlKey || event.metaKey || event.shiftKey);
                  }}
                  style={{
                    position: "absolute",
                    zIndex: orderedTracks.length - Math.max(0, orderedTracks.findIndex((track) => track.id === caption.trackId)) + 2,
                    left: "50%",
                    top: `${style.positionY}%`,
                    transform: "translate(-50%, -50%)",
                    maxWidth: "92%",
                    padding: style.backgroundOpacity > 0 ? "5px 12px" : "3px 6px",
                    borderRadius: "4px",
                    color: style.color,
                    backgroundColor: colorWithOpacity(style.backgroundColor, style.backgroundOpacity),
                    fontFamily: style.fontFamily,
                    fontSize: `${style.fontSize}px`,
                    fontWeight: style.bold ? 700 : 400,
                    fontStyle: style.italic ? "italic" : "normal",
                    textAlign: style.alignment,
                    whiteSpace: "pre-line",
                    lineHeight: 1.15,
                    textShadow: style.outlineWidth > 0
                      ? `-${style.outlineWidth}px -${style.outlineWidth}px 0 ${style.outlineColor}, ${style.outlineWidth}px -${style.outlineWidth}px 0 ${style.outlineColor}, -${style.outlineWidth}px ${style.outlineWidth}px 0 ${style.outlineColor}, ${style.outlineWidth}px ${style.outlineWidth}px 0 ${style.outlineColor}`
                      : "0 1px 3px #000a",
                    outline: "none",
                    cursor: "pointer",
                    pointerEvents: "auto",
                  }}
                >
                  {selectedCaptionIds.includes(caption.id) && <span className="caption-selection-frame" aria-hidden="true">
                    <i className="top-left" /><i className="top-right" /><i className="bottom-left" /><i className="bottom-right" />
                  </span>}
                  {style.textCase === "upper" ? caption.text.toUpperCase() : caption.text}
                  {selectedCaptionId === caption.id && <button
                    type="button"
                    className="caption-font-size-handle"
                    aria-label="Resize subtitle text"
                    title="Drag to increase or decrease subtitle size"
                    onPointerDown={(event) => beginCaptionFontSizeResize(event, caption)}
                    onPointerMove={moveCaptionFontSizeResize}
                    onPointerUp={finishCaptionFontSizeResize}
                    onPointerCancel={finishCaptionFontSizeResize}
                    onClick={(event) => event.stopPropagation()}
                  />}
                </div>;
              })}
              {selectedPreviewClip && selectedClipKind === "image" && <div
                className={`preview-selection image-selection ${transformTab === "crop" ? "crop-active" : ""} ${transformTab === null ? "transform-inactive" : ""}`}
                style={{
                  zIndex: 1000,
                  left: `${selectedImagePosition.left}%`,
                  top: `${selectedImagePosition.top}%`,
                  width: `${selectedPreviewOverlay.scale * 100}%`,
                  height: `${selectedPreviewOverlay.scale * 100}%`,
                  transform: getCropCssTransform(selectedPreviewCrop),
                }}
              >
                <button
                  className="preview-resize-handle"
                  type="button"
                  aria-label="Resize selected image with mouse"
                  title="Drag to resize"
                  onPointerDown={(event) => beginPreviewTransform(event, selectedPreviewClip, "resize")}
                  onPointerMove={(event) => movePreviewTransform(event, selectedPreviewClip)}
                  onPointerUp={(event) => finishPreviewTransform(event, selectedPreviewClip)}
                  onPointerCancel={(event) => finishPreviewTransform(event, selectedPreviewClip)}
                />
                <button className="preview-rotate-handle" type="button" aria-label="Rotate selected image freely" title="Drag to rotate freely"
                  onPointerDown={(event) => beginPreviewTransform(event, selectedPreviewClip, "rotate")}
                  onPointerMove={(event) => movePreviewTransform(event, selectedPreviewClip)}
                  onPointerUp={(event) => finishPreviewTransform(event, selectedPreviewClip)}
                  onPointerCancel={(event) => finishPreviewTransform(event, selectedPreviewClip)}>↻</button>
              </div>}
              {selectedPreviewClip && selectedClipKind === "video" && <div
                className={`preview-selection video-selection ${transformTab === "crop" ? "crop-selecting" : ""} ${transformTab === null ? "transform-inactive" : ""}`}
                style={{ zIndex: 1000, transform: getCropCssTransform(selectedPreviewCrop) }}
              >
                <button
                  className="preview-resize-handle"
                  type="button"
                  aria-label="Resize selected video frame with mouse"
                  title="Drag to resize"
                  onPointerDown={(event) => beginPreviewTransform(event, selectedPreviewClip, "resize")}
                  onPointerMove={(event) => movePreviewTransform(event, selectedPreviewClip)}
                  onPointerUp={(event) => finishPreviewTransform(event, selectedPreviewClip)}
                  onPointerCancel={(event) => finishPreviewTransform(event, selectedPreviewClip)}
                />
                <button className="preview-rotate-handle" type="button" aria-label="Rotate selected video freely" title="Drag to rotate freely"
                  onPointerDown={(event) => beginPreviewTransform(event, selectedPreviewClip, "rotate")}
                  onPointerMove={(event) => movePreviewTransform(event, selectedPreviewClip)}
                  onPointerUp={(event) => finishPreviewTransform(event, selectedPreviewClip)}
                  onPointerCancel={(event) => finishPreviewTransform(event, selectedPreviewClip)}>↻</button>
              </div>}
              {selectedPreviewClip && previewTransformDraft?.clipId === selectedPreviewClip.id &&
                (previewTransformDraft.guides.x || previewTransformDraft.guides.y) && <div className="preview-center-guides" aria-hidden="true">
                  {previewTransformDraft.guides.x && <span className="preview-center-guide vertical" />}
                  {previewTransformDraft.guides.y && <span className="preview-center-guide horizontal" />}
                  {previewTransformDraft.guides.x && previewTransformDraft.guides.y && <span className="preview-center-point" />}
                </div>}
              {transformTab === "crop" && selectedPreviewClip && selectedClipKind === "video" && <div
                className="crop-selection-overlay"
                onPointerDown={(event) => {
                  if (event.target === event.currentTarget) beginPreviewTransform(event, selectedPreviewClip, "crop");
                }}
                onPointerMove={(event) => movePreviewTransform(event, selectedPreviewClip)}
                onPointerUp={(event) => finishPreviewTransform(event, selectedPreviewClip)}
                onPointerCancel={(event) => finishPreviewTransform(event, selectedPreviewClip)}
              >
                {cropSelectionRect?.clipId === selectedPreviewClip.id ? <div
                  className="crop-selection-window"
                  style={{
                    left: `${cropSelectionRect.left}%`,
                    top: `${cropSelectionRect.top}%`,
                    width: `${cropSelectionRect.width}%`,
                    height: `${cropSelectionRect.height}%`,
                  }}
                  onPointerDown={(event) => beginPreviewTransform(event, selectedPreviewClip, "crop-move")}
                >
                  <button type="button" className="crop-selection-handle nw" aria-label="Resize crop from top left"
                    onPointerDown={(event) => beginPreviewTransform(event, selectedPreviewClip, "crop-resize", "nw")} />
                  <button type="button" className="crop-selection-handle ne" aria-label="Resize crop from top right"
                    onPointerDown={(event) => beginPreviewTransform(event, selectedPreviewClip, "crop-resize", "ne")} />
                  <button type="button" className="crop-selection-handle sw" aria-label="Resize crop from bottom left"
                    onPointerDown={(event) => beginPreviewTransform(event, selectedPreviewClip, "crop-resize", "sw")} />
                  <button type="button" className="crop-selection-handle se" aria-label="Resize crop from bottom right"
                    onPointerDown={(event) => beginPreviewTransform(event, selectedPreviewClip, "crop-resize", "se")} />
                </div> : <div className="crop-selection-hint">Drag anywhere to draw a crop window</div>}
              </div>}
              {activeAudioClips.map((clip) => {
                const item = media.find((source) => source.id === clip.mediaId);
                if (!item) return null;
                return <audio
                  key={clip.id}
                  ref={(element) => {
                    if (element) audioRefs.current.set(clip.id, element);
                    else audioRefs.current.delete(clip.id);
                  }}
                  src={item.url}
                  preload="auto"
                  onLoadedMetadata={(event) => {
                    event.currentTarget.volume = Math.max(0, Math.min(1, (clip.audioVolume ?? 100) / 100)) *
                      getClipAudioFadeGain(clip, playhead - clip.timelineStart);
                    const target = clip.sourceStart + Math.max(0, playhead - clip.timelineStart);
                    try { event.currentTarget.currentTime = target; } catch { /* metadata just loaded */ }
                    const track = tracks.find((candidate) => candidate.id === (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID));
                    if (playing && clip.audioEnabled !== false && track?.audioEnabled !== false) {
                      void event.currentTarget.play().catch(() => setMessage(`Could not play audio on ${track?.name ?? "this track"}.`));
                    }
                  }}
                  onTimeUpdate={(event) => {
                    if (!masterVideoClip) handleClipTimeUpdate(clip, event.currentTarget.currentTime, true);
                  }}
                />
              })}
            </div>
          </div>

          <div className={`transport${previewFullscreen && !fullscreenControlsVisible ? " transport-hidden" : ""}`}>
            <div className="transport-time time-readout">
              {formatTime(playhead)} <span>/</span> {formatTime(duration)}
            </div>
            <div className="transport-center">
              <button className="icon-button" onClick={() => updatePlayhead(0)} title="Go to start" aria-label="Go to start">|◀</button>
              <button className="play-button" onClick={togglePlayback} disabled={!clips.length} title={playing ? "Pause" : "Play"} aria-label={playing ? "Pause preview" : "Play preview"}>{playing ? "Ⅱ" : "▶"}</button>
              <button className="icon-button" onClick={() => updatePlayhead(duration)} title="Go to end" aria-label="Go to end">▶|</button>
            </div>
            <div className="transport-right">
                              <div className="canvas-ratio-control transport-ratio-control">
                                <div className="canvas-ratio-picker">
                                  <button
                                    type="button"
                                    className={`canvas-ratio-trigger${ratioMenuOpen ? " open" : ""}`}
                                    aria-haspopup="listbox"
                                    aria-expanded={ratioMenuOpen}
                                    aria-label={`Video aspect ratio: ${ratio}`}
                                    title="Change video aspect ratio"
                                    onClick={() => setRatioMenuOpen((open) => !open)}
                                    onKeyDown={(event) => {
                                      if (event.key === "Escape") setRatioMenuOpen(false);
                                    }}
                                  >
                                    <span>{ratio}</span>
                                    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
                                  </button>
                                  {ratioMenuOpen && (
                                    <div className="canvas-ratio-menu" role="listbox" aria-label="Video aspect ratio">
                                      {ratios.map((item) => (
                                        <button
                                          type="button"
                                          key={item}
                                          role="option"
                                          aria-selected={ratio === item}
                                          className={`canvas-ratio-option${ratio === item ? " selected" : ""}`}
                                          onClick={() => {
                                            setRatio(item);
                                            setRatioMenuOpen(false);
                                          }}
                                        >
                                          <span className={`canvas-ratio-icon ratio-icon-${item.replace(":", "-")}`} aria-hidden="true" />
                                          <span>{item}</span>
                                          {ratio === item && <span className="canvas-ratio-check" aria-hidden="true">✓</span>}
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </div>

              <button
                type="button"
                className="fullscreen-button"
                onClick={() => void togglePreviewFullscreen()}
                title={previewFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                aria-label={previewFullscreen ? "Exit fullscreen preview" : "Enter fullscreen preview"}
              >
                {previewFullscreen
                  ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3v5H3M21 8h-5V3M16 21v-5h5M3 16h5v5" /></svg>
                  : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6" /></svg>}
              </button>
            </div>
            <input
              className="transport-seek"
              type="range"
              min="0"
              max={Math.max(duration, 0.01)}
              step="0.01"
              value={Math.min(playhead, Math.max(duration, 0.01))}
              onChange={(event) => updatePlayhead(Number(event.target.value))}
              aria-label="Preview position"
              title="Seek preview"
            />
          </div>
          </div>

        </section>

        <div
          className="panel-resize-handle"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize Inspector panel"
          aria-valuemin={170}
          aria-valuemax={420}
          aria-valuenow={inspectorPanelWidth}
          title="Drag to resize Inspector"
          tabIndex={0}
          onPointerDown={(event) => beginPanelResize("inspector", event)}
          onPointerMove={movePanelResize}
          onPointerUp={finishPanelResize}
          onPointerCancel={finishPanelResize}
          onKeyDown={(event) => handlePanelResizeKeyDown("inspector", event)}
        />
        <aside className="inspector">
          <div className="inspector-title">INSPECTOR</div>
          {selectedCaption ? <>
            <div className="inspector-card">
              <div className="inspector-label">SELECTED SUBTITLES</div>
              <strong>{selectedCaptionCount > 1 ? `${selectedCaptionCount} subtitles` : "Subtitle"}</strong>
              <span>{selectedCaptionCount > 1 ? "Multiple subtitles selected" : `${formatTime(selectedCaption.start)} – ${formatTime(selectedCaption.end)}`}</span>
            </div>
            <div className="inspector-section">
              <div className="inspector-label">CAPTION TEXT</div>
              <textarea
                className="caption-inspector-text"
                rows={4}
                value={selectedCaption.text}
                placeholder="Type your subtitle here…"
                disabled={selectedCaptionCount > 1}
                onChange={(event) => updateCaption(selectedCaption.id, { text: event.target.value })}
              />
              {selectedCaptionCount > 1 && <p className="control-hint">Text editing is available when one subtitle is selected. Style changes can still apply to the whole selection.</p>}
            </div>
            <div className="inspector-section">
              <div className="inspector-label">TIMING</div>
              <label className="export-field">Start (seconds)
                <input type="number" min="0" step="0.05" value={selectedCaption.start} disabled={selectedCaptionCount > 1} onChange={(event) => updateCaption(selectedCaption.id, { start: Math.max(0, Number(event.target.value)) })} />
              </label>
              <label className="export-field">End (seconds)
                <input type="number" min={selectedCaption.start + 0.05} step="0.05" value={selectedCaption.end} disabled={selectedCaptionCount > 1} onChange={(event) => updateCaption(selectedCaption.id, { end: Math.max(selectedCaption.start + 0.05, Number(event.target.value)) })} />
              </label>
              <div className="timing-row"><span>Duration</span><strong>{formatTime(selectedCaption.end - selectedCaption.start)}</strong></div>
            </div>
            <div className="inspector-section">
              <div className="inspector-label">STYLE</div>
              <select className="caption-style-select" value={selectedCaption.styleId} onChange={(event) => chooseCaptionStyle(event.target.value)}>
                {captionStyles.map((style) => <option key={style.id} value={style.id}>{style.name}</option>)}
              </select>
              <label className="caption-inspector-size">Font size (px)
                <input
                  type="number"
                  min="8"
                  max="160"
                  step="1"
                  value={captionFontSizeInput}
                  onChange={(event) => setCaptionFontSizeInput(event.target.value)}
                  onBlur={() => {
                    if (!selectedCaptionStyle) return;
                    const parsed = Number.parseInt(captionFontSizeInput, 10);
                    const safeSize = Number.isFinite(parsed)
                      ? Math.max(8, Math.min(160, parsed))
                      : selectedCaptionStyle.fontSize;
                    setCaptionFontSizeInput(String(safeSize));
                    if (safeSize !== selectedCaptionStyle.fontSize) {
                      updateCaptionStyle(selectedCaptionStyle.id, { fontSize: safeSize });
                    }
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      event.currentTarget.blur();
                    }
                  }}
                />
              </label>
              <label className="caption-inspector-size">Apply style changes to
                <select className="caption-style-select" value={styleEditingScope} onChange={(event) => setCaptionStyleScope(event.target.value as "all" | "selected")}>
                  <option value="all">All subtitles</option>
                  <option value="selected" disabled={!selectedCaptionCount}>Selected captions only ({selectedCaptionCount})</option>
                </select>
              </label>
              <p className="control-hint">Drag the corner handle on the preview to resize the subtitle. Drag a box across empty timeline space to select clips and subtitles, or Ctrl/⌘-click them.</p>
            </div>
            <div className="inspector-section">
              <button type="button" className="caption-delete-button" onClick={deleteSelectedCaption}>Delete {selectedCaptionCount > 1 ? `${selectedCaptionCount} subtitles` : "caption"}</button>
            </div>
          </> : selectedClip && selectedMedia ? <>
            <div className="inspector-card">
              <div className="inspector-label">SELECTED CLIP</div>
              <strong>{selectedMedia.fileName}</strong>
              <span>{formatTime(getClipDuration(selectedClip))} duration · {selectedClipKind}</span>
            </div>
            <div className="inspector-section">
              <div className="inspector-label">CLIP TIMING</div>
              <div className="timing-row"><span>Source start</span><strong>{formatTime(selectedClip.sourceStart)}</strong></div>
              <div className="timing-row"><span>Source end</span><strong>{formatTime(selectedClip.sourceEnd)}</strong></div>
              <div className="timing-row"><span>On timeline</span><strong>{formatTime(selectedClip.timelineStart)}</strong></div>
            </div>
            {selectedClipKind === "image" && <div className="inspector-section">
              <div className="inspector-label">IMAGE OVERLAY</div>
              <div className="keyframe-control-row">
                <label className="range-control"><span>Scale <strong>{Math.round(selectedOverlay.scale * 100)}%</strong></span><input type="range" min="10" max="1000" step="1" value={Math.round(selectedOverlay.scale * 100)} onChange={(event) => updateImageOverlay({ scale: Number(event.target.value) / 100 })} /></label>
                {renderKeyframeButton("scale", "Scale")}
              </div>
              <div className="keyframe-control-row">
                <label className="range-control"><span>Position X <strong>{Math.round(selectedOverlay.positionX)}%</strong></span><input type="range" min="0" max="100" value={selectedOverlay.positionX} onChange={(event) => updateImageOverlay({ positionX: Number(event.target.value) })} /></label>
                {renderKeyframeButton("positionX", "Position X")}
              </div>
              <div className="keyframe-control-row">
                <label className="range-control"><span>Position Y <strong>{Math.round(selectedOverlay.positionY)}%</strong></span><input type="range" min="0" max="100" value={selectedOverlay.positionY} onChange={(event) => updateImageOverlay({ positionY: Number(event.target.value) })} /></label>
                {renderKeyframeButton("positionY", "Position Y")}
              </div>
            </div>}
            {(selectedClipKind === "video" || selectedClipKind === "audio") && <div className="inspector-section clip-audio-inspector">
              <div className="inspector-label">AUDIO</div>
              {selectedClipKind === "video" && selectedClip.audioEnabled === false
                ? <p className="control-hint">Original audio is on a separate audio clip. Select that audio clip to adjust its volume.</p>
                : <>
                  <div className="keyframe-control-row">
                    <label className="range-control">
                      <span>Volume <strong>{Math.round(selectedVolume)}%</strong></span>
                      <input
                        type="range"
                        min="0"
                        max="200"
                        step="1"
                        value={selectedVolume}
                        onPointerDown={beginAudioVolumeAdjustment}
                        onPointerUp={finishAudioVolumeAdjustment}
                        onPointerCancel={finishAudioVolumeAdjustment}
                        onKeyUp={finishAudioVolumeAdjustment}
                        onBlur={finishAudioVolumeAdjustment}
                        onChange={(event) => updateSelectedClipAudioVolume(Number(event.target.value))}
                        aria-label="Selected clip volume"
                      />
                    </label>
                    {renderKeyframeButton("volume", "Volume")}
                  </div>
                  <div className="clip-audio-fade-controls">
                    <label className="range-control">
                      <span>Fade In <strong>{(selectedClip.audioFadeInSeconds ?? 0).toFixed(2)}s</strong></span>
                      <input
                        type="range" min="0" max="5" step="0.05"
                        value={Math.max(0, Math.min(5, selectedClip.audioFadeInSeconds ?? 0))}
                        onPointerDown={beginAudioVolumeAdjustment}
                        onPointerUp={finishAudioVolumeAdjustment}
                        onPointerCancel={finishAudioVolumeAdjustment}
                        onKeyUp={finishAudioVolumeAdjustment}
                        onBlur={finishAudioVolumeAdjustment}
                        onChange={(event) => updateSelectedClipAudioFade("in", Number(event.target.value))}
                        aria-label="Selected clip audio fade in"
                      />
                    </label>
                    <label className="range-control">
                      <span>Fade Out <strong>{(selectedClip.audioFadeOutSeconds ?? 0).toFixed(2)}s</strong></span>
                      <input
                        type="range" min="0" max="5" step="0.05"
                        value={Math.max(0, Math.min(5, selectedClip.audioFadeOutSeconds ?? 0))}
                        onPointerDown={beginAudioVolumeAdjustment}
                        onPointerUp={finishAudioVolumeAdjustment}
                        onPointerCancel={finishAudioVolumeAdjustment}
                        onKeyUp={finishAudioVolumeAdjustment}
                        onBlur={finishAudioVolumeAdjustment}
                        onChange={(event) => updateSelectedClipAudioFade("out", Number(event.target.value))}
                        aria-label="Selected clip audio fade out"
                      />
                    </label>
                  </div>
                  <div className="clip-audio-actions">
                    <button
                      type="button"
                      className="project-action"
                      onClick={toggleSelectedClipAudioMute}
                    >{selectedClip.audioMuted === true ? "Unmute clip" : "Mute clip"}</button>
                    {selectedClipKind === "video" && <button
                      type="button"
                      className="project-action"
                      onClick={extractSelectedAudio}
                    >Extract audio</button>}
                  </div>
                  <p className="control-hint">Adjust from silence to 200% gain (2× the original level). These settings are saved and included in preview and export.</p>
                </>}
            </div>}
            {selectedClipKind === "video" && <div className="inspector-section">
              <div className="inspector-label">FRAME TRANSFORM</div>
              <div className="inspector-tabs">
                <button type="button" className={transformTab === "resize" ? "selected" : ""} onClick={() => setTransformTab("resize")}>Resize</button>
                <button type="button" className={transformTab === "crop" ? "selected" : ""} onClick={activateCropTool}>Crop</button>
              </div>
              {transformTab !== "crop" ? <>
                <div className="range-control frame-size-control">
                  <div className="frame-size-heading">
                    <span>Scale <strong>{Math.round(crop.zoom * 100)}%</strong></span>
                    {renderKeyframeButton("scale", "Scale")}
                    <label className="frame-size-number">
                      <input
                        type="number"
                        min="25"
                        max="1000"
                        step="1"
                        value={frameSizeInput}
                        aria-label="Frame size percentage"
                        onChange={(event) => setFrameSizeInput(event.target.value)}
                        onBlur={() => {
                          const parsed = Number(frameSizeInput);
                          const value = frameSizeInput.trim() && Number.isFinite(parsed)
                            ? Math.max(25, Math.min(1000, Math.round(parsed)))
                            : Math.round(crop.zoom * 100);
                          setFrameSizeInput(String(value));
                          updateResize(value);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") event.currentTarget.blur();
                        }}
                      />
                      <span>%</span>
                    </label>
                  </div>
                  <input
                    type="range"
                    min="25"
                    max="1000"
                    step="1"
                    value={Math.round(crop.zoom * 100)}
                    onChange={(event) => updateResize(Number(event.target.value))}
                    aria-label="Adjust frame size"
                  />
                </div>
                <div className="keyframe-control-row">
                  <label className="range-control"><span>Position X <strong>{Math.round(crop.positionX)}%</strong></span><input type="range" min="0" max="100" value={crop.positionX} onChange={(event) => updateCrop({ positionX: Number(event.target.value) })} /></label>
                  {renderKeyframeButton("positionX", "Position X")}
                </div>
                <div className="keyframe-control-row">
                  <label className="range-control"><span>Position Y <strong>{Math.round(crop.positionY)}%</strong></span><input type="range" min="0" max="100" value={crop.positionY} onChange={(event) => updateCrop({ positionY: Number(event.target.value) })} /></label>
                  {renderKeyframeButton("positionY", "Position Y")}
                </div>
                <div className="keyframe-control-row">
                  <label className="range-control"><span>Opacity <strong>{Math.round(selectedOpacity * 100)}%</strong></span><input type="range" min="0" max="100" value={Math.round(selectedOpacity * 100)} onChange={(event) => updateClipAnimatedProperty(selectedClip.id, "opacity", Number(event.target.value) / 100)} /></label>
                  {renderKeyframeButton("opacity", "Opacity")}
                </div>
                <p className="control-hint">100% snaps back to Fit. Below 100% makes the frame smaller; above 100% enlarges and crops it, up to 1000%.</p>
              </> : <>
                <div className="crop-tool-instructions">
                  <strong>Crop window</strong>
                  <span>Draw a free-size window. Drag inside it to move, or pull a corner to resize it.</span>
                </div>
                <div className="crop-tool-actions">
                  <button type="button" className="crop-apply-button" disabled={!cropSelectionRect || cropSelectionRect.clipId !== selectedClipId} onClick={applyCropSelection}>Apply crop <kbd>Enter</kbd></button>
                  <button type="button" disabled={!cropSelectionRect} onClick={() => setCropSelectionRect(null)}>Clear selection</button>
                </div>
                {selectedClip.cropMask && <button type="button" className="crop-remove-button" onClick={removeSelectedCropMask}>Remove applied crop</button>}
                <p className="control-hint">Only the video inside this window remains visible. Other layers show through outside it. Press Enter to apply, or Esc to clear the temporary frame.</p>
              </>}
            </div>}
            {selectedClipKind !== "audio" && <div className="inspector-section">
              <div className="inspector-label">ROTATION</div>
              <div className="rotation-controls">
                <button type="button" onClick={() => rotateSelected(-90)} title="Rotate counterclockwise">↶ 90°</button>
                <strong>{Math.round(crop.rotation ?? 0)}°</strong>
                <button type="button" onClick={() => rotateSelected(90)} title="Rotate clockwise">↷ 90°</button>
              </div>
              <div className="keyframe-control-row">
                <label className="range-control"><span>Rotation <strong>{(crop.rotation ?? 0).toFixed(1)}°</strong></span><input type="range" min="0" max="360" step="0.5" value={crop.rotation ?? 0} onChange={(event) => updateCrop({ rotation: Number(event.target.value) })} /></label>
                {renderKeyframeButton("rotation", "Rotation")}
              </div>
              {selectedClipKind === "image" && <div className="keyframe-control-row">
                <label className="range-control"><span>Opacity <strong>{Math.round(selectedOpacity * 100)}%</strong></span><input type="range" min="0" max="100" value={Math.round(selectedOpacity * 100)} onChange={(event) => updateClipAnimatedProperty(selectedClip.id, "opacity", Number(event.target.value) / 100)} /></label>
                {renderKeyframeButton("opacity", "Opacity")}
              </div>}
            </div>}
            <div className="inspector-section">
              <div className="inspector-label">CANVAS RATIO</div>
              <div className="ratio-grid">{ratios.map((item) => <button key={item} className={ratio === item ? "selected" : ""} onClick={() => setRatio(item)}>{item}</button>)}</div>
            </div>
          </> : <div className="inspector-empty">Select a clip or caption on the timeline to edit its properties.</div>}
        </aside>
      </div>

      <div
        className="workspace-resize-handle"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize timeline area"
        aria-valuemin={180}
        aria-valuemax={Math.max(190, window.innerHeight - (window.innerHeight <= 700 ? 78 : 88) - 34 - 8 - 230)}
        aria-valuenow={timelinePanelHeight}
        title="Drag up to expand the timeline, or down to expand the preview"
        tabIndex={0}
        onPointerDown={resizeTimelineFromPointerDown}
        onPointerMove={resizeTimelineFromPointerMove}
        onPointerUp={finishTimelineResize}
        onPointerCancel={finishTimelineResize}
        onKeyDown={handleTimelineResizeKeyDown}
      />
      <section className="timeline-panel" style={{ height: `${timelinePanelHeight}px` }}>
          <div className="timeline-header">
            <div className="timeline-heading"><strong>Timeline</strong><span className="timeline-subtitle">{clips.length} clips · {captions.length} captions · {transitions.length} transitions · {tracks.length} layers</span></div>
            <div className="timeline-edit-actions" aria-label="Timeline editing tools">
              <button type="button" onClick={undoTimeline} disabled={!historyState.canUndo} title="Undo (Ctrl+Z)" aria-label="Undo">↶</button>
              <button type="button" onClick={redoTimeline} disabled={!historyState.canRedo} title="Redo (Ctrl+Y)" aria-label="Redo">↷</button>
              <button
                type="button"
                className="trim-action"
                onClick={trimStart}
                disabled={!selectedClip && !selectedCaption}
                title="Trim In · move the left edge of the selected clip or caption to the playhead"
                aria-label="Trim left edge to playhead"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M16 3.5v17" />
                  <path d="M10.5 3.5H16M10.5 20.5H16" />
                  <path d="M4.5 6.5h3M4.5 12h3M4.5 17.5h3" />
                </svg>
              </button>
              <button type="button" onClick={splitAtPlayhead} disabled={!selectedClip && !selectedCaption} title="Split selected clip or caption at the playhead" aria-label="Split">✂</button>
              <button
                type="button"
                className="trim-action"
                onClick={trimEnd}
                disabled={!selectedClip && !selectedCaption}
                title="Trim Out · move the right edge of the selected clip or caption to the playhead"
                aria-label="Trim right edge to playhead"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M8 3.5v17" />
                  <path d="M8 3.5h5.5M8 20.5h5.5" />
                  <path d="M16.5 6.5h3M16.5 12h3M16.5 17.5h3" />
                </svg>
              </button>
              <span className="toolbar-separator" aria-hidden="true" />
              <button
                type="button"
                className={transformTab === "crop" ? "transform-action tool-action active" : "transform-action tool-action"}
                onClick={activateCropTool}
                disabled={selectedClipKind !== "video"}
                title="Draw a crop frame around the area to keep"
                aria-label="Crop selected video"
                aria-pressed={transformTab === "crop"}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 2v14a2 2 0 0 0 2 2h14" />
                  <path d="M18 22V8a2 2 0 0 0-2-2H2" />
                </svg>
              </button>
              <button
                type="button"
                className={transformTab === "resize" ? "transform-action tool-action active" : "transform-action tool-action"}
                onClick={() => {
                  const deactivate = transformTab === "resize";
                  setTransformTab((current) => current === "resize" ? null : "resize");
                  setCropSelectionRect(null);
                  setPreviewTransformDraft(null);
                  if (deactivate) {
                    clearTimelineSelection();
                    setMessage("Resize tool disabled. Timeline selection cleared.");
                  }
                }}
                disabled={!selectedEffectTargets.length && !selectedCaptionId}
                title="Resize selected video, image, or subtitle"
                aria-label="Resize selected item"
                aria-pressed={transformTab === "resize"}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M15 3h6v6" />
                  <path d="m21 3-7 7" />
                  <path d="m3 21 7-7" />
                  <path d="M9 21H3v-6" />
                </svg>
              </button>
              <span className="toolbar-separator" aria-hidden="true" />
              <button
                type="button"
                className={allSelectedVisualClipsMirrored ? "transform-action mirror-action active" : "transform-action mirror-action"}
                onClick={() => applySelectedTimelineTransform("mirror")}
                disabled={!selectedEffectTargets.length}
                aria-pressed={allSelectedVisualClipsMirrored}
                title={allSelectedVisualClipsMirrored ? "Restore selected clips from horizontal mirror" : "Mirror selected clips horizontally"}
                aria-label="Mirror selected clips"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 3v18" />
                  <path d="M4 6v12l7-6z" />
                  <path d="M20 6v12l-7-6z" />
                </svg>
              </button>
              <button
                type="button"
                className="transform-action rotate-action"
                onClick={() => applySelectedTimelineTransform("rotate")}
                disabled={!selectedEffectTargets.length}
                title="Rotate selected clips 90° clockwise"
                aria-label="Rotate selected clips 90 degrees clockwise"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
                  <path d="M21 3v5h-5" />
                </svg>
              </button>
              <button
                type="button"
                className={snapEnabled ? "snap-toggle active" : "snap-toggle"}
                aria-pressed={snapEnabled}
                title={snapEnabled ? "Snapping is on · click to turn off" : "Snapping is off · click to turn on"}
                aria-label={snapEnabled ? "Turn snapping off" : "Turn snapping on"}
                onClick={() => setSnapEnabled((enabled) => !enabled)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M7 3v7a5 5 0 0 0 10 0V3" />
                  <path d="M7 3H4v7a8 8 0 0 0 16 0V3h-3" />
                  <path d="M4 6h3m10 0h3" />
                </svg>
              </button>
              <button type="button" className="delete-action" onClick={deleteSelectedTimelineItems} disabled={!selectedClip && !selectedCaption && !selectedTransitionId} title="Delete all selected items (Delete / Backspace)" aria-label="Delete selected items">⌫</button>
            </div>
            <div className="timeline-zoom-controls" aria-label="Timeline zoom controls">
              <button type="button" onClick={() => setTimelinePixelsPerSecond((value) => Math.max(MIN_TIMELINE_PIXELS_PER_SECOND, Math.round((value / 1.25) * 2) / 2))} disabled={timelinePixelsPerSecond <= MIN_TIMELINE_PIXELS_PER_SECOND} title="Zoom out">−</button>
              <input
                aria-label="Timeline zoom"
                title="Timeline zoom"
                type="range"
                min={MIN_TIMELINE_PIXELS_PER_SECOND}
                max={MAX_TIMELINE_PIXELS_PER_SECOND}
                step="0.5"
                value={timelinePixelsPerSecond}
                onChange={(event) => setTimelinePixelsPerSecond(Number(event.target.value))}
              />
              <button type="button" onClick={() => setTimelinePixelsPerSecond((value) => Math.min(MAX_TIMELINE_PIXELS_PER_SECOND, Math.round((value * 1.25) * 2) / 2))} disabled={timelinePixelsPerSecond >= MAX_TIMELINE_PIXELS_PER_SECOND} title="Zoom in">＋</button>
            </div>
          </div>
          <div
            className="timeline-scroll"
            ref={timelineScrollRef}
            onWheel={handleTimelineWheel}
            onPointerDownCapture={beginCaptionMarquee}
            onPointerMove={moveCaptionMarquee}
            onPointerUp={finishCaptionMarquee}
            onPointerCancel={cancelCaptionMarquee}
          >
            <div className="timeline-ruler" style={{ width: `${timelineCanvasWidth + TIMELINE_LABEL_WIDTH}px` }}>
            <div className="ruler-label-spacer">TIME</div>
            <div
              className="ruler-track"
              style={{ width: `${timelineCanvasWidth}px` }}
              onClick={(event) => {
                // Seeking from the time ruler should not deselect the active clip.
                updatePlayheadFromTrackPointer(event.clientX, event.currentTarget.getBoundingClientRect().left);
              }}
            >
              {rulerTicks.map((time) => <span
              className="ruler-tick"
              key={time}
              style={{ left: `${timelineTimeToPixels(time, timelinePixelsPerSecond)}px` }}
              >{formatTime(time)}</span>)}
            </div>
            </div>
            <div
              className="track-list"
              style={{ width: `${timelineCanvasWidth + TIMELINE_LABEL_WIDTH}px` }}
            >
            {timelineTracks.map((track) => {
              const isPendingTrack = track.id === clipDragPreview?.newTrack?.id
                || track.id === captionDragPreview?.newTrack?.id;
              const rowClipCandidates = timelineDisplayClipStates
                .filter((clip) => (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID) === track.id);
              const displayClips: TimelineDisplayClip[] = [];
              const renderedCompoundIds = new Set<string>();
              for (const candidate of rowClipCandidates) {
                if (!candidate.compoundId) {
                  displayClips.push(candidate);
                  continue;
                }
                if (renderedCompoundIds.has(candidate.compoundId)) continue;
                renderedCompoundIds.add(candidate.compoundId);
                const group = compoundClipGroups.get(candidate.compoundId);
                if (!group?.length) continue;
                const anchor = group[0];
                if ((anchor.trackId ?? DEFAULT_VIDEO_TRACK_ID) !== track.id) continue;
                const groupStart = Math.min(...group.map((member) => member.timelineStart));
                const groupEnd = Math.max(...group.map((member) => getClipEnd(member)));
                displayClips.push({
                  ...anchor,
                  timelineStart: groupStart,
                  sourceStart: 0,
                  sourceEnd: Math.max(0.05, groupEnd - groupStart),
                  trackId: track.id,
                  compoundDisplay: true,
                  compoundMemberCount: group.length,
                });
              }
              displayClips.sort((a, b) => a.timelineStart - b.timelineStart);
              const rowCaptions = captions.filter((caption) => caption.trackId === track.id);
              const displayCaptions = rowCaptions.map((caption) =>
                captionTimelinePreview?.find((preview) => preview.id === caption.id) ?? caption,
              );
              return <div className={`track-area ${isPendingTrack ? "track-area-pending" : ""}`} key={track.id} data-track-id={track.id}>
              <div className="track-label">
                <span className="track-label-name">{isPendingTrack ? `NEW ${trackLabel(track)}` : trackLabel(track)}</span>
                {isPendingTrack ? <span className="track-pending-mark">＋</span> : <div className="track-controls">
                <button type="button" className={track.visible === false ? "track-control off" : "track-control"} title={track.visible === false ? "Show this track" : "Hide this track"} aria-label={track.visible === false ? "Show track" : "Hide track"} onClick={() => toggleTrackVisibility(track.id)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />{track.visible === false && <path d="M4 4l16 16" />}</svg>
                </button>
                <button type="button" className={track.audioEnabled === false ? "track-control off" : "track-control"} title={track.audioEnabled === false ? "Enable track audio" : "Mute track audio"} aria-label={track.audioEnabled === false ? "Enable track audio" : "Mute track audio"} onClick={() => toggleTrackAudio(track.id)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9H3Z" />{track.audioEnabled === false ? <path d="m17 9 5 6m0-6-5 6" /> : <><path d="M16 9a4 4 0 0 1 0 6" /><path d="M18.5 6a8 8 0 0 1 0 12" /></>}</svg>
                </button>
                <button type="button" className="track-control track-delete" title={`Delete ${track.name} and its clips`} aria-label={`Delete ${track.name}`} onClick={() => deleteTrack(track.id)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m3 3v7m6-7v7" /></svg>
                </button>
                </div>}
              </div>
              <div
                className={`track-content track-${track.kind} ${isPendingTrack ? "track-content-pending" : ""} ${displayClips.length > 0 && rowCaptions.length > 0 ? "track-content-mixed" : ""}`}
                data-track-id={track.id}
                style={{ width: `${timelineCanvasWidth}px` }}
                onClick={(event) => {
                  if (suppressTimelineClickRef.current) {
                    suppressTimelineClickRef.current = false;
                    event.stopPropagation();
                    return;
                  }
                  clearTimelineSelection();
                  setMessage("Selection cleared.");
                  updatePlayheadFromTrackPointer(event.clientX, event.currentTarget.getBoundingClientRect().left);
                }}
              >
                <>
                {captionDragPreview?.targetTrackId === track.id
                  && captionDragPreview.targetTrackId !== captionDragPreview.sourceTrackId
                  && captionTimelinePreview?.filter((preview) => !rowCaptions.some((caption) => caption.id === preview.id))
                    .map((preview) => <div
                      key={preview.id}
                      className="caption-drop-preview"
                      style={{
                        left: `${timelineTimeToPixels(preview.start, timelinePixelsPerSecond)}px`,
                        width: `${Math.max(timelineTimeToPixels(preview.end - preview.start, timelinePixelsPerSecond), 24)}px`,
                      }}
                      aria-hidden="true"
                    >
                      <span>{preview.text || "Subtitle"}</span>
                    </div>)}
                  {displayCaptions.map((caption) => {
                  const displayCaption = captionTimelinePreview?.find((preview) => preview.id === caption.id) ?? caption;
                  const left = timelineTimeToPixels(displayCaption.start, timelinePixelsPerSecond);
                  const width = timelineTimeToPixels(displayCaption.end - displayCaption.start, timelinePixelsPerSecond);
                  const dragging = Boolean(captionTimelinePreview?.some((preview) => preview.id === caption.id));
                  return <button
                    key={caption.id}
                    data-caption-id={caption.id}
                    type="button"
                    className={`caption-timeline-block ${selectedCaptionIds.includes(caption.id) ? "selected" : ""} ${dragging ? "dragging" : ""}`}
                    style={{ left: `${left}px`, width: `${Math.max(width, 24)}px` }}
                    onPointerDown={(event) => beginCaptionDrag(event, caption)}
                    onPointerMove={(event) => moveCaptionDragPointer(event, caption)}
                    onPointerUp={(event) => finishCaptionDrag(event, caption)}
                    onPointerCancel={(event) => finishCaptionDrag(event, caption)}
                    onClick={(event) => {
                      event.stopPropagation();
                      if (!suppressCaptionClickRef.current) selectCaption(caption, event.ctrlKey || event.metaKey || event.shiftKey);
                    }}
                    title={`${formatTime(caption.start)} – ${formatTime(caption.end)} · Drag to move; use either edge to trim`}
                  >
                    <span className="caption-resize-handle left" title="Trim caption start" role="slider" aria-label="Caption start"
                      aria-valuetext={formatTime(displayCaption.start)}
                      onPointerDown={(event) => beginCaptionResize(event, displayCaption, "start")}
                      onPointerMove={moveCaptionResize} onPointerUp={finishCaptionResize}
                      onPointerCancel={finishCaptionResize} onClick={(event) => event.stopPropagation()} />
                    <span className="caption-timeline-text">{displayCaption.text || "Empty caption"}</span>
                    <small className="caption-timeline-time">{formatTime(displayCaption.start)}</small>
                    <span className="caption-resize-handle right" title="Trim caption end" role="slider" aria-label="Caption end"
                      aria-valuetext={formatTime(displayCaption.end)}
                      onPointerDown={(event) => beginCaptionResize(event, displayCaption, "end")}
                      onPointerMove={moveCaptionResize} onPointerUp={finishCaptionResize}
                      onPointerCancel={finishCaptionResize} onClick={(event) => event.stopPropagation()} />
                  </button>;
                  })}
                </>
                {displayClips.map((clip) => {
                const item = media.find((source) => source.id === clip.mediaId);
                if (!item) return null;
                const isCompoundDisplay = clip.compoundDisplay === true;
                const resizedClip = isCompoundDisplay ? clip : clipResizePreview?.clips.find((preview) => preview.id === clip.id) ?? clip;
                const timelineStart = resizedClip.timelineStart;
                const left = timelineTimeToPixels(timelineStart, timelinePixelsPerSecond);
                const clipDuration = getClipDuration(resizedClip);
                const width = timelineTimeToPixels(clipDuration, timelinePixelsPerSecond);
                const clipKind = isCompoundDisplay ? "video" : getTimelineClipKind(clip, item);
                const clipThumbnails = clipKind === "image"
                  ? [item.url]
                  : clipKind === "video"
                    ? item.thumbnailUrls?.length ? item.thumbnailUrls : item.thumbnailUrl ? [item.thumbnailUrl] : []
                    : [];
                const hasClipThumbnails = clipThumbnails.length > 0;
                const sourceWaveform = !isCompoundDisplay && (clipKind === "audio" || clipKind === "video") ? item.waveformPeaks ?? [] : [];
                const sourceDuration = Math.max(item.durationSeconds, resizedClip.sourceEnd, 0.001);
                const waveformStart = Math.min(sourceWaveform.length, Math.floor((resizedClip.sourceStart / sourceDuration) * sourceWaveform.length));
                const waveformEnd = Math.min(sourceWaveform.length, Math.max(waveformStart, Math.ceil((resizedClip.sourceEnd / sourceDuration) * sourceWaveform.length)));
                const visibleWaveform = sourceWaveform.slice(waveformStart, waveformEnd);
                const waveformBarLimit = Math.max(12, Math.min(520, Math.floor(width / 1.45)));
                const waveformStride = Math.max(1, Math.ceil(visibleWaveform.length / waveformBarLimit));
                const waveformBars = Array.from(
                  { length: Math.ceil(visibleWaveform.length / waveformStride) },
                  (_, index) => Math.max(0, ...visibleWaveform.slice(index * waveformStride, (index + 1) * waveformStride)),
                );
                const clipAudioVolume = Math.max(0, Math.min(200, clip.audioVolume ?? 100));
                const volumeLineTop = 8 + ((200 - clipAudioVolume) / 200) * 25;
                const waveformTop = volumeLineTop + 4;
                const waveformHeight = Math.max(0, 39 - waveformTop - 2);
                return <button
                  key={clip.id}
                  data-clip-id={clip.id}
                  type="button"
                  className={`clip-block clip-${clipKind} ${isCompoundDisplay ? "clip-compound" : ""} ${hasClipThumbnails ? "has-thumbnails" : ""} ${!isCompoundDisplay && (clipKind === "audio" || (clipKind === "video" && clip.audioEnabled !== false)) ? "has-audio-volume" : ""} ${clip.compoundId ? "compound-member" : ""} ${selectedClipIds.includes(clip.id) || selectedClipId === clip.id ? "selected" : ""} ${draggedClipId === clip.id || clipDragPreview?.clipIds.includes(clip.id) ? "dragging" : ""}`}
                  style={{ left: `${left}px`, width: `${Math.max(width, 7)}px` }}
                  onPointerDown={(event) => beginClipDrag(event, clip)}
                  onPointerMove={(event) => moveClipDragPointer(event, clip)}
                  onPointerUp={(event) => finishClipDrag(event, clip)}
                  onPointerCancel={(event) => finishClipDrag(event, clip)}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (event.ctrlKey || event.metaKey || event.shiftKey) {
                      const clickedGroupIds = new Set(expandCompoundClipIds(clipsRef.current, [clip.id]));
                      const nextIds = selectedClipIds.includes(clip.id)
                        ? selectedClipIds.filter((id) => !clickedGroupIds.has(id))
                        : expandCompoundClipIds(clipsRef.current, [...selectedClipIds, ...clickedGroupIds]);
                      setSelectedClipIds(nextIds);
                      setSelectedClipId(nextIds.at(-1) ?? null);
                      activateResizeForClip(clip);
                      setMessage(`${nextIds.length} clips selected.`);
                    }
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    const baseClipIds = selectedClipIds.includes(clip.id) ? selectedClipIds : [clip.id];
                    const contextClipIds = expandCompoundClipIds(clipsRef.current, baseClipIds);
                    setSelectedClipId(clip.id);
                    setSelectedClipIds(contextClipIds);
                    activateResizeForClip(clip);
                    setSelectedCaptionId(null);
                    setSelectedCaptionIds([]);
                    setSelectedTransitionId(null);
                    setTimelineContextMenu({
                      clipId: clip.id,
                      clipIds: contextClipIds,
                      left: Math.max(8, Math.min(event.clientX, window.innerWidth - 248)),
                      top: Math.max(8, Math.min(event.clientY, window.innerHeight - 228)),
                    });
                  }}
                  title={isCompoundDisplay
                    ? `Compound Clip · ${clip.compoundMemberCount} clips inside · Drag to move the whole composition · ${formatTime(clipDuration)}`
                    : `${item.fileName} · drag vertically to create a track, horizontally to move; Ctrl/⌘-click to multi-select · ${formatTime(clipDuration)}`}
                >
                  {hasClipThumbnails && <span className="clip-thumbnail-strip" aria-hidden="true">
                    {clipThumbnails.map((thumbnail, index) => <img
                      key={`${clip.id}-thumbnail-${index}`}
                      src={thumbnail}
                      alt=""
                      draggable={false}
                    />)}
                  </span>}
                  {hasClipThumbnails && <span className="clip-thumbnail-tint" aria-hidden="true" />}
                  {waveformBars.length > 0 && <span className="clip-waveform" style={{ top: `${waveformTop}px` }} aria-hidden="true">
                    {waveformBars.map((peak, index) => {
                      const barHeight = peak > 0.004
                        ? Math.max(1.2, Math.min(waveformHeight, Math.pow(peak, 0.82) * waveformHeight))
                        : 0;
                      const peakTip = getWaveformPeakTipColor(
                        peak,
                        item.waveformPeakLevel ?? 0,
                        clipAudioVolume,
                      );
                      const tipHeight = Math.min(2.2, Math.max(1.1, barHeight * 0.22));
                      const waveformBase = "rgba(255, 255, 255, .48)";
                      const barBackground = peakTip && barHeight >= 4
                        ? `linear-gradient(to top, ${waveformBase} 0%, ${waveformBase} calc(100% - ${tipHeight}px), ${peakTip} calc(100% - ${tipHeight}px), ${peakTip} 100%)`
                        : waveformBase;
                      return <i
                        key={`${clip.id}-wave-${index}`}
                        style={{
                          height: `${barHeight}px`,
                          background: barBackground,
                          boxShadow: "0 0 1px rgba(255, 255, 255, .16)",
                        }}
                      />;
                    })}
                  </span>}
                  {!isCompoundDisplay && (clipKind === "audio" || (clipKind === "video" && clip.audioEnabled !== false)) && <span
                    className="clip-volume-line"
                    role="slider"
                    aria-label="Drag to adjust this clip's audio volume"
                    aria-valuemin={0}
                    aria-valuemax={200}
                    aria-valuenow={Math.round(clip.audioVolume ?? 100)}
                    title={`Drag vertically to adjust volume: ${Math.round(clip.audioVolume ?? 100)}%`}
                    style={{ top: `${volumeLineTop + 3}px` }}
                    onPointerDown={(event) => beginClipAudioVolumeDrag(event, clip)}
                    onPointerMove={moveClipAudioVolumeDrag}
                    onPointerUp={finishClipAudioVolumeDrag}
                    onPointerCancel={finishClipAudioVolumeDrag}
                    onClick={(event) => event.stopPropagation()}
                  />}
                  <span className="clip-film">{isCompoundDisplay ? "▣" : mediaIcon(clipKind)}</span>
                  <span className="clip-label">{isCompoundDisplay ? "Compound Clip" : item.fileName}</span>
                  {isCompoundDisplay && <span className="clip-compound-count">{clip.compoundMemberCount} clips inside</span>}
                  {!isCompoundDisplay && (clipKind === "video" || clipKind === "audio") && <span
                    className={`clip-audio-indicator ${clip.audioMuted === true || clip.audioEnabled === false || (clip.audioVolume ?? 100) === 0 ? "muted" : ""}`}
                    title={clip.audioMuted === true || clip.audioEnabled === false || (clip.audioVolume ?? 100) === 0 ? "Clip audio muted" : `Clip volume: ${Math.round(clip.audioVolume ?? 100)}%`}
                    aria-label={clip.audioMuted === true || clip.audioEnabled === false || (clip.audioVolume ?? 100) === 0 ? "Clip audio muted" : "Clip audio enabled"}
                  >{clip.audioMuted === true || clip.audioEnabled === false || (clip.audioVolume ?? 100) === 0 ? "⊘" : "♫"}</span>}
                  <small>{formatTime(clipDuration)}</small>
                  <span className="clip-resize-handle left"
                  title="Drag to trim or extend the clip start" role="slider" aria-label="Clip start"
                  aria-valuetext={formatTime(timelineStart)}
                  onPointerDown={(event) => beginClipResize(event, resizedClip, "start")}
                  onPointerMove={moveClipResize} onPointerUp={finishClipResize}
                  onPointerCancel={finishClipResize} onClick={(event) => event.stopPropagation()} />
                  <span className="clip-resize-handle right"
                  title="Drag to trim or extend the clip end" role="slider" aria-label="Clip end"
                  aria-valuetext={formatTime(getClipEnd(resizedClip))}
                  onPointerDown={(event) => beginClipResize(event, resizedClip, "end")}
                  onPointerMove={moveClipResize} onPointerUp={finishClipResize}
                  onPointerCancel={finishClipResize} onClick={(event) => event.stopPropagation()} />
                </button>;
                })}
                {(transitionTimelinePreview ?? transitions).filter((transition) => transition.trackId === track.id).map((transition) => {
                  const actualWidth = timelineTimeToPixels(transition.durationSeconds, timelinePixelsPerSecond);
                  const width = Math.max(68, actualWidth);
                  const left = timelineTimeToPixels(transition.timelineStart, timelinePixelsPerSecond) - (width - actualWidth) / 2;
                  return <div key={transition.id} className="timeline-transition-item" style={{ left: `${left}px`, width: `${width}px` }}>
                    <button type="button"
                    className={selectedTransitionId === transition.id ? "timeline-transition-block selected" : "timeline-transition-block"}
                    onPointerDown={(event) => beginTimelineTransitionDrag(event, transition)}
                    onPointerMove={moveTimelineTransitionPointer} onPointerUp={finishTimelineTransitionPointer}
                    onPointerCancel={finishTimelineTransitionPointer}
                    onClick={(event) => {
                      event.stopPropagation();
                      if (suppressTransitionClickRef.current) { suppressTransitionClickRef.current = false; return; }
                      selectTimelineTransition(transition.id);
                    }}
                    title={`${transition.type === "cross-dissolve" ? "Dissolve" : "Fade Through Black"} · ${transition.durationSeconds.toFixed(2)}s · Drag to move; drag either edge to trim`}
                    aria-label="Move or trim transition">
                    <span className="transition-resize-handle left" title="Drag to change start"
                      onPointerDown={(event) => beginTimelineTransitionResize(event, transition, "start")}
                      onPointerMove={moveTimelineTransitionPointer} onPointerUp={finishTimelineTransitionPointer}
                      onPointerCancel={finishTimelineTransitionPointer}/>
                    <span className="transition-block-icon">{transition.type === "cross-dissolve" ? "⇄" : "◐"}</span>
                    <small>{transition.type === "dip-black" ? "BLACKOUT" : "DISSOLVE"}</small>
                    {width >= 112 && <span className="transition-block-duration">{transition.durationSeconds.toFixed(1)}s</span>}
                    <span className="transition-resize-handle right" title="Drag to change end"
                      onPointerDown={(event) => beginTimelineTransitionResize(event, transition, "end")}
                      onPointerMove={moveTimelineTransitionPointer} onPointerUp={finishTimelineTransitionPointer}
                      onPointerCancel={finishTimelineTransitionPointer}/>
                    </button>

                  </div>;
                })}
                {transitionDropTarget?.trackId === track.id && (() => {
                  const width = Math.max(68, timelineTimeToPixels(transitionDuration, timelinePixelsPerSecond));
                  const left = timelineTimeToPixels(transitionDropTarget.cutTime, timelinePixelsPerSecond) - width / 2;
                  return <div
                    className="transition-drop-preview"
                    style={{ left: `${left}px`, width: `${width}px` }}
                    aria-hidden="true"
                  />;
                })()}
              </div>
              </div>;
            })}
            {captionMarqueeRect && <div
              className="timeline-selection-marquee"
              style={{
                left: `${captionMarqueeRect.left}px`,
                top: `${captionMarqueeRect.top}px`,
                width: `${captionMarqueeRect.width}px`,
                height: `${captionMarqueeRect.height}px`,
              }}
              aria-hidden="true"
            />}
            </div>
            <div
            className="timeline-playhead"
            style={{
              left: `${TIMELINE_LABEL_WIDTH + timelineTimeToPixels(playhead, timelinePixelsPerSecond)}px`,
              height: `${28 + timelineTracks.length * 43 + Math.max(0, timelineTracks.length - 1) * 6}px`,
            }}
            >
            <button
              type="button"
              className="timeline-playhead-handle"
              aria-label="Drag playhead"
              title={`${formatTime(playhead)} · Drag to seek`}
              onPointerDown={startPlayheadDrag}
              onPointerMove={movePlayheadDrag}
              onPointerUp={finishPlayheadDrag}
              onPointerCancel={finishPlayheadDrag}
            />
            </div>
          </div>
          <div className="status-message sr-only" role="status" aria-live="polite">{message}</div>
          </section>

      {pendingRelink && <div className="modal-backdrop relink-backdrop" role="presentation">
        <section className="relink-dialog" role="dialog" aria-modal="true" aria-labelledby="relink-title">
          <div className="export-dialog-header">
            <div><div className="inspector-label">PROJECT RECOVERY</div><h2 id="relink-title">Missing media files</h2></div>
            <button className="modal-close" onClick={() => setPendingRelink(null)} aria-label="Close" disabled={Boolean(pendingRelink.busyMediaId)}>×</button>
          </div>
          <p className="relink-intro">
            This project is safe. Its timeline, cuts, transitions, and settings are still intact.
            Choose the new location for each missing source. EasyVideoCut will also look in that
            same folder for other files with their original names.
          </p>
          <div className="relink-progress">
            <strong>
              {pendingRelink.missingIds.filter((id) => Boolean(pendingRelink.resolvedPaths[id])).length}
              {" / "}
              {pendingRelink.missingIds.length} files linked
            </strong>
            <span>{pendingRelink.missingIds.length - pendingRelink.missingIds.filter((id) => Boolean(pendingRelink.resolvedPaths[id])).length} remaining</span>
          </div>
          <div className="relink-file-list">
            {pendingRelink.missingIds.map((id) => {
              const source = pendingRelink.project.media.find((item) => item.id === id);
              if (!source) return null;
              const linkedPath = pendingRelink.resolvedPaths[id];
              return <div className="relink-file-row" key={id}>
                <div className="relink-file-info">
                  <strong title={source.fileName}>{source.fileName}</strong>
                  <span className={linkedPath ? "relink-file-state linked" : "relink-file-state"}>
                    {linkedPath ? `Linked as ${getPathFileName(linkedPath)}` : `${(source.kind ?? "video").toUpperCase()} · Missing`}
                  </span>
                </div>
                <button type="button" className="project-action relink-choose-button" onClick={() => void chooseRelinkMediaFile(id)} disabled={Boolean(pendingRelink.busyMediaId)}>
                  {pendingRelink.busyMediaId === id ? "Checking…" : linkedPath ? "Change file" : "Choose file"}
                </button>
              </div>;
            })}
          </div>
          {pendingRelink.error && <p className="relink-error" role="alert">{pendingRelink.error}</p>}
          <p className="relink-note">Files are matched by their saved names in the selected folder. Renamed files can be selected manually.</p>
          <div className="export-dialog-actions">
            <button type="button" className="project-action" onClick={() => setPendingRelink(null)} disabled={Boolean(pendingRelink.busyMediaId)}>Cancel</button>
            <button
              type="button"
              className="export-button"
              onClick={() => void finishPendingProjectRelink()}
              disabled={Boolean(pendingRelink.busyMediaId) || pendingRelink.missingIds.some((id) => !pendingRelink.resolvedPaths[id])}
            >
              {pendingRelink.busyMediaId === "finishing" ? "Opening project…" : "Relink Media"}
            </button>
          </div>
        </section>
      </div>}
      {exportDialogOpen && <div className="modal-backdrop" role="presentation">
        <section className="export-dialog" role="dialog" aria-modal="true" aria-labelledby="export-title">
          <div className="export-dialog-header">
            <div><div className="inspector-label">OUTPUT SETTINGS</div><h2 id="export-title">Export project</h2></div>
            <button className="modal-close" onClick={() => setExportDialogOpen(false)} aria-label="Close" disabled={exporting}>×</button>
          </div>
          <label className="export-field">Export type
            <select disabled={exporting} value={exportSettings.mode} onChange={(event) => setExportSettings((current) => ({ ...current, mode: event.target.value as ExportMode }))}>
              <option value="video">Video</option><option value="audio">Audio only</option>
            </select>
          </label>
          {exportSettings.mode === "video" ? <>
            <label className="export-field">Video format
              <select disabled={exporting} value={exportSettings.format} onChange={(event) => setExportSettings((current) => ({ ...current, format: event.target.value as ExportFormat }))}>
                <option value="mp4">MP4 · H.264 · compatible</option>
                <option value="webm">WebM · VP9 · web</option>
                <option value="mkv">MKV · FFV1 · lossless</option>
                <option value="mov">MOV · ProRes 422 · editing</option>
              </select>
            </label>
            <label className="export-field">Resolution
              <select disabled={exporting} value={exportSettings.resolution} onChange={(event) => setExportSettings((current) => ({ ...current, resolution: event.target.value as ExportResolution }))}>
                <option value="original">Original (default)</option>
                <option value="480p">480p</option><option value="720p">720p</option>
                <option value="1080p">1080p</option><option value="1440p">1440p (2K)</option>
                <option value="2160p">2160p (4K)</option><option value="4320p">4320p (8K)</option>
              </select>
            </label>
            <label className="export-field">Export FPS
              <select disabled={exporting} value={exportSettings.fps} onChange={(event) => setExportSettings((current) => ({ ...current, fps: event.target.value as ExportFps }))}>
                <option value="original">Original (recommended)</option>
                <option value="24">24 FPS</option><option value="30">30 FPS</option>
                <option value="50">50 FPS</option><option value="60">60 FPS</option>
                <option value="custom">Custom FPS</option>
              </select>
            </label>
            {exportSettings.fps === "custom" && <label className="export-field">Custom FPS
              <input disabled={exporting} type="number" min="1" max="240" step="0.1" value={exportSettings.customFps} onChange={(event) => setExportSettings((current) => ({ ...current, customFps: Number(event.target.value) }))} />
            </label>}
            <p className="export-note">Original keeps the first source video's dimensions and frame rate when available. Other sizes preserve the selected canvas ratio.</p>
          </> : <>
            <label className="export-field">Audio format
              <select disabled={exporting} value={exportSettings.audioFormat} onChange={(event) => setExportSettings((current) => ({ ...current, audioFormat: event.target.value as AudioFormat }))}>
                <option value="mp3">MP3</option><option value="wav">WAV</option><option value="aac">AAC</option>
              </select>
            </label>
            <p className="export-note">All enabled audio clips and the audio from video clips on the timeline are mixed into one file.</p>
          </>}
          {(exporting || exportProgress) && <section className={"export-progress-panel " + (exportProgress?.phase ?? "preparing")} role="status" aria-live="polite">
            <div className="export-progress-heading">
              <span className="export-progress-status">
                <span className="export-progress-status-icon" aria-hidden="true">{exportProgress?.phase === "complete" ? "✓" : exportProgress?.phase === "failed" ? "!" : ""}</span>
                {exportProgress?.phase === "complete" ? "Export complete" : exportProgress?.phase === "failed" ? "Export failed" : exportProgress?.phase === "encoding" ? "Rendering your video" : "Preparing export"}
              </span>
              <strong>{Math.round(exportProgress?.percent ?? 0)}%</strong>
            </div>
            <div
              className="export-progress-track"
              role="progressbar"
              aria-label="Export progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(exportProgress?.percent ?? 0)}
            >
              <span className="export-progress-fill" style={{ width: Math.max(0, Math.min(100, exportProgress?.percent ?? 0)) + "%" }} />
            </div>
            <div className="export-progress-details">
              <span><small>Elapsed</small><strong>{formatElapsedTime(exportProgress?.elapsedSeconds ?? 0)}</strong></span>
              <span><small>Remaining</small><strong>{exportProgress?.phase === "complete" ? "00:00" : formatElapsedTime(exportProgress?.remainingSeconds ?? null)}</strong></span>
              {exportProgress?.speed && <span><small>Speed</small><strong>{exportProgress.speed}</strong></span>}
            </div>
          </section>}
          <div className="export-dialog-actions">
            <button className="project-action" onClick={() => setExportDialogOpen(false)} disabled={exporting}>Cancel</button>
            <button className="export-button" onClick={() => void startExport()} disabled={exporting || (exportSettings.fps === "custom" && (!Number.isFinite(exportSettings.customFps) || exportSettings.customFps < 1 || exportSettings.customFps > 240))}>
              {exporting ? <><span className="export-button-spinner" aria-hidden="true" />Exporting…</> : exportProgress?.phase === "complete" ? "Export again" : "Export " + (exportSettings.mode === "audio" ? exportSettings.audioFormat.toUpperCase() : exportSettings.format.toUpperCase())}
            </button>
          </div>
        </section>
      </div>}
      </>
      )}
    </main>
  );
}
