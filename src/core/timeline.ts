import type { CropTransform } from "./crop.ts";

export interface TimelineClip {
  id: string;
  mediaId: string;
  sourceStart: number;
  sourceEnd: number;
  timelineStart: number;
  crop?: CropTransform;
}

export const MIN_CLIP_DURATION_SECONDS = 0.04;

export function getClipDuration(clip: TimelineClip): number {
  return Math.max(0, clip.sourceEnd - clip.sourceStart);
}

export function getTimelineDuration(clips: readonly TimelineClip[]): number {
  return clips.reduce(
    (end, clip) => Math.max(end, clip.timelineStart + getClipDuration(clip)),
    0,
  );
}

export function reflowClips(clips: readonly TimelineClip[]): TimelineClip[] {
  let cursor = 0;

  return clips.map((clip) => {
    assertValidClip(clip);
    const next = { ...clip, timelineStart: cursor };
    cursor += getClipDuration(next);
    return next;
  });
}

export function findClipAtTimelineTime(
  clips: readonly TimelineClip[],
  time: number,
): TimelineClip | null {
  if (!Number.isFinite(time) || time < 0) return null;

  return (
    clips.find((clip) => {
      const end = clip.timelineStart + getClipDuration(clip);
      return time >= clip.timelineStart && time < end;
    }) ?? null
  );
}

export function timelineTimeToSourceTime(
  clips: readonly TimelineClip[],
  timelineTime: number,
): number | null {
  const clip = findClipAtTimelineTime(clips, timelineTime);
  if (!clip) return null;
  return clip.sourceStart + (timelineTime - clip.timelineStart);
}

export function sourceTimeToTimelineTime(
  clips: readonly TimelineClip[],
  sourceTime: number,
): number | null {
  if (!Number.isFinite(sourceTime) || sourceTime < 0) return null;

  const clip = clips.find(
    (candidate) =>
      sourceTime >= candidate.sourceStart && sourceTime < candidate.sourceEnd,
  );

  return clip
    ? clip.timelineStart + (sourceTime - clip.sourceStart)
    : null;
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
  ) {
    return null;
  }

  const sourceSplit = clip.sourceStart + offset;

  return [
    { ...clip, id: `${clip.id}-left`, sourceEnd: sourceSplit },
    {
      ...clip,
      id: `${clip.id}-right`,
      sourceStart: sourceSplit,
      timelineStart: timelineTime,
    },
  ];
}

export function trimClipStartAtTime(
  clip: TimelineClip,
  timelineTime: number,
): TimelineClip {
  assertValidClip(clip);

  const offset = Math.max(
    0,
    Math.min(timelineTime - clip.timelineStart, getClipDuration(clip)),
  );
  const sourceStart = clip.sourceStart + offset;

  if (clip.sourceEnd - sourceStart < MIN_CLIP_DURATION_SECONDS) {
    throw new RangeError("A clip must retain at least 0.04 seconds.");
  }

  return { ...clip, sourceStart };
}

export function trimClipEndAtTime(
  clip: TimelineClip,
  timelineTime: number,
): TimelineClip {
  assertValidClip(clip);

  const offset = Math.max(
    0,
    Math.min(timelineTime - clip.timelineStart, getClipDuration(clip)),
  );
  const sourceEnd = clip.sourceStart + offset;

  if (sourceEnd - clip.sourceStart < MIN_CLIP_DURATION_SECONDS) {
    throw new RangeError("A clip must retain at least 0.04 seconds.");
  }

  return { ...clip, sourceEnd };
}

export function removeClip(
  clips: readonly TimelineClip[],
  clipId: string,
): TimelineClip[] {
  return reflowClips(clips.filter((clip) => clip.id !== clipId));
}

function assertValidClip(clip: TimelineClip): void {
  const values = [
    clip.sourceStart,
    clip.sourceEnd,
    clip.timelineStart,
  ];

  if (
    values.some((value) => !Number.isFinite(value)) ||
    clip.sourceStart < 0 ||
    clip.sourceEnd - clip.sourceStart < MIN_CLIP_DURATION_SECONDS ||
    clip.timelineStart < 0
  ) {
    throw new RangeError("Invalid timeline clip.");
  }
}
