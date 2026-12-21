import type { CropTransform, CropViewport } from "./crop.ts";
import type { ClipEffect } from "./effects.ts";
import { MIN_CAPTION_DURATION_SECONDS, type CaptionCue } from "./captions.ts";

export interface ImageOverlayTransform {
  scale: number;
  /** Legacy placement within the unused space around the image. */
  positionX: number;
  positionY: number;
  /** Free offsets, in canvas percentages, so images can extend beyond the canvas. */
  offsetX?: number;
  offsetY?: number;
}

export const MIN_IMAGE_OVERLAY_SCALE = 0.1;
export const MAX_IMAGE_OVERLAY_SCALE = 10;
export const MAX_IMAGE_OVERLAY_OFFSET_PERCENT = 10000;

export const DEFAULT_IMAGE_OVERLAY: ImageOverlayTransform = {
  scale: 0.35,
  positionX: 50,
  positionY: 50,
  offsetX: 0,
  offsetY: 0,
};

export function getImageOverlayPositionPercent(
  overlay: ImageOverlayTransform,
): { left: number; top: number } {
  return {
    left: (1 - overlay.scale) * overlay.positionX + (overlay.offsetX ?? 0),
    top: (1 - overlay.scale) * overlay.positionY + (overlay.offsetY ?? 0),
  };
}

export function snapImageOverlayOffsetToCenter(
  overlay: ImageOverlayTransform,
  axis: "x" | "y",
  candidateOffset: number,
  frameSizePx: number,
  thresholdPx: number,
): number | null {
  const position = axis === "x" ? overlay.positionX : overlay.positionY;
  const center = (1 - overlay.scale) * position + candidateOffset + overlay.scale * 50;
  if (Math.abs(center - 50) * frameSizePx / 100 > thresholdPx) return null;
  return candidateOffset + 50 - center;
}

export interface TimelineClip {
  id: string;
  mediaId: string;
  /** Shared ID for clips that act as one compound timeline group. */
  compoundId?: string;
  sourceStart: number;
  sourceEnd: number;
  timelineStart: number;
  trackId?: string;
  /** Whether this clip should play/export the source file's embedded audio. */
  audioEnabled?: boolean;
  /** Per-clip audio gain, expressed as a percentage from 0 to 200. */
  audioVolume?: number;
  /** Audio fade-in duration measured from the start of this clip, in seconds. */
  audioFadeInSeconds?: number;
  /** Audio fade-out duration measured back from the end of this clip, in seconds. */
  audioFadeOutSeconds?: number;
  /** Mutes only this clip without changing the containing track. */
  audioMuted?: boolean;
  /** Optional transition from this clip to the next clip on the same track. */
  transitionOut?: ClipTransition;
  crop?: CropTransform;
  /** Optional transparent viewport mask for picture-in-picture style cropping. */
  cropMask?: CropViewport;
  overlay?: ImageOverlayTransform;
  /** Visual effects applied to this clip in preview and video export. */
  effects?: ClipEffect[];
  /** Base layer opacity, from 0 (transparent) to 1 (opaque). */
  opacity?: number;
  /** Clip-local animation keyframes. Times are seconds from this clip's timeline start. */
  keyframes?: ClipKeyframe[];
}

export type KeyframeProperty = "positionX" | "positionY" | "scale" | "rotation" | "opacity" | "volume";
export type KeyframeInterpolation = "linear" | "ease-in" | "ease-out" | "ease-in-out";

export interface ClipKeyframe {
  id: string;
  property: KeyframeProperty;
  time: number;
  value: number;
  interpolation?: KeyframeInterpolation;
}

const KEYFRAME_EPSILON = 0.0001;

export function isKeyframeProperty(value: unknown): value is KeyframeProperty {
  return value === "positionX" || value === "positionY" || value === "scale" ||
    value === "rotation" || value === "opacity" || value === "volume";
}

export function isKeyframeInterpolation(value: unknown): value is KeyframeInterpolation {
  return value === undefined || value === "linear" || value === "ease-in" ||
    value === "ease-out" || value === "ease-in-out";
}

export function isClipKeyframe(value: unknown): value is ClipKeyframe {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const keyframe = value as Record<string, unknown>;
  if (
    typeof keyframe.id !== "string" || !keyframe.id.trim() ||
    !isKeyframeProperty(keyframe.property) ||
    typeof keyframe.time !== "number" || !Number.isFinite(keyframe.time) || keyframe.time < 0 ||
    typeof keyframe.value !== "number" || !Number.isFinite(keyframe.value) ||
    !isKeyframeInterpolation(keyframe.interpolation)
  ) return false;
  const propertyValue = keyframe.value;
  switch (keyframe.property) {
    case "positionX":
    case "positionY": return propertyValue >= 0 && propertyValue <= 100;
    case "scale": return propertyValue >= 0.1 && propertyValue <= 10;
    case "rotation": return propertyValue >= 0 && propertyValue <= 360;
    case "opacity": return propertyValue >= 0 && propertyValue <= 1;
    case "volume": return propertyValue >= 0 && propertyValue <= 200;
  }
}

function clipKeyframeBaseValue(clip: TimelineClip, property: KeyframeProperty): number {
  switch (property) {
    case "positionX": return clip.crop?.positionX ?? clip.overlay?.positionX ?? 50;
    case "positionY": return clip.crop?.positionY ?? clip.overlay?.positionY ?? 50;
    case "scale": return clip.crop?.zoom ?? clip.overlay?.scale ?? 1;
    case "rotation": return clip.crop?.rotation ?? 0;
    case "opacity": return clip.opacity ?? 1;
    case "volume": return clip.audioVolume ?? 100;
  }
}

function applyKeyframeEase(progress: number, interpolation: KeyframeInterpolation | undefined): number {
  const t = Math.max(0, Math.min(1, progress));
  switch (interpolation) {
    case "ease-in": return t * t;
    case "ease-out": return 1 - (1 - t) * (1 - t);
    case "ease-in-out": return t * t * (3 - 2 * t);
    default: return t;
  }
}

/** Evaluate one animated clip property at clip-local time. */
export function getClipKeyframedValue(
  clip: TimelineClip,
  property: KeyframeProperty,
  time: number,
  baseValue = clipKeyframeBaseValue(clip, property),
): number {
  const keyframes = (clip.keyframes ?? [])
    .filter((item) => item.property === property)
    .sort((a, b) => a.time - b.time);
  if (!keyframes.length || !Number.isFinite(time)) return baseValue;
  const first = keyframes[0]!;
  if (time < first.time - KEYFRAME_EPSILON) return baseValue;
  if (time <= first.time + KEYFRAME_EPSILON) return first.value;
  for (let index = 0; index < keyframes.length - 1; index += 1) {
    const left = keyframes[index]!;
    const right = keyframes[index + 1]!;
    if (time <= right.time + KEYFRAME_EPSILON) {
      const span = right.time - left.time;
      if (span <= KEYFRAME_EPSILON) return right.value;
      const progress = applyKeyframeEase((time - left.time) / span, left.interpolation);
      return left.value + (right.value - left.value) * progress;
    }
  }
  return keyframes[keyframes.length - 1]!.value;
}

/** Add or replace a property keyframe at a clip-local time. */
export function upsertClipKeyframe(
  clip: TimelineClip,
  property: KeyframeProperty,
  time: number,
  value: number,
  id: string,
  interpolation: KeyframeInterpolation = "linear",
): TimelineClip {
  if (!Number.isFinite(time) || time < 0 || time > getClipDuration(clip) + KEYFRAME_EPSILON) {
    throw new RangeError("A keyframe must be placed inside the selected clip.");
  }
  if (!Number.isFinite(value) || !id.trim()) throw new RangeError("A keyframe needs a valid value and id.");
  const existing = (clip.keyframes ?? []).filter((item) =>
    item.property !== property || Math.abs(item.time - time) > KEYFRAME_EPSILON
  );
  return {
    ...clip,
    keyframes: [...existing, { id, property, time: Math.max(0, Math.min(getClipDuration(clip), time)), value, interpolation }]
      .sort((a, b) => a.time - b.time || a.property.localeCompare(b.property)),
  };
}

/** Remove a property keyframe at a clip-local time, if one exists. */
export function removeClipKeyframe(
  clip: TimelineClip,
  property: KeyframeProperty,
  time: number,
): TimelineClip {
  const keyframes = (clip.keyframes ?? []).filter((item) =>
    item.property !== property || Math.abs(item.time - time) > KEYFRAME_EPSILON
  );
  if (keyframes.length) return { ...clip, keyframes };
  const next = { ...clip };
  delete next.keyframes;
  return next;
}

function getSplitKeyframes(clip: TimelineClip, offset: number, side: "left" | "right"): ClipKeyframe[] | undefined {
  if (!clip.keyframes?.length) return undefined;
  const properties = [...new Set(clip.keyframes.map((item) => item.property))];
  const result: ClipKeyframe[] = [];
  for (const property of properties) {
    const frames = clip.keyframes.filter((item) => item.property === property);
    const boundaryValue = getClipKeyframedValue(clip, property, offset);
    if (side === "left") {
      result.push(...frames.filter((item) => item.time < offset - KEYFRAME_EPSILON));
      result.push({ id: `kf-${clip.id}-split-left-${property}-${offset.toFixed(4)}`, property, time: offset, value: boundaryValue });
    } else {
      result.push({ id: `kf-${clip.id}-split-right-${property}-0`, property, time: 0, value: boundaryValue });
      result.push(...frames.filter((item) => item.time > offset + KEYFRAME_EPSILON)
        .map((item) => ({ ...item, time: item.time - offset })));
    }
  }
  return result.sort((a, b) => a.time - b.time || a.property.localeCompare(b.property));
}

function trimClipKeyframesStart(clip: TimelineClip, offset: number): ClipKeyframe[] | undefined {
  if (!clip.keyframes?.length) return undefined;
  const properties = [...new Set(clip.keyframes.map((item) => item.property))];
  const result: ClipKeyframe[] = [];
  for (const property of properties) {
    result.push({
      id: `kf-${clip.id}-trim-start-${property}-${offset.toFixed(4)}`,
      property, time: 0, value: getClipKeyframedValue(clip, property, offset),
    });
    result.push(...clip.keyframes.filter((item) =>
      item.property === property && item.time > offset + KEYFRAME_EPSILON
    ).map((item) => ({ ...item, time: item.time - offset })));
  }
  return result.sort((a, b) => a.time - b.time || a.property.localeCompare(b.property));
}

function trimClipKeyframesEnd(clip: TimelineClip, offset: number): ClipKeyframe[] | undefined {
  if (!clip.keyframes?.length) return undefined;
  const properties = [...new Set(clip.keyframes.map((item) => item.property))];
  const result: ClipKeyframe[] = [];
  for (const property of properties) {
    result.push(...clip.keyframes.filter((item) => item.property === property && item.time < offset - KEYFRAME_EPSILON));
    result.push({
      id: `kf-${clip.id}-trim-end-${property}-${offset.toFixed(4)}`,
      property, time: offset, value: getClipKeyframedValue(clip, property, offset),
    });
  }
  return result.sort((a, b) => a.time - b.time || a.property.localeCompare(b.property));
}

/**
 * Return every clip ID that belongs to a selected compound group, while keeping
 * unrelated selected clips in their existing order.
 */
export function expandCompoundClipIds(
  clips: readonly TimelineClip[],
  clipIds: readonly string[],
): string[] {
  const selectedIds = new Set(clipIds);
  const selectedCompoundIds = new Set(
    clips
      .filter((clip) => selectedIds.has(clip.id) && clip.compoundId)
      .map((clip) => clip.compoundId as string),
  );
  return clips
    .filter((clip) => selectedIds.has(clip.id) || (clip.compoundId !== undefined && selectedCompoundIds.has(clip.compoundId)))
    .map((clip) => clip.id);
}

/** Put selected clips into one compound group without changing their timing or tracks. */
export function compoundTimelineClips(
  clips: readonly TimelineClip[],
  clipIds: readonly string[],
  compoundId: string,
): TimelineClip[] {
  const groupId = compoundId.trim();
  if (!groupId) throw new RangeError("A compound clip needs a valid group ID.");
  const selectedIds = new Set(expandCompoundClipIds(clips, clipIds));
  if (selectedIds.size < 2) throw new RangeError("Select at least two clips to create a compound clip.");
  return clips.map((clip) => selectedIds.has(clip.id)
    ? { ...clip, compoundId: groupId }
    : { ...clip });
}

/** Remove compound grouping from the selected compound groups, preserving every clip. */
export function uncompoundTimelineClips(
  clips: readonly TimelineClip[],
  clipIds: readonly string[],
): TimelineClip[] {
  const selectedIds = new Set(expandCompoundClipIds(clips, clipIds));
  const selectedCompoundIds = new Set(
    clips
      .filter((clip) => selectedIds.has(clip.id) && clip.compoundId)
      .map((clip) => clip.compoundId as string),
  );
  return clips.map((clip) => {
    if (!clip.compoundId || !selectedCompoundIds.has(clip.compoundId)) return { ...clip };
    const copy = { ...clip };
    delete copy.compoundId;
    return copy;
  });
}

export type ClipTransitionType =
  | "cross-dissolve" | "dip-black" | "light-leak"
  | "wipe-left" | "wipe-right" | "wipe-up" | "wipe-down"
  | "slide-left" | "slide-right" | "slide-up" | "slide-down"
  | "circle-open" | "zoom-in";

const XFADE_TRANSITION_TYPES: readonly ClipTransitionType[] = [
  "light-leak",
  "wipe-left", "wipe-right", "wipe-up", "wipe-down",
  "slide-left", "slide-right", "slide-up", "slide-down",
  "circle-open", "zoom-in",
];

export function isXfadeTransitionType(value: unknown): value is Exclude<ClipTransitionType, "cross-dissolve" | "dip-black"> {
  return typeof value === "string" && XFADE_TRANSITION_TYPES.includes(value as ClipTransitionType);
}

export function isClipTransitionType(value: unknown): value is ClipTransitionType {
  return value === "cross-dissolve" || value === "dip-black" || isXfadeTransitionType(value);
}

export interface ClipTransition {
  toClipId: string;
  type: ClipTransitionType;
  /** Total duration; half plays before and half after the cut. */
  durationSeconds: number;
}

/**
 * An independent transition item on the timeline. Its time span is centred
 * on the cut between fromClipId and toClipId, but it has its own identity,
 * selection, duration and drag/trim lifecycle.
 */
export interface TimelineTransition {
  id: string;
  type: ClipTransitionType;
  trackId: string;
  fromClipId: string;
  toClipId: string;
  timelineStart: number;
  durationSeconds: number;
  /** Warm colour strength for Light Leak, from 0 (pale) to 100 (amber/red). */
  warmth?: number;
}

export const DEFAULT_LIGHT_LEAK_WARMTH = 70;
export const MIN_TRANSITION_DURATION_SECONDS = 0.1;
export const MAX_TRANSITION_DURATION_SECONDS = 4;
export const DEFAULT_TRANSITION_DURATION_SECONDS = 0.6;
export const TRANSITION_PRELOAD_SECONDS = 0.75;
/** Mount the next visual clip early enough for its first decoded frame to be ready. */
export const PREVIEW_CLIP_PRELOAD_SECONDS = 1.5;

export function isClipWithinPreviewPreloadWindow(
  clip: TimelineClip,
  timelineTime: number,
  preloadSeconds = PREVIEW_CLIP_PRELOAD_SECONDS,
): boolean {
  if (
    !Number.isFinite(timelineTime) ||
    !Number.isFinite(preloadSeconds) ||
    preloadSeconds <= 0
  ) return false;
  const untilStart = clip.timelineStart - timelineTime;
  return untilStart > 0 && untilStart <= preloadSeconds;
}
const TRANSITION_ADJACENCY_TOLERANCE_SECONDS = 0.025;

/** Integer stacking order for preview layers; incoming transition frames sit above their partner. */
export function getTimelinePreviewLayerZIndex(
  trackCount: number,
  trackOrder: number,
  isIncomingTransition: boolean,
): number {
  const count = Number.isFinite(trackCount) ? Math.max(0, Math.floor(trackCount)) : 0;
  const order = Number.isFinite(trackOrder) ? Math.max(0, Math.floor(trackOrder)) : 0;
  const trackPriority = Math.max(1, count - order + 1);
  return trackPriority * 2 + (isIncomingTransition ? 1 : 0);
}

export function isClipTransition(value: unknown): value is ClipTransition {
  if (!value || typeof value !== "object") return false;
  const transition = value as Record<string, unknown>;
  return typeof transition.toClipId === "string" &&
    transition.toClipId.length > 0 &&
    isClipTransitionType(transition.type) &&
    typeof transition.durationSeconds === "number" &&
    Number.isFinite(transition.durationSeconds) &&
    transition.durationSeconds >= MIN_TRANSITION_DURATION_SECONDS &&
    transition.durationSeconds <= MAX_TRANSITION_DURATION_SECONDS;
}

export function isTimelineTransition(value: unknown): value is TimelineTransition {
  if (!value || typeof value !== "object") return false;
  const transition = value as Record<string, unknown>;
  return typeof transition.id === "string" && transition.id.length > 0 &&
    isClipTransitionType(transition.type) &&
    typeof transition.trackId === "string" && transition.trackId.length > 0 &&
    typeof transition.fromClipId === "string" && transition.fromClipId.length > 0 &&
    typeof transition.toClipId === "string" && transition.toClipId.length > 0 &&
    typeof transition.timelineStart === "number" && Number.isFinite(transition.timelineStart) &&
    transition.timelineStart >= 0 &&
    typeof transition.durationSeconds === "number" && Number.isFinite(transition.durationSeconds) &&
    transition.durationSeconds >= MIN_TRANSITION_DURATION_SECONDS &&
    transition.durationSeconds <= MAX_TRANSITION_DURATION_SECONDS &&
    (transition.warmth === undefined ||
      (typeof transition.warmth === "number" && Number.isFinite(transition.warmth) &&
        transition.warmth >= 0 && transition.warmth <= 100));
}

/** Return two selected clips in timeline order only when they touch on the same lane. */
export function getAdjacentClipPair(
  clips: readonly TimelineClip[],
  selectedClipIds: readonly string[],
): [TimelineClip, TimelineClip] | null {
  if (selectedClipIds.length !== 2 || selectedClipIds[0] === selectedClipIds[1]) return null;
  const first = clips.find((clip) => clip.id === selectedClipIds[0]);
  const second = clips.find((clip) => clip.id === selectedClipIds[1]);
  if (!first || !second) return null;
  if ((first.trackId ?? DEFAULT_VIDEO_TRACK_ID) !== (second.trackId ?? DEFAULT_VIDEO_TRACK_ID)) return null;

  const earlier = first.timelineStart <= second.timelineStart ? first : second;
  const later = earlier.id === first.id ? second : first;
  const sameTrack = clips
    .filter((clip) => (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID) === (earlier.trackId ?? DEFAULT_VIDEO_TRACK_ID))
    .sort((x, y) => x.timelineStart - y.timelineStart || x.id.localeCompare(y.id));
  const earlierIndex = sameTrack.findIndex((clip) => clip.id === earlier.id);
  if (
    earlierIndex < 0 ||
    sameTrack[earlierIndex + 1]?.id !== later.id ||
    Math.abs(getClipEnd(earlier) - later.timelineStart) > TRANSITION_ADJACENCY_TOLERANCE_SECONDS
  ) return null;
  return [earlier, later];
}

/** Find the closest touching pair on a track to a dragged transition's drop point. */
export function getAdjacentClipPairAtTime(
  clips: readonly TimelineClip[],
  trackId: string,
  timelineTime: number,
  toleranceSeconds = 0.3,
): [TimelineClip, TimelineClip] | null {
  if (!Number.isFinite(timelineTime) || !Number.isFinite(toleranceSeconds) || toleranceSeconds < 0) {
    return null;
  }
  const sameTrack = clips
    .filter((clip) => (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID) === trackId)
    .sort((a, b) => a.timelineStart - b.timelineStart || a.id.localeCompare(b.id));

  let closest: [TimelineClip, TimelineClip] | null = null;
  let closestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < sameTrack.length - 1; index += 1) {
    const earlier = sameTrack[index]!;
    const later = sameTrack[index + 1]!;
    if (Math.abs(getClipEnd(earlier) - later.timelineStart) > TRANSITION_ADJACENCY_TOLERANCE_SECONDS) continue;
    const distance = Math.abs(timelineTime - later.timelineStart);
    if (distance <= toleranceSeconds && distance < closestDistance) {
      closest = [earlier, later];
      closestDistance = distance;
    }
  }
  return closest;
}

export interface ClipTransitionPreviewState {
  type: Exclude<ClipTransitionType, "dip-black">;
  role: "outgoing" | "incoming";
  progress: number;
}

/** Return the blend role and progress for a clip while a cross dissolve is playing. */
export function getClipTransitionPreviewState(
  clips: readonly TimelineClip[],
  clipId: string,
  timelineTime: number,
): ClipTransitionPreviewState | null {
  if (!Number.isFinite(timelineTime)) return null;
  for (const from of clips) {
    const transition = from.transitionOut;
    if (!transition || transition.type !== "cross-dissolve" || !isClipTransition(transition)) continue;
    const to = clips.find((candidate) => candidate.id === transition.toClipId);
    if (!to) continue;
    const half = transition.durationSeconds / 2;
    const start = to.timelineStart - half;
    const end = to.timelineStart + half;
    if (timelineTime < start || timelineTime >= end) continue;
    const progress = Math.max(0, Math.min(1, (timelineTime - start) / transition.durationSeconds));
    if (clipId === from.id) return { type: transition.type, role: "outgoing", progress };
    if (clipId === to.id) return { type: transition.type, role: "incoming", progress };
  }
  return null;
}

/**
 * Map a clip to its source time for preview. During a cross dissolve, use
 * available source handles outside the selected range and clamp to the file.
 */
export function getClipPreviewSourceTime(
  clip: TimelineClip,
  clips: readonly TimelineClip[],
  timelineTime: number,
  mediaDurationSeconds?: number,
): number {
  const target = clip.sourceStart + timelineTime - clip.timelineStart;
  const transitionState = getClipTransitionPreviewState(clips, clip.id, timelineTime);
  if (!transitionState) {
    return Math.max(clip.sourceStart, Math.min(clip.sourceEnd, target));
  }
  const hasMediaDuration = Number.isFinite(mediaDurationSeconds) && (mediaDurationSeconds ?? 0) > 0;
  const mediaEnd = hasMediaDuration
    ? Math.max(0, (mediaDurationSeconds ?? 0) - 0.001)
    : Math.max(clip.sourceEnd, target);
  return Math.max(0, Math.min(mediaEnd, target));
}

/** Apply or update a transition without changing clip positions or source ranges. */
export function setClipTransition(
  clips: readonly TimelineClip[],
  fromClipId: string,
  toClipId: string,
  type: ClipTransitionType,
  durationSeconds: number,
): TimelineClip[] {
  if (!isClipTransitionType(type)) throw new RangeError("Choose a supported transition.");
  if (
    !Number.isFinite(durationSeconds) ||
    durationSeconds < MIN_TRANSITION_DURATION_SECONDS ||
    durationSeconds > MAX_TRANSITION_DURATION_SECONDS
  ) throw new RangeError("Transition duration must be between 0.1 and 4 seconds.");

  const pair = getAdjacentClipPair(clips, [fromClipId, toClipId]);
  if (!pair || pair[0].id !== fromClipId || pair[1].id !== toClipId) {
    throw new RangeError("A transition needs two adjacent clips on the same track.");
  }
  const [from, to] = pair;
  const halfDuration = durationSeconds / 2;
  if (halfDuration > getClipDuration(from) || halfDuration > getClipDuration(to)) {
    throw new RangeError("The selected clips are too short for this transition duration.");
  }
  const incoming = clips.find((clip) => clip.transitionOut?.toClipId === fromClipId);
  if (
    incoming &&
    ((incoming.transitionOut?.durationSeconds ?? 0) + durationSeconds) / 2 >
      getClipDuration(from) + 0.000001
  ) {
    throw new RangeError("The incoming and outgoing transitions would overlap inside this clip.");
  }
  if (clips.some((clip) => clip.id !== fromClipId && clip.transitionOut?.toClipId === toClipId)) {
    throw new RangeError("The next clip already has an incoming transition.");
  }

  return normalizeClipTransitions(clips.map((clip) => clip.id === fromClipId
    ? { ...clip, transitionOut: { toClipId, type, durationSeconds } }
    : { ...clip }));
}

/** Drop stale transitions after clips are moved, trimmed, split, or deleted. */
export function normalizeClipTransitions(clips: readonly TimelineClip[]): TimelineClip[] {
  const tracks = new Map<string, TimelineClip[]>();
  for (const clip of clips) {
    const trackId = clip.trackId ?? DEFAULT_VIDEO_TRACK_ID;
    const group = tracks.get(trackId) ?? [];
    group.push(clip);
    tracks.set(trackId, group);
  }

  const validOutgoingIds = new Set<string>();
  const incomingHalfDurations = new Map<string, number>();
  for (const group of tracks.values()) {
    const ordered = [...group].sort((x, y) => x.timelineStart - y.timelineStart || x.id.localeCompare(y.id));
    for (let index = 0; index < ordered.length; index += 1) {
      const from = ordered[index]!;
      const transition = from.transitionOut;
      if (!transition || !isClipTransition(transition)) continue;
      const to = ordered[index + 1];
      if (
        !to ||
        to.id !== transition.toClipId ||
        Math.abs(getClipEnd(from) - to.timelineStart) > TRANSITION_ADJACENCY_TOLERANCE_SECONDS
      ) continue;

      const halfDuration = transition.durationSeconds / 2;
      const incomingHalfDuration = incomingHalfDurations.get(from.id) ?? 0;
      if (
        halfDuration > getClipDuration(from) ||
        halfDuration > getClipDuration(to) ||
        incomingHalfDuration + halfDuration > getClipDuration(from) + 0.000001 ||
        incomingHalfDurations.has(to.id)
      ) continue;
      validOutgoingIds.add(from.id);
      incomingHalfDurations.set(to.id, halfDuration);
    }
  }

  return clips.map((clip) => {
    if (!clip.transitionOut || validOutgoingIds.has(clip.id)) return { ...clip };
    const copy = { ...clip };
    delete copy.transitionOut;
    return copy;
  });
}

/** Build a standalone transition item from a validated cut. */
export function createTimelineTransition(
  pair: [TimelineClip, TimelineClip],
  type: ClipTransitionType,
  durationSeconds: number,
  id: string,
): TimelineTransition {
  if (!isClipTransitionType(type)) throw new RangeError("Choose a supported transition.");
  if (!id.trim()) throw new RangeError("A transition needs an id.");
  if (!Number.isFinite(durationSeconds) ||
      durationSeconds < MIN_TRANSITION_DURATION_SECONDS ||
      durationSeconds > MAX_TRANSITION_DURATION_SECONDS) {
    throw new RangeError("Transition duration must be between 0.1 and 4 seconds.");
  }
  const [from, to] = pair;
  if (!getAdjacentClipPair([from, to], [from.id, to.id])) {
    throw new RangeError("A transition needs two adjacent clips on the same track.");
  }
  const half = durationSeconds / 2;
  if (half > getClipDuration(from) || half > getClipDuration(to)) {
    throw new RangeError("The selected clips are too short for this transition duration.");
  }
  return {
    id,
    type,
    trackId: from.trackId ?? DEFAULT_VIDEO_TRACK_ID,
    fromClipId: from.id,
    toClipId: to.id,
    timelineStart: Math.max(0, to.timelineStart - half),
    durationSeconds,
    ...(type === "light-leak" ? { warmth: DEFAULT_LIGHT_LEAK_WARMTH } : {}),
  };
}

/** Keep transition items tied to valid cuts, following clips when their pair moves. */
export function normalizeTimelineTransitions(
  transitions: readonly TimelineTransition[],
  clips: readonly TimelineClip[],
): TimelineTransition[] {
  const accepted: TimelineTransition[] = [];
  const incomingHalf = new Map<string, number>();
  const outgoingHalf = new Map<string, number>();
  for (const transition of transitions) {
    if (!isTimelineTransition(transition)) continue;
    const pair = getAdjacentClipPair(clips, [transition.fromClipId, transition.toClipId]);
    if (!pair || pair[0].id !== transition.fromClipId || pair[1].id !== transition.toClipId) continue;
    const [from, to] = pair;
    const half = transition.durationSeconds / 2;
    const priorIncoming = incomingHalf.get(from.id) ?? 0;
    const nextOutgoing = outgoingHalf.get(to.id) ?? 0;
    if (
      half > getClipDuration(from) ||
      half > getClipDuration(to) ||
      priorIncoming + half > getClipDuration(from) + 0.000001 ||
      nextOutgoing + half > getClipDuration(to) + 0.000001 ||
      accepted.some((item) => item.id === transition.id || item.toClipId === to.id)
    ) continue;
    accepted.push({
      ...transition,
      type: transition.type,
      trackId: from.trackId ?? DEFAULT_VIDEO_TRACK_ID,
      timelineStart: Math.max(0, to.timelineStart - half),
      ...(transition.type === "light-leak"
        ? { warmth: transition.warmth ?? DEFAULT_LIGHT_LEAK_WARMTH }
        : {}),
    });
    outgoingHalf.set(from.id, (outgoingHalf.get(from.id) ?? 0) + half);
    incomingHalf.set(to.id, (incomingHalf.get(to.id) ?? 0) + half);
  }
  return accepted;
}

/** Return the active transition role for one clip at a given timeline instant. */
export function getTimelineTransitionPreviewState(
  transitions: readonly TimelineTransition[],
  clipId: string,
  timelineTime: number,
): ClipTransitionPreviewState | null {
  if (!Number.isFinite(timelineTime)) return null;
  for (const transition of transitions) {
    if (transition.type === "dip-black") continue;
    const preloadStart = transition.timelineStart - TRANSITION_PRELOAD_SECONDS;
    const end = transition.timelineStart + transition.durationSeconds;
    if (timelineTime < preloadStart || timelineTime >= end) continue;
    const progress = Math.max(0, Math.min(1,
      (timelineTime - transition.timelineStart) / transition.durationSeconds));
    if (clipId === transition.fromClipId) return { type: transition.type, role: "outgoing", progress };
    if (clipId === transition.toClipId) return { type: transition.type, role: "incoming", progress };
  }
  return null;
}

const TRANSITION_MEDIA_END_MARGIN_SECONDS = 0.001;

/**
 * Source time a layer must show during a transition. Both layers keep playing
 * their real frames: the source handle beyond a clip's trimmed range is used
 * (for split clips of one source it is simply the neighbouring footage), only
 * clamped to the media file. Nothing is ever pinned to a held frame.
 */
export function getTimelineTransitionSourceTime(
  clip: TimelineClip,
  transitions: readonly TimelineTransition[],
  timelineTime: number,
  mediaDurationSeconds?: number,
): number {
  const target = clip.sourceStart + timelineTime - clip.timelineStart;
  const participating = isClipInTransitionWindow(clip, transitions, timelineTime);
  if (!participating) return Math.max(clip.sourceStart, Math.min(clip.sourceEnd, target));
  const hasMediaDuration = Number.isFinite(mediaDurationSeconds) && (mediaDurationSeconds ?? 0) > 0;
  const mediaEnd = hasMediaDuration
    ? Math.max(0, (mediaDurationSeconds ?? 0) - TRANSITION_MEDIA_END_MARGIN_SECONDS)
    : Math.max(clip.sourceEnd, target);
  return Math.max(0, Math.min(mediaEnd, target));
}

function isClipInTransitionWindow(
  clip: TimelineClip,
  transitions: readonly TimelineTransition[],
  timelineTime: number,
): boolean {
  return transitions.some((transition) =>
    transition.type !== "dip-black" &&
    (transition.fromClipId === clip.id || transition.toClipId === clip.id) &&
    timelineTime >= transition.timelineStart - TRANSITION_PRELOAD_SECONDS &&
    timelineTime < transition.timelineStart + transition.durationSeconds
  );
}

/**
 * True while a transitioning layer would need footage that does not exist
 * (before the start or after the end of the media file, i.e. the clip has no
 * source handle on that side). The player must then rest on the file's edge
 * frame instead of being told to play: calling play() on an element that
 * already reached the end restarts it from 0, which replays the video.
 */
export function isTransitionSourceExhausted(
  clip: TimelineClip,
  transitions: readonly TimelineTransition[],
  timelineTime: number,
  mediaDurationSeconds?: number,
): boolean {
  if (!Number.isFinite(timelineTime) || !isClipInTransitionWindow(clip, transitions, timelineTime)) return false;
  const target = clip.sourceStart + timelineTime - clip.timelineStart;
  if (target < 0) return true;
  const hasMediaDuration = Number.isFinite(mediaDurationSeconds) && (mediaDurationSeconds ?? 0) > 0;
  return hasMediaDuration &&
    target > (mediaDurationSeconds ?? 0) - TRANSITION_MEDIA_END_MARGIN_SECONDS;
}

/**
 * Audio comes only from the clip that is really on the timeline at this
 * instant. A layer that is only kept alive for the visual dissolve (before its
 * cut or after its end) must stay silent, otherwise two players voice the same
 * or overlapping dialogue at once. This matches the export, which never
 * extends audio beyond a clip's own range.
 */
/**
 * During a Fade Through Black preview, preload the next shot while keeping it
 * on its first frame until the edit point. After the cut, hold the outgoing
 * shot on its last frame while the black overlay reveals the incoming shot.
 */
export function getTimelineDipBlackHoldState(
  clip: TimelineClip,
  transitions: readonly TimelineTransition[],
  timelineTime: number,
): "incoming" | "outgoing" | null {
  if (!Number.isFinite(timelineTime)) return null;
  for (const transition of transitions) {
    if (transition.type !== "dip-black") continue;
    const preloadStart = transition.timelineStart - TRANSITION_PRELOAD_SECONDS;
    const end = transition.timelineStart + transition.durationSeconds;
    if (timelineTime < preloadStart || timelineTime >= end) continue;
    if (clip.id === transition.toClipId && timelineTime < clip.timelineStart) return "incoming";
    if (clip.id === transition.fromClipId && timelineTime >= getClipEnd(clip)) return "outgoing";
  }
  return null;
}

export function isClipAudibleAtTime(clip: TimelineClip, timelineTime: number): boolean {
  return Number.isFinite(timelineTime) &&
    timelineTime >= clip.timelineStart &&
    timelineTime < getClipEnd(clip);
}

/** Opacity of a black dip transition at the current playhead position. */
export function getTimelineTransitionBlackOpacity(
  transitions: readonly TimelineTransition[],
  timelineTime: number,
): number {
  if (!Number.isFinite(timelineTime)) return 0;
  let transparency = 1;
  for (const transition of transitions) {
    if (transition.type !== "dip-black") continue;
    const half = transition.durationSeconds / 2;
    const middle = transition.timelineStart + half;
    const end = transition.timelineStart + transition.durationSeconds;
    let opacity = 0;
    if (timelineTime >= transition.timelineStart && timelineTime < middle) {
      opacity = (timelineTime - transition.timelineStart) / half;
    } else if (timelineTime >= middle && timelineTime < end) {
      opacity = 1 - (timelineTime - middle) / half;
    }
    transparency *= 1 - Math.max(0, Math.min(1, opacity));
  }
  return 1 - transparency;
}

/** Opacity of the full-frame black overlay at the current playhead position. */
export function getTransitionBlackOpacity(
  clips: readonly TimelineClip[],
  timelineTime: number,
): number {
  if (!Number.isFinite(timelineTime)) return 0;
  let remainingTransparency = 1;
  for (const from of clips) {
    const transition = from.transitionOut;
    if (!transition || transition.type !== "dip-black" || !isClipTransition(transition)) continue;
    const to = clips.find((clip) => clip.id === transition.toClipId);
    if (!to) continue;
    const halfDuration = transition.durationSeconds / 2;
    const cut = to.timelineStart;
    let opacity = 0;
    if (timelineTime >= cut - halfDuration && timelineTime < cut) {
      opacity = (timelineTime - (cut - halfDuration)) / halfDuration;
    } else if (timelineTime >= cut && timelineTime < cut + halfDuration) {
      opacity = 1 - (timelineTime - cut) / halfDuration;
    }
    remainingTransparency *= 1 - Math.max(0, Math.min(1, opacity));
  }
  return 1 - remainingTransparency;
}

export const MIN_CLIP_DURATION_SECONDS = 0.04;
export const DEFAULT_VIDEO_TRACK_ID = "track-video-main";

export function getClipDuration(clip: TimelineClip): number {
  return Math.max(0, clip.sourceEnd - clip.sourceStart);
}

export function getClipEnd(clip: TimelineClip): number {
  return clip.timelineStart + getClipDuration(clip);
}

/** Gain envelope for a clip-relative playback time, combining its fade-in and fade-out. */
export function getClipAudioFadeGain(clip: TimelineClip, elapsedSeconds: number): number {
  const duration = getClipDuration(clip);
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0 || elapsedSeconds > duration) return 0;

  const fadeIn = Math.min(duration, Math.max(0, clip.audioFadeInSeconds ?? 0));
  const fadeOut = Math.min(duration, Math.max(0, clip.audioFadeOutSeconds ?? 0));
  const fadeInGain = fadeIn > 0 ? Math.min(1, elapsedSeconds / fadeIn) : 1;
  const remainingSeconds = Math.max(0, duration - elapsedSeconds);
  const fadeOutGain = fadeOut > 0 ? Math.min(1, remainingSeconds / fadeOut) : 1;
  return Math.max(0, Math.min(1, fadeInGain * fadeOutGain));
}


/**
 * Keep one HTML video element alive when playback crosses a split that still
 * represents a continuous range of the same source on the same track.
 *
 * A transition deliberately gets a separate player for each side because both
 * frames must be available at the same time for compositing.
 */
export function getClipPreviewPlayerKey(
  clip: TimelineClip,
  clips: readonly TimelineClip[],
  transitions: readonly TimelineTransition[] = [],
): string {
  const continuityToleranceSeconds = 0.001;
  const transitioningClipIds = new Set<string>();

  for (const transition of transitions) {
    transitioningClipIds.add(transition.fromClipId);
    transitioningClipIds.add(transition.toClipId);
  }
  for (const candidate of clips) {
    if (!isClipTransition(candidate.transitionOut)) continue;
    transitioningClipIds.add(candidate.id);
    transitioningClipIds.add(candidate.transitionOut.toClipId);
  }

  if (transitioningClipIds.has(clip.id)) return `video-clip:${clip.id}`;

  const trackId = clip.trackId ?? DEFAULT_VIDEO_TRACK_ID;
  const isContinuousPredecessor = (earlier: TimelineClip, later: TimelineClip) =>
    earlier.id !== later.id &&
    earlier.mediaId === later.mediaId &&
    (earlier.trackId ?? DEFAULT_VIDEO_TRACK_ID) === (later.trackId ?? DEFAULT_VIDEO_TRACK_ID) &&
    !transitioningClipIds.has(earlier.id) &&
    !transitioningClipIds.has(later.id) &&
    Math.abs(getClipEnd(earlier) - later.timelineStart) <= continuityToleranceSeconds &&
    Math.abs(earlier.sourceEnd - later.sourceStart) <= continuityToleranceSeconds;

  let firstClip = clip;
  const visited = new Set<string>([clip.id]);
  while (true) {
    const predecessor = clips
      .filter((candidate) => !visited.has(candidate.id) && isContinuousPredecessor(candidate, firstClip))
      .sort((a, b) => b.timelineStart - a.timelineStart)[0];
    if (!predecessor) break;
    firstClip = predecessor;
    visited.add(predecessor.id);
  }

  // The start coordinates remain unchanged when splitClip divides a clip, so
  // this key is stable both before and after the edit (and across later splits).
  return `video-sequence:${trackId}:${clip.mediaId}:${firstClip.timelineStart}:${firstClip.sourceStart}`;
}

/** Snap threshold is supplied in seconds so the caller can adapt it to timeline zoom. */
export function snapTimeToPoints(
  time: number,
  snapPoints: readonly number[],
  thresholdSeconds: number,
): number {
  if (!Number.isFinite(time) || !Number.isFinite(thresholdSeconds) || thresholdSeconds < 0) return time;
  let closest = time;
  let closestDistance = thresholdSeconds + Number.EPSILON;
  for (const point of snapPoints) {
    if (!Number.isFinite(point)) continue;
    const distance = Math.abs(point - time);
    if (distance <= thresholdSeconds && distance < closestDistance) {
      closest = point;
      closestDistance = distance;
    }
  }
  return closest;
}

/**
 * Snap a moving clip by either its leading or trailing edge to any other
 * clip edge or playhead point, regardless of media/track type.
 */
export function snapClipStartTime(
  timelineStart: number,
  duration: number,
  clips: readonly TimelineClip[],
  excludeClipIds: string | readonly string[],
  additionalSnapPoints: readonly number[],
  thresholdSeconds: number,
): number {
  if (!Number.isFinite(timelineStart) || !Number.isFinite(duration) || duration <= 0 ||
      !Number.isFinite(thresholdSeconds) || thresholdSeconds < 0) return timelineStart;

  const excluded = new Set(typeof excludeClipIds === "string" ? [excludeClipIds] : excludeClipIds);
  const snapPoints = [
    ...additionalSnapPoints,
    ...clips
      .filter((clip) => !excluded.has(clip.id))
      .flatMap((clip) => [clip.timelineStart, getClipEnd(clip)]),
  ];

  let closestStart = timelineStart;
  let closestDistance = thresholdSeconds + Number.EPSILON;
  for (const point of snapPoints) {
    if (!Number.isFinite(point)) continue;
    // Align the moving clip's start OR end with the candidate point.
    for (const candidateStart of [point, point - duration]) {
      const distance = Math.abs(candidateStart - timelineStart);
      if (distance <= thresholdSeconds && distance < closestDistance) {
        closestStart = candidateStart;
        closestDistance = distance;
      }
    }
  }
  return closestStart;
}


export const TIMELINE_PIXELS_PER_SECOND = 5;
export const MIN_TIMELINE_PIXELS_PER_SECOND = 2;
export const MAX_TIMELINE_PIXELS_PER_SECOND = 32;
export const TIMELINE_TAIL_SECONDS = 30;

export function getTimelineDuration(clips: readonly TimelineClip[]): number {
  return clips.reduce((end, clip) => Math.max(end, getClipEnd(clip)), 0);
}

/** Keep timeline space available after the final clip for repositioning and new clips. */
export function getTimelineCanvasDuration(clips: readonly TimelineClip[]): number {
  return Math.max(TIMELINE_TAIL_SECONDS, getTimelineDuration(clips) + TIMELINE_TAIL_SECONDS);
}

export function timelinePixelsToTime(
  pixels: number,
  pixelsPerSecond = TIMELINE_PIXELS_PER_SECOND,
): number {
  if (!Number.isFinite(pixels) || !Number.isFinite(pixelsPerSecond) || pixelsPerSecond <= 0) return 0;
  return Math.max(0, pixels) / pixelsPerSecond;
}

/** Convert a signed horizontal drag distance without clamping leftward movement. */
export function timelineDeltaPixelsToTime(
  pixels: number,
  pixelsPerSecond = TIMELINE_PIXELS_PER_SECOND,
): number {
  if (!Number.isFinite(pixels) || !Number.isFinite(pixelsPerSecond) || pixelsPerSecond <= 0) return 0;
  return pixels / pixelsPerSecond;
}

export function timelineTimeToPixels(
  seconds: number,
  pixelsPerSecond = TIMELINE_PIXELS_PER_SECOND,
): number {
  if (!Number.isFinite(seconds) || !Number.isFinite(pixelsPerSecond) || pixelsPerSecond <= 0) return 0;
  return Math.max(0, seconds) * pixelsPerSecond;
}

export function getTrackDuration(clips: readonly TimelineClip[], trackId: string): number {
  return clips
    .filter((clip) => (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID) === trackId)
    .reduce((end, clip) => Math.max(end, getClipEnd(clip)), 0);
}

/** Reflow chronologically inside each track while keeping the array order stable. */
export function reflowClips(clips: readonly TimelineClip[]): TimelineClip[] {
  const normalized = clips.map((clip) => {
    assertValidClip(clip);
    return { ...clip, trackId: clip.trackId ?? DEFAULT_VIDEO_TRACK_ID };
  });
  const ordered = [...normalized].sort((a, b) =>
    (a.trackId ?? DEFAULT_VIDEO_TRACK_ID).localeCompare(b.trackId ?? DEFAULT_VIDEO_TRACK_ID) ||
    a.timelineStart - b.timelineStart,
  );
  const cursors = new Map<string, number>();
  const starts = new Map<string, number>();
  for (const clip of ordered) {
    const trackId = clip.trackId ?? DEFAULT_VIDEO_TRACK_ID;
    const cursor = cursors.get(trackId) ?? 0;
    starts.set(clip.id, cursor);
    cursors.set(trackId, cursor + getClipDuration(clip));
  }
  return normalized.map((clip) => ({ ...clip, timelineStart: starts.get(clip.id) ?? clip.timelineStart }));
}

export function findClipAtTimelineTime(
  clips: readonly TimelineClip[],
  time: number,
  trackId?: string,
): TimelineClip | null {
  if (!Number.isFinite(time) || time < 0) return null;
  const candidates = clips.filter((clip) => {
    if (trackId && (clip.trackId ?? DEFAULT_VIDEO_TRACK_ID) !== trackId) return false;
    const end = getClipEnd(clip);
    return time >= clip.timelineStart && time < end;
  });
  return candidates.sort((a, b) => b.timelineStart - a.timelineStart)[0] ?? null;
}

export function timelineTimeToSourceTime(
  clips: readonly TimelineClip[],
  timelineTime: number,
  trackId?: string,
): number | null {
  const clip = findClipAtTimelineTime(clips, timelineTime, trackId);
  if (!clip) return null;
  return clip.sourceStart + (timelineTime - clip.timelineStart);
}

export function sourceTimeToTimelineTime(
  clips: readonly TimelineClip[],
  sourceTime: number,
  mediaId?: string,
): number | null {
  if (!Number.isFinite(sourceTime) || sourceTime < 0) return null;
  const clip = clips.find((candidate) =>
    (!mediaId || candidate.mediaId === mediaId) &&
    sourceTime >= candidate.sourceStart &&
    sourceTime < candidate.sourceEnd,
  );
  return clip ? clip.timelineStart + (sourceTime - clip.sourceStart) : null;
}

export function splitClip(
  clip: TimelineClip,
  timelineTime: number,
): [TimelineClip, TimelineClip] | null {
  assertValidClip(clip);
  const offset = timelineTime - clip.timelineStart;
  const duration = getClipDuration(clip);
  if (
    !Number.isFinite(offset) ||
    offset < MIN_CLIP_DURATION_SECONDS ||
    duration - offset < MIN_CLIP_DURATION_SECONDS
  ) return null;

  const sourceSplit = clip.sourceStart + offset;
  const left: TimelineClip = { ...clip, id: `${clip.id}-left`, sourceEnd: sourceSplit };
  const right: TimelineClip = { ...clip, id: `${clip.id}-right`, sourceStart: sourceSplit, timelineStart: timelineTime };
  const leftKeyframes = getSplitKeyframes(clip, offset, "left");
  const rightKeyframes = getSplitKeyframes(clip, offset, "right");
  if (leftKeyframes) left.keyframes = leftKeyframes;
  else delete left.keyframes;
  if (rightKeyframes) right.keyframes = rightKeyframes;
  else delete right.keyframes;
  return [left, right];
}

export function trimClipStartAtTime(
  clip: TimelineClip,
  timelineTime: number,
): TimelineClip {
  assertValidClip(clip);
  const offset = Math.max(0, Math.min(timelineTime - clip.timelineStart, getClipDuration(clip)));
  const sourceStart = clip.sourceStart + offset;
  if (clip.sourceEnd - sourceStart < MIN_CLIP_DURATION_SECONDS) {
    throw new RangeError("A clip must retain at least 0.04 seconds.");
  }
  const next = { ...clip, sourceStart, timelineStart: clip.timelineStart + offset };
  const keyframes = trimClipKeyframesStart(clip, offset);
  if (keyframes) next.keyframes = keyframes;
  else delete next.keyframes;
  return next;
}

export function trimClipEndAtTime(
  clip: TimelineClip,
  timelineTime: number,
): TimelineClip {
  assertValidClip(clip);
  const offset = Math.max(0, Math.min(timelineTime - clip.timelineStart, getClipDuration(clip)));
  const sourceEnd = clip.sourceStart + offset;
  if (sourceEnd - clip.sourceStart < MIN_CLIP_DURATION_SECONDS) {
    throw new RangeError("A clip must retain at least 0.04 seconds.");
  }
  const next = { ...clip, sourceEnd };
  const keyframes = trimClipKeyframesEnd(clip, offset);
  if (keyframes) next.keyframes = keyframes;
  else delete next.keyframes;
  return next;
}

/** The edge of selected timeline items to trim at the playhead. */
export type TimelineTrimEdge = "start" | "end";

export interface TimelineTrimResult {
  clips: TimelineClip[];
  captions: CaptionCue[];
  trimmedClipIds: string[];
  trimmedCaptionIds: string[];
}

/**
 * Trim every selected clip and caption at one playhead position.
 * Items that do not contain the trim point, or would become too short,
 * are left unchanged. Caption snapping is provided by the UI so this
 * operation remains deterministic and easy to test.
 */
export function trimTimelineSelectionAtTime(
  clips: readonly TimelineClip[],
  captions: readonly CaptionCue[],
  clipIds: readonly string[],
  captionIds: readonly string[],
  timelineTime: number,
  edge: TimelineTrimEdge,
  snapCaptionTime: (time: number, captionId: string) => number = (time) => time,
): TimelineTrimResult {
  const selectedClipIds = new Set(clipIds);
  const selectedCaptionIds = new Set(captionIds);
  const trimmedClipIds: string[] = [];
  const trimmedCaptionIds: string[] = [];

  const nextClips = clips.map((clip) => {
    if (!selectedClipIds.has(clip.id)) return clip;

    const offset = timelineTime - clip.timelineStart;
    const duration = getClipDuration(clip);
    if (
      !Number.isFinite(offset) ||
      !Number.isFinite(duration) ||
      offset < MIN_CLIP_DURATION_SECONDS ||
      offset > duration - MIN_CLIP_DURATION_SECONDS
    ) return clip;

    const next = edge === "start"
      ? trimClipStartAtTime(clip, timelineTime)
      : trimClipEndAtTime(clip, timelineTime);
    if (
      next.sourceStart !== clip.sourceStart ||
      next.sourceEnd !== clip.sourceEnd ||
      next.timelineStart !== clip.timelineStart
    ) trimmedClipIds.push(clip.id);
    return next;
  });

  const nextCaptions = captions.map((caption) => {
    if (!selectedCaptionIds.has(caption.id)) return caption;

    const edgeTime = snapCaptionTime(timelineTime, caption.id);
    if (
      !Number.isFinite(edgeTime) ||
      edgeTime - caption.start < MIN_CAPTION_DURATION_SECONDS ||
      caption.end - edgeTime < MIN_CAPTION_DURATION_SECONDS
    ) return caption;

    const next = edge === "start"
      ? { ...caption, start: edgeTime }
      : { ...caption, end: edgeTime };
    if (next.start !== caption.start || next.end !== caption.end) {
      trimmedCaptionIds.push(caption.id);
    }
    return next;
  });

  return { clips: nextClips, captions: nextCaptions, trimmedClipIds, trimmedCaptionIds };
}

/** Change a still image's timeline duration without treating it as source footage. */
export function setImageClipDuration(clip: TimelineClip, duration: number): TimelineClip {
  assertValidClip(clip);
  if (!Number.isFinite(duration) || duration < MIN_CLIP_DURATION_SECONDS) {
    throw new RangeError("An image must remain at least 0.04 seconds long.");
  }
  return { ...clip, sourceEnd: clip.sourceStart + duration };
}

/**
 * Resize a clip's left edge while keeping its right edge fixed.
 * Still images have no finite source range, so their sourceStart remains fixed
 * and their synthetic duration is adjusted instead.
 */
export function resizeClipStartAtTime(
  clip: TimelineClip,
  timelineStart: number,
  isStillImage = false,
): TimelineClip {
  assertValidClip(clip);
  if (!Number.isFinite(timelineStart) || timelineStart < 0) {
    throw new RangeError("A clip must start at or after 00:00.");
  }
  const duration = getClipEnd(clip) - timelineStart;
  if (duration < MIN_CLIP_DURATION_SECONDS) {
    throw new RangeError("A clip must retain at least 0.04 seconds.");
  }
  if (isStillImage) {
    return { ...clip, timelineStart, sourceEnd: clip.sourceStart + duration };
  }
  const sourceStart = clip.sourceStart + (timelineStart - clip.timelineStart);
  if (sourceStart < 0 || clip.sourceEnd - sourceStart < MIN_CLIP_DURATION_SECONDS) {
    throw new RangeError("The clip cannot extend beyond its source media.");
  }
  return { ...clip, sourceStart, timelineStart };
}

/** Resize a clip's right edge, optionally limiting it to the source media duration. */
export function resizeClipEndAtTime(
  clip: TimelineClip,
  timelineEnd: number,
  maxSourceEnd?: number,
): TimelineClip {
  assertValidClip(clip);
  if (!Number.isFinite(timelineEnd)) {
    throw new RangeError("A clip must have a valid end time.");
  }
  const duration = timelineEnd - clip.timelineStart;
  if (duration < MIN_CLIP_DURATION_SECONDS) {
    throw new RangeError("A clip must retain at least 0.04 seconds.");
  }
  const sourceEnd = clip.sourceStart + duration;
  if (maxSourceEnd !== undefined && sourceEnd > maxSourceEnd + 0.000001) {
    throw new RangeError("The clip cannot extend beyond its source media.");
  }
  return { ...clip, sourceEnd };
}

/**
 * Resize a multi-selection from the same edge by one shared timeline delta.
 * The shared delta is clamped to the intersection of every selected clip's
 * valid range, so clips keep their relative offsets and none exceed its source.
 */
export interface TimelineClipResizeConstraints {
  isStillImage?: boolean;
  maxSourceEnd?: number;
}

export function resizeSelectedClipsByDelta(
  clips: readonly TimelineClip[],
  clipIds: readonly string[],
  timelineDelta: number,
  edge: TimelineTrimEdge,
  constraints: Readonly<Record<string, TimelineClipResizeConstraints>> = {},
): TimelineClip[] {
  if (!Number.isFinite(timelineDelta)) {
    throw new RangeError("A clip group must resize by a finite timeline offset.");
  }

  const selectedIds = new Set(clipIds);
  const selectedClips = clips.filter((clip) => selectedIds.has(clip.id));
  if (!selectedClips.length) return clips.map((clip) => ({ ...clip }));

  let minimumDelta = Number.NEGATIVE_INFINITY;
  let maximumDelta = Number.POSITIVE_INFINITY;

  for (const clip of selectedClips) {
    const constraint = constraints[clip.id] ?? {};
    const duration = getClipDuration(clip);

    if (edge === "start") {
      const minimumStart = constraint.isStillImage
        ? 0
        : Math.max(0, clip.timelineStart - clip.sourceStart);
      const maximumStart = getClipEnd(clip) - MIN_CLIP_DURATION_SECONDS;
      minimumDelta = Math.max(minimumDelta, minimumStart - clip.timelineStart);
      maximumDelta = Math.min(maximumDelta, maximumStart - clip.timelineStart);
    } else {
      minimumDelta = Math.max(minimumDelta, MIN_CLIP_DURATION_SECONDS - duration);
      if (!constraint.isStillImage && constraint.maxSourceEnd !== undefined) {
        const maximumEnd = clip.timelineStart + Math.max(0, constraint.maxSourceEnd - clip.sourceStart);
        maximumDelta = Math.min(maximumDelta, maximumEnd - getClipEnd(clip));
      }
    }
  }

  const boundedDelta = Math.min(maximumDelta, Math.max(minimumDelta, timelineDelta));
  return clips.map((clip) => {
    if (!selectedIds.has(clip.id)) return clip;
    const constraint = constraints[clip.id] ?? {};
    if (edge === "start") {
      return resizeClipStartAtTime(
        clip,
        clip.timelineStart + boundedDelta,
        constraint.isStillImage === true,
      );
    }
    return resizeClipEndAtTime(
      clip,
      getClipEnd(clip) + boundedDelta,
      constraint.isStillImage ? undefined : constraint.maxSourceEnd,
    );
  });
}

/**
 * Clamp a shared move delta so selected clips never overlap other clips in
 * their destination tracks. Clips on separate tracks remain independent.
 *
 * When a destination position would overlap an obstacle, the clip stops at
 * the nearest edge in the direction of travel. Moving groups keep their exact
 * relative spacing because every selected clip receives the same delta.
 */
export function constrainTimelineMoveDelta(
  clips: readonly TimelineClip[],
  clipIds: readonly string[],
  timelineDelta: number,
  targetTrackIds: Readonly<Record<string, string>> = {},
): number {
  if (!Number.isFinite(timelineDelta)) {
    throw new RangeError("A clip group must move by a finite timeline offset.");
  }

  const movingIds = new Set(clipIds);
  const moving = clips.filter((clip) => movingIds.has(clip.id));
  if (!moving.length) return timelineDelta;

  const targetTrack = (clip: TimelineClip) =>
    targetTrackIds[clip.id] ?? clip.trackId ?? DEFAULT_VIDEO_TRACK_ID;

  // Selected clips that would be placed on the same lane must already have
  // non-overlapping relative ranges; a shared offset cannot separate them.
  const selectedByTrack = new Map<string, TimelineClip[]>();
  for (const clip of moving) {
    const trackId = targetTrack(clip);
    const group = selectedByTrack.get(trackId) ?? [];
    group.push(clip);
    selectedByTrack.set(trackId, group);
  }
  for (const group of selectedByTrack.values()) {
    const ordered = [...group].sort((a, b) => a.timelineStart - b.timelineStart);
    for (let index = 1; index < ordered.length; index += 1) {
      if (ordered[index].timelineStart < getClipEnd(ordered[index - 1]) - 0.000001) {
        return 0;
      }
    }
  }

  // Convert every potential collision into a forbidden range for the shared
  // delta. The range is open: touching clip edges is allowed, overlap is not.
  const forbidden: Array<{ start: number; end: number }> = [];
  for (const clip of moving) {
    const trackId = targetTrack(clip);
    for (const obstacle of clips) {
      if (movingIds.has(obstacle.id) || targetTrack(obstacle) !== trackId) continue;
      const start = obstacle.timelineStart - getClipEnd(clip);
      const end = getClipEnd(obstacle) - clip.timelineStart;
      if (start < end) forbidden.push({ start, end });
    }
  }
  if (!forbidden.length) return Math.max(
    -Math.min(...moving.map((clip) => clip.timelineStart)),
    timelineDelta,
  );

  forbidden.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: Array<{ start: number; end: number }> = [];
  for (const range of forbidden) {
    const previous = merged.at(-1);
    if (previous && range.start <= previous.end) {
      previous.end = Math.max(previous.end, range.end);
    } else {
      merged.push({ ...range });
    }
  }

  const collision = merged.find((range) =>
    timelineDelta > range.start + 0.000001 &&
    timelineDelta < range.end - 0.000001,
  );
  const safeDelta = !collision
    ? timelineDelta
    : timelineDelta > 0
      ? (collision.start >= 0 ? collision.start : collision.end)
      : timelineDelta < 0
        ? (collision.end <= 0 ? collision.end : collision.start)
        : Math.abs(collision.start) <= Math.abs(collision.end)
          ? collision.start
          : collision.end;

  return Math.max(
    -Math.min(...moving.map((clip) => clip.timelineStart)),
    safeDelta,
  );
}

/**
 * Move one clip to the requested time and lane without allowing it to overlap
 * another clip already on that destination lane.
 */
export function moveClip(
  clips: readonly TimelineClip[],
  clipId: string,
  trackId: string,
  timelineStart: number,
): TimelineClip[] {
  if (!Number.isFinite(timelineStart) || timelineStart < 0) {
    throw new RangeError("A clip must start at or after 00:00.");
  }
  const moving = clips.find((clip) => clip.id === clipId);
  if (!moving) return [...clips];
  const delta = constrainTimelineMoveDelta(
    clips,
    [clipId],
    timelineStart - moving.timelineStart,
    { [clipId]: trackId },
  );
  return clips.map((clip) =>
    clip.id === clipId
      ? { ...clip, trackId, timelineStart: moving.timelineStart + delta }
      : clip,
  );
}

/** Move a selected group by one shared delta onto the requested lane. */
export function moveClipsTogether(
  clips: readonly TimelineClip[],
  clipIds: readonly string[],
  trackId: string,
  timelineDelta: number,
): TimelineClip[] {
  const movingIds = new Set(clipIds);
  const moving = clips.filter((clip) => movingIds.has(clip.id));
  if (!moving.length) return clips.map((clip) => ({ ...clip }));
  const targetTrackIds = Object.fromEntries(moving.map((clip) => [clip.id, trackId]));
  const delta = constrainTimelineMoveDelta(clips, clipIds, timelineDelta, targetTrackIds);
  return clips.map((clip) => movingIds.has(clip.id)
    ? { ...clip, trackId, timelineStart: clip.timelineStart + delta }
    : clip);
}

/**
 * Move a selection across several lanes without flattening its track layout.
 * All selected clips keep their original lanes and exact relative spacing,
 * while the shared move is clamped to avoid overlaps on every affected lane.
 */
export function moveClipsTogetherPreservingTracks(
  clips: readonly TimelineClip[],
  clipIds: readonly string[],
  timelineDelta: number,
): TimelineClip[] {
  const movingIds = new Set(clipIds);
  const moving = clips.filter((clip) => movingIds.has(clip.id));
  if (!moving.length) return clips.map((clip) => ({ ...clip }));
  const delta = constrainTimelineMoveDelta(clips, clipIds, timelineDelta);
  return clips.map((clip) => movingIds.has(clip.id)
    ? { ...clip, timelineStart: clip.timelineStart + delta }
    : clip);
}

/** Remove a clip's outgoing transition while keeping its timeline position unchanged. */
export function removeClipTransition(
  clips: readonly TimelineClip[],
  fromClipId: string,
): TimelineClip[] {
  return clips.map((clip) => {
    if (clip.id !== fromClipId || !clip.transitionOut) return { ...clip };
    const copy = { ...clip };
    delete copy.transitionOut;
    return copy;
  });
}

/**
 * Creates an aligned audio clip from a video segment and disables the embedded
 * audio on the original video segment to prevent duplicate playback/export.
 */
export function extractAudioFromClip(
  clips: readonly TimelineClip[],
  clipId: string,
  audioTrackId: string,
  audioClipId: string,
): TimelineClip[] {
  const source = clips.find((clip) => clip.id === clipId);
  if (!source) throw new Error("The selected clip was not found.");
  if (source.audioEnabled === false) throw new Error("Audio has already been separated from this clip.");
  if (!audioTrackId.trim() || !audioClipId.trim()) throw new Error("A valid audio track and clip ID are required.");
  if (clips.some((clip) => clip.id === audioClipId)) throw new Error("The extracted audio clip ID already exists.");

  const audioClip: TimelineClip = {
    id: audioClipId,
    mediaId: source.mediaId,
    sourceStart: source.sourceStart,
    sourceEnd: source.sourceEnd,
    timelineStart: source.timelineStart,
    trackId: audioTrackId,
    audioEnabled: true,
    audioVolume: source.audioVolume ?? 100,
    audioFadeInSeconds: source.audioFadeInSeconds ?? 0,
    audioFadeOutSeconds: source.audioFadeOutSeconds ?? 0,
    audioMuted: source.audioMuted ?? false,
  };

  return [
    ...clips.map((clip) => clip.id === clipId ? { ...clip, audioEnabled: false } : clip),
    audioClip,
  ];
}

export function removeClip(
  clips: readonly TimelineClip[],
  clipId: string,
): TimelineClip[] {
  // Deletion must preserve the absolute timeline positions of every remaining
  // clip. Reflowing here would silently close intentional gaps after a cut.
  return clips.filter((clip) => clip.id !== clipId).map((clip) => ({ ...clip }));
}

function assertValidClip(clip: TimelineClip): void {
  const values = [clip.sourceStart, clip.sourceEnd, clip.timelineStart];
  if (
    values.some((value) => !Number.isFinite(value)) ||
    clip.sourceStart < 0 ||
    clip.sourceEnd - clip.sourceStart < MIN_CLIP_DURATION_SECONDS ||
    clip.timelineStart < 0
  ) throw new RangeError("Invalid timeline clip.");
}
