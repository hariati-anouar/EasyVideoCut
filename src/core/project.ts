import {
  isClipTransition,
  MAX_IMAGE_OVERLAY_OFFSET_PERCENT,
  MAX_IMAGE_OVERLAY_SCALE,
  MIN_IMAGE_OVERLAY_SCALE,
  type TimelineClip,
  type TimelineTransition,
  type ClipKeyframe,
  isClipKeyframe,
  isTimelineTransition,
  normalizeClipTransitions,
  normalizeTimelineTransitions,
} from "./timeline.ts";
import { CAPTION_STYLE_PRESETS, DEFAULT_CAPTION_STYLE_ID } from "./captions.ts";
import type { CaptionCue, CaptionStyle } from "./captions.ts";
import { MAX_CROP_ZOOM } from "./crop.ts";
import { isCropViewport } from "./crop.ts";
import type { CropTransform } from "./crop.ts";
import { isClipEffect, MAX_CLIP_EFFECTS_PER_CLIP } from "./effects.ts";
import type {
  AudioFormat,
  ExportFormat,
  ExportFps,
  ExportMode,
  ExportResolution,
} from "./export.ts";

export const PROJECT_FORMAT = "easyvideocut-project";
export const PROJECT_VERSION = 1 as const;

export type AspectRatio = "16:9" | "9:16" | "1:1" | "4:5";
export type MediaKind = "video" | "image" | "audio";
export type TrackKind = "general" | "video" | "overlay" | "audio" | "caption";

/**
 * Order track rows from the highest visual layer to the lowest:
 * captions, image overlays, base video, then audio. This order is also used
 * by the preview z-index calculation, so importing a video first can never
 * place it above and hide images or subtitles added later.
 *
 * Tracks of the same kind keep their existing relative order.
 */
export function orderTracksForTimelineLayers(tracks: readonly ProjectTrack[]): ProjectTrack[] {
  const priority: Record<TrackKind, number> = {
    caption: 0,
    overlay: 1,
    video: 2,
    audio: 3,
    general: 4,
  };

  return tracks
    .map((track, index) => ({ track, index }))
    .sort((a, b) => priority[a.track.kind] - priority[b.track.kind] || a.index - b.index)
    .map(({ track }) => track);
}

export interface ProjectMedia {
  id: string;
  fileName: string;
  durationSeconds: number;
  kind?: MediaKind;
  relativePath?: string;
  sourcePath?: string;
}

export interface ProjectTrack {
  id: string;
  name: string;
  kind: TrackKind;
  /** Visibility for visual tracks. Older projects default to visible. */
  visible?: boolean;
  /** Audio enable state for video and audio tracks. Older projects default to enabled. */
  audioEnabled?: boolean;
}

/**
 * Remove empty duplicate lanes after editing. Keep one anchor track per media
 * type (so the timeline always has a place to drop that type), while preserving
 * every track that still contains clips.
 */
export function pruneEmptyTracks(
  tracks: readonly ProjectTrack[],
  clips: readonly TimelineClip[],
  captions: readonly CaptionCue[] = [],
): ProjectTrack[] {
  const occupiedTrackIds = new Set([
    ...clips.map((clip) => clip.trackId ?? "track-video-main"),
    ...captions.map((caption) => caption.trackId),
  ]);
  const keptAnchorKinds = new Set<TrackKind>();

  const retainedTracks = tracks.filter((track) => {
    if (!keptAnchorKinds.has(track.kind)) {
      keptAnchorKinds.add(track.kind);
      return true;
    }
    return occupiedTrackIds.has(track.id);
  });
  return retainedTracks.length > 0
    ? retainedTracks
    : [{ id: "track-video-main", name: "Track 1", kind: "general" }];
}


export interface ProjectDocument {
  format: typeof PROJECT_FORMAT;
  version: typeof PROJECT_VERSION;
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  settings: {
    aspectRatio: AspectRatio;
    exportResolution: ExportResolution;
    exportFps: ExportFps;
    customFps: number;
    exportFormat: ExportFormat;
    exportMode: ExportMode;
    audioFormat: AudioFormat;
  };
  media: ProjectMedia[];
  tracks: ProjectTrack[];
  clips: TimelineClip[];
  /** Standalone transition items, separate from the clips they affect. */
  transitions: TimelineTransition[];
  captions: CaptionCue[];
  captionStyles: CaptionStyle[];
  defaultCaptionStyleId: string;
}

export function createEmptyProject(
  name = "Untitled project",
  id: string = createId(),
  now = new Date().toISOString(),
): ProjectDocument {
  return {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    id,
    name,
    createdAt: now,
    updatedAt: now,
    settings: {
      aspectRatio: "16:9",
      exportResolution: "1080p",
      exportFps: "original",
      customFps: 30,
      exportFormat: "mp4",
      exportMode: "video",
      audioFormat: "mp3",
    },
    media: [],
    tracks: [{ id: "track-video-main", name: "Track 1", kind: "general" }],
    clips: [],
    transitions: [],
    captions: [],
    captionStyles: CAPTION_STYLE_PRESETS.map((style) => ({ ...style })),
    defaultCaptionStyleId: DEFAULT_CAPTION_STYLE_ID,
  };
}

export function serializeProjectDocument(project: ProjectDocument): string {
  return JSON.stringify(project, null, 2);
}

export function parseProjectDocument(serialized: string): ProjectDocument {
  let value: unknown;
  try {
    value = JSON.parse(serialized);
  } catch {
    throw new Error("The project file is not valid JSON.");
  }
  if (!isRecord(value)) throw new Error("The project file must contain a JSON object.");
  if (value.format !== PROJECT_FORMAT) throw new Error("This file is not an EasyVideoCut project.");
  if (value.version !== PROJECT_VERSION) {
    throw new Error(`Unsupported project version: ${String(value.version)}.`);
  }

  if (isRecord(value.settings)) {
    if (value.settings.exportResolution === undefined) value.settings.exportResolution = "1080p";
    if (value.settings.exportFps === undefined) value.settings.exportFps = "original";
    if (value.settings.customFps === undefined) value.settings.customFps = 30;
    if (value.settings.exportFormat === undefined) value.settings.exportFormat = "mp4";
    if (value.settings.exportMode === undefined) value.settings.exportMode = "video";
    if (value.settings.audioFormat === undefined) value.settings.audioFormat = "mp3";
  }
  if (!Array.isArray(value.tracks) || (value.tracks.length === 0 && Array.isArray(value.clips) && value.clips.length > 0)) {
    value.tracks = [{ id: "track-video-main", name: "Video 1", kind: "video" }];
  }
  if (Array.isArray(value.media)) {
    value.media = value.media.map((item) =>
      isRecord(item) && item.kind === undefined ? { ...item, kind: "video" } : item,
    );
  }
  if (Array.isArray(value.clips)) {
    value.clips = value.clips.map((clip) =>
      isRecord(clip) && clip.trackId === undefined
        ? { ...clip, trackId: "track-video-main" }
        : clip,
    );
  }
  if (value.transitions === undefined) value.transitions = [];
  if (value.captions === undefined) value.captions = [];
  const replacedStyleIds: Record<string, string> = {
    "creator-pop": "concat-pop",
    "neon-cyan": "concat-highlight",
    "yellow-punch": "concat-flash",
    "streamer-purple": "concat-box",
    "clean-white": "classic",
    "cinema-gold": "concat-subtle",
    "retro-terminal": "concat-subtle",
    "rose-pink": "concat-pop",
    "sky-blue": "concat-highlight",
    "mint-card": "concat-karaoke",
    "orange-impact": "concat-flash",
    "lavender-glow": "concat-box",
  };
  const replacedStyleIdsSet = new Set(Object.keys(replacedStyleIds));
  if (typeof value.defaultCaptionStyleId === "string" && replacedStyleIdsSet.has(value.defaultCaptionStyleId)) {
    value.defaultCaptionStyleId = replacedStyleIds[value.defaultCaptionStyleId];
  }
  if (value.captionStyles === undefined || (Array.isArray(value.captionStyles) && value.captionStyles.length === 0)) {
    value.captionStyles = CAPTION_STYLE_PRESETS.map((style) => ({ ...style }));
  } else if (Array.isArray(value.captionStyles)) {
    const keptStyles = value.captionStyles.filter((style) =>
      isCaptionStyle(style) && !replacedStyleIdsSet.has(style.id),
    );
    const existingStyleIds = new Set(keptStyles.map((style) => style.id));
    value.captionStyles = [
      ...keptStyles,
      ...CAPTION_STYLE_PRESETS
        .filter((style) => !existingStyleIds.has(style.id))
        .map((style) => ({ ...style })),
    ];
  }
  if (Array.isArray(value.captions)) {
    value.captions = value.captions.map((caption) => {
      if (!isRecord(caption) || typeof caption.styleId !== "string") return caption;
      const replacement = replacedStyleIds[caption.styleId];
      return replacement ? { ...caption, styleId: replacement } : caption;
    });
  }
  const parsedStyleIds = new Set(
    Array.isArray(value.captionStyles)
      ? value.captionStyles.filter(isCaptionStyle).map((style) => style.id)
      : [],
  );
  if (
    typeof value.defaultCaptionStyleId !== "string" ||
    !parsedStyleIds.has(value.defaultCaptionStyleId)
  ) {
    value.defaultCaptionStyleId = parsedStyleIds.has(DEFAULT_CAPTION_STYLE_ID)
      ? DEFAULT_CAPTION_STYLE_ID
      : parsedStyleIds.values().next().value ?? DEFAULT_CAPTION_STYLE_ID;
  }
  if (Array.isArray(value.captions)) {
    value.captions = value.captions.map((caption) =>
      isRecord(caption) && typeof caption.styleId === "string" && !parsedStyleIds.has(caption.styleId)
        ? { ...caption, styleId: value.defaultCaptionStyleId }
        : caption,
    );
  }

  if (
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    typeof value.createdAt !== "string" ||
    typeof value.updatedAt !== "string" ||
    !isRecord(value.settings) ||
    !isAspectRatio(value.settings.aspectRatio) ||
    !isExportResolution(value.settings.exportResolution) ||
    !isExportFps(value.settings.exportFps) ||
    typeof value.settings.customFps !== "number" ||
    !Number.isFinite(value.settings.customFps) ||
    value.settings.customFps < 1 ||
    value.settings.customFps > 240 ||
    !isExportFormat(value.settings.exportFormat) ||
    !isExportMode(value.settings.exportMode) ||
    !isAudioFormat(value.settings.audioFormat) ||
    !Array.isArray(value.media) ||
    !Array.isArray(value.tracks) ||
    !Array.isArray(value.clips) ||
    !Array.isArray(value.transitions) ||
    !value.media.every(isProjectMedia) ||
    !value.tracks.every(isProjectTrack) ||
    !value.clips.every(isTimelineClip) ||
    !value.transitions.every(isTimelineTransition) ||
    !Array.isArray(value.captions) ||
    !value.captions.every(isCaptionCue) ||
    !Array.isArray(value.captionStyles) ||
    !value.captionStyles.every(isCaptionStyle) ||
    typeof value.defaultCaptionStyleId !== "string"
  ) throw new Error("The project file is missing required or valid fields.");

  const media = value.media as ProjectMedia[];
  const normalizedTimeline = normalizeProjectTimelineTracks(
    value.tracks as ProjectTrack[],
    media,
    value.clips as TimelineClip[],
  );
  value.tracks = normalizedTimeline.tracks;
  value.clips = normalizedTimeline.clips;
  const tracks = normalizedTimeline.tracks;
  const legacyClips = normalizeClipTransitions(normalizedTimeline.clips);
  const legacyTransitions: TimelineTransition[] = legacyClips.flatMap((from) => {
    const legacy = from.transitionOut;
    const to = legacy ? legacyClips.find((clip) => clip.id === legacy.toClipId) : undefined;
    if (!legacy || !to) return [];
    return [{
      id: `transition-${from.id}`,
      type: legacy.type,
      trackId: from.trackId ?? "track-video-main",
      fromClipId: from.id,
      toClipId: to.id,
      timelineStart: Math.max(0, to.timelineStart - legacy.durationSeconds / 2),
      durationSeconds: legacy.durationSeconds,
    }];
  });
  const rawTransitions = value.transitions as TimelineTransition[];
  const mergedTransitions = rawTransitions.length ? rawTransitions : legacyTransitions;
  const transitions = normalizeTimelineTransitions(mergedTransitions, legacyClips);
  const clips = legacyClips.map((clip) => {
    if (!clip.transitionOut) return clip;
    const copy = { ...clip };
    delete copy.transitionOut;
    return copy;
  });
  value.clips = clips;
  value.transitions = transitions;
  const captions = value.captions as CaptionCue[];
  const mediaIds = new Set(media.map((item) => item.id));
  const trackIds = new Set(tracks.map((item) => item.id));
  const captionTrackIds = new Set(tracks.filter((track) => track.kind === "caption").map((track) => track.id));
  const captionIds = new Set(captions.map((caption) => caption.id));
  const captionStyles = value.captionStyles as CaptionStyle[];
  const captionStyleIds = new Set(captionStyles.map((style) => style.id));
  const transitionIds = new Set(transitions.map((transition) => transition.id));
  if (
    mediaIds.size !== media.length ||
    transitionIds.size !== transitions.length ||
    trackIds.size !== tracks.length ||
    captionIds.size !== captions.length ||
    captionStyleIds.size !== captionStyles.length ||
    !captionStyleIds.has(value.defaultCaptionStyleId as string) ||
    !clips.every((clip) => mediaIds.has(clip.mediaId) && trackIds.has(clip.trackId ?? "track-video-main")) ||
    !captions.every((caption) => captionTrackIds.has(caption.trackId) && captionStyleIds.has(caption.styleId))
  ) throw new Error("The project timeline references missing or duplicate media, caption, style, or track data.");

  return value as unknown as ProjectDocument;
}

/**
 * Older builds allowed different media types to share one timeline lane.
 * Split those clips into typed lanes when opening a project, while preserving
 * extracted audio: an audio lane may intentionally reference the original
 * video file because its audio stream is being used.
 */
function normalizeProjectTimelineTracks(
  sourceTracks: readonly ProjectTrack[],
  media: readonly ProjectMedia[],
  sourceClips: readonly TimelineClip[],
): { tracks: ProjectTrack[]; clips: TimelineClip[] } {
  const tracks = sourceTracks.map((track) => ({ ...track }));
  const mediaById = new Map(media.map((item) => [item.id, item]));
  const trackById = new Map(tracks.map((track) => [track.id, track]));
  const laneIdsBySource = new Map<string, Map<TrackKind, string>>();
  const usedIds = new Set(tracks.map((track) => track.id));

  const prefixForKind = (kind: TrackKind): string => kind === "video" ? "Video"
    : kind === "overlay" ? "Images"
      : kind === "audio" ? "Audio"
        : kind === "caption" ? "Captions" : "Track";

  const nextName = (kind: TrackKind): string => {
    const prefix = prefixForKind(kind);
    let number = 1;
    while (tracks.some((track) => track.name === `${prefix} ${number}`)) number += 1;
    return `${prefix} ${number}`;
  };

  const clips = sourceClips.map((clip) => {
    const sourceTrackId = clip.trackId ?? "track-video-main";
    const sourceTrack = trackById.get(sourceTrackId);
    const sourceMedia = mediaById.get(clip.mediaId);
    if (!sourceTrack || !sourceMedia) return { ...clip, trackId: sourceTrackId };

    // Audio tracks may point to a video source after Extract audio. Keep the
    // track's role in that case; otherwise follow the actual media type.
    const kind: TrackKind = sourceTrack.kind === "audio" ? "audio"
      : sourceMedia.kind === "image" ? "overlay"
        : sourceMedia.kind === "audio" ? "audio" : "video";

    let sourceLanes = laneIdsBySource.get(sourceTrackId);
    if (!sourceLanes) {
      sourceLanes = new Map<TrackKind, string>();
      laneIdsBySource.set(sourceTrackId, sourceLanes);
    }

    let targetTrackId = sourceLanes.get(kind);
    if (!targetTrackId) {
      if (sourceLanes.size === 0 && sourceTrack.kind !== "caption") {
        targetTrackId = sourceTrackId;
        sourceTrack.kind = kind;
        if (!sourceTrack.name.toLowerCase().startsWith(prefixForKind(kind).toLowerCase())) {
          sourceTrack.name = nextName(kind);
        }
      } else {
        const baseId = `${sourceTrackId}::${kind}`;
        targetTrackId = baseId;
        let suffix = 2;
        while (usedIds.has(targetTrackId)) {
          targetTrackId = `${baseId}-${suffix}`;
          suffix += 1;
        }
        usedIds.add(targetTrackId);
        const created: ProjectTrack = {
          ...sourceTrack,
          id: targetTrackId,
          name: nextName(kind),
          kind,
        };
        const sourceIndex = tracks.findIndex((track) => track.id === sourceTrackId);
        tracks.splice(sourceIndex < 0 ? tracks.length : sourceIndex + sourceLanes.size, 0, created);
        trackById.set(targetTrackId, created);
      }
      sourceLanes.set(kind, targetTrackId);
    }

    return { ...clip, trackId: targetTrackId };
  });

  return { tracks, clips };
}

function isCaptionCue(value: unknown): value is CaptionCue {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.trackId === "string" &&
    typeof value.start === "number" && Number.isFinite(value.start) && value.start >= 0 &&
    typeof value.end === "number" && Number.isFinite(value.end) && value.end > value.start &&
    typeof value.text === "string" &&
    typeof value.styleId === "string"
  );
}
function isCaptionStyle(value: unknown): value is CaptionStyle {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.fontFamily === "string" &&
    typeof value.fontSize === "number" && Number.isFinite(value.fontSize) && value.fontSize >= 8 && value.fontSize <= 160 &&
    typeof value.color === "string" &&
    typeof value.backgroundColor === "string" &&
    typeof value.backgroundOpacity === "number" && Number.isFinite(value.backgroundOpacity) && value.backgroundOpacity >= 0 && value.backgroundOpacity <= 1 &&
    typeof value.outlineColor === "string" &&
    typeof value.outlineWidth === "number" && Number.isFinite(value.outlineWidth) && value.outlineWidth >= 0 && value.outlineWidth <= 12 &&
    typeof value.bold === "boolean" &&
    typeof value.italic === "boolean" &&
    (value.alignment === "left" || value.alignment === "center" || value.alignment === "right") &&
    typeof value.positionY === "number" && Number.isFinite(value.positionY) && value.positionY >= 5 && value.positionY <= 95 &&
    (value.description === undefined || typeof value.description === "string") &&
    (value.sample === undefined || typeof value.sample === "string") &&
    (value.textCase === undefined || value.textCase === "original" || value.textCase === "upper")
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isExportResolution(value: unknown): value is ExportResolution {
  return ["original", "480p", "720p", "1080p", "1440p", "2160p", "4320p"].includes(String(value));
}
function isExportFps(value: unknown): value is ExportFps {
  return ["original", "24", "30", "50", "60", "custom"].includes(String(value));
}
function isExportFormat(value: unknown): value is ExportFormat {
  return ["mp4", "webm", "mkv", "mov"].includes(String(value));
}
function isExportMode(value: unknown): value is ExportMode {
  return value === "video" || value === "audio";
}
function isAudioFormat(value: unknown): value is AudioFormat {
  return value === "mp3" || value === "wav" || value === "aac";
}
function isAspectRatio(value: unknown): value is AspectRatio {
  return value === "16:9" || value === "9:16" || value === "1:1" || value === "4:5";
}
function isProjectMedia(value: unknown): value is ProjectMedia {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.fileName === "string" &&
    typeof value.durationSeconds === "number" &&
    Number.isFinite(value.durationSeconds) &&
    value.durationSeconds >= 0 &&
    (value.kind === undefined || value.kind === "video" || value.kind === "image" || value.kind === "audio") &&
    (value.relativePath === undefined || typeof value.relativePath === "string") &&
    (value.sourcePath === undefined || typeof value.sourcePath === "string")
  );
}
function isProjectTrack(value: unknown): value is ProjectTrack {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    (value.kind === "general" || value.kind === "video" || value.kind === "overlay" || value.kind === "audio" || value.kind === "caption") &&
    (value.visible === undefined || typeof value.visible === "boolean") &&
    (value.audioEnabled === undefined || typeof value.audioEnabled === "boolean")
  );
}
function isValidClipKeyframes(value: unknown, clipDuration: number): value is ClipKeyframe[] {
  if (!Array.isArray(value) || value.length > 500) return false;
  const accepted: ClipKeyframe[] = [];
  for (const candidate of value) {
    if (!isClipKeyframe(candidate) || candidate.time > clipDuration + 0.0001) return false;
    if (accepted.some((existing) =>
      existing.property === candidate.property && Math.abs(existing.time - candidate.time) <= 0.0001
    )) return false;
    accepted.push(candidate);
  }
  return true;
}

function isTimelineClip(value: unknown): value is TimelineClip {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.mediaId === "string" &&
    typeof value.sourceStart === "number" &&
    Number.isFinite(value.sourceStart) &&
    typeof value.sourceEnd === "number" &&
    Number.isFinite(value.sourceEnd) &&
    value.sourceEnd > value.sourceStart &&
    typeof value.timelineStart === "number" &&
    Number.isFinite(value.timelineStart) &&
    value.timelineStart >= 0 &&
    (value.trackId === undefined || typeof value.trackId === "string") &&
    (value.compoundId === undefined || (typeof value.compoundId === "string" && value.compoundId.trim().length > 0)) &&
    (value.audioEnabled === undefined || typeof value.audioEnabled === "boolean") &&
    (value.audioMuted === undefined || typeof value.audioMuted === "boolean") &&
    (value.audioVolume === undefined || (
      typeof value.audioVolume === "number" && Number.isFinite(value.audioVolume) &&
      value.audioVolume >= 0 && value.audioVolume <= 200
    )) &&
    (value.audioFadeInSeconds === undefined || (
      typeof value.audioFadeInSeconds === "number" && Number.isFinite(value.audioFadeInSeconds) &&
      value.audioFadeInSeconds >= 0 && value.audioFadeInSeconds <= 5
    )) &&
    (value.audioFadeOutSeconds === undefined || (
      typeof value.audioFadeOutSeconds === "number" && Number.isFinite(value.audioFadeOutSeconds) &&
      value.audioFadeOutSeconds >= 0 && value.audioFadeOutSeconds <= 5
    )) &&
    (value.transitionOut === undefined || isClipTransition(value.transitionOut)) &&
    (value.crop === undefined || isCropTransform(value.crop)) &&
    (value.cropMask === undefined || isCropViewport(value.cropMask)) &&
    (value.overlay === undefined || isImageOverlayTransform(value.overlay)) &&
    (value.effects === undefined || (
      Array.isArray(value.effects) &&
      value.effects.length <= MAX_CLIP_EFFECTS_PER_CLIP &&
      value.effects.every(isClipEffect)
    )) &&
    (value.opacity === undefined || (typeof value.opacity === "number" && Number.isFinite(value.opacity) && value.opacity >= 0 && value.opacity <= 1)) &&
    (value.keyframes === undefined || isValidClipKeyframes(value.keyframes, value.sourceEnd - value.sourceStart))
  );
}
function isImageOverlayTransform(value: unknown): value is { scale: number; positionX: number; positionY: number } {
  return (
    isRecord(value) &&
    typeof value.scale === "number" && Number.isFinite(value.scale) &&
      value.scale >= MIN_IMAGE_OVERLAY_SCALE && value.scale <= MAX_IMAGE_OVERLAY_SCALE &&
    typeof value.positionX === "number" && Number.isFinite(value.positionX) && value.positionX >= 0 && value.positionX <= 100 &&
    typeof value.positionY === "number" && Number.isFinite(value.positionY) && value.positionY >= 0 && value.positionY <= 100 &&
    (value.offsetX === undefined || (typeof value.offsetX === "number" && Number.isFinite(value.offsetX) && Math.abs(value.offsetX) <= MAX_IMAGE_OVERLAY_OFFSET_PERCENT)) &&
    (value.offsetY === undefined || (typeof value.offsetY === "number" && Number.isFinite(value.offsetY) && Math.abs(value.offsetY) <= MAX_IMAGE_OVERLAY_OFFSET_PERCENT))
  );
}
function isCropTransform(value: unknown): value is CropTransform {
  return (
    isRecord(value) &&
    (value.fitMode === "fit" || value.fitMode === "fill") &&
    typeof value.zoom === "number" && Number.isFinite(value.zoom) && value.zoom >= 0.25 && value.zoom <= MAX_CROP_ZOOM &&
    typeof value.positionX === "number" && Number.isFinite(value.positionX) && value.positionX >= 0 && value.positionX <= 100 &&
    typeof value.positionY === "number" && Number.isFinite(value.positionY) && value.positionY >= 0 && value.positionY <= 100 &&
    (value.rotation === undefined || (typeof value.rotation === "number" && Number.isFinite(value.rotation) && value.rotation >= 0 && value.rotation < 360)) &&
    (value.mirrorHorizontal === undefined || typeof value.mirrorHorizontal === "boolean")
  );
}
function createId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `project-${Date.now()}`;
}
