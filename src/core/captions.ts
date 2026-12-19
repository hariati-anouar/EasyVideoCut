export type CaptionAlignment = "left" | "center" | "right";

export interface CaptionCue {
  id: string;
  trackId: string;
  start: number;
  end: number;
  text: string;
  styleId: string;
}

export interface CaptionStyle {
  id: string;
  name: string;
  fontFamily: string;
  fontSize: number;
  color: string;
  backgroundColor: string;
  backgroundOpacity: number;
  outlineColor: string;
  outlineWidth: number;
  bold: boolean;
  italic: boolean;
  alignment: CaptionAlignment;
  positionY: number;
}

export const MIN_CAPTION_DURATION_SECONDS = 0.05;
export const DEFAULT_CAPTION_STYLE_ID = "classic";

export const CAPTION_STYLE_PRESETS: CaptionStyle[] = [
  {
    id: "classic",
    name: "Classic",
    fontFamily: "Arial",
    fontSize: 36,
    color: "#ffffff",
    backgroundColor: "#000000",
    backgroundOpacity: 0.42,
    outlineColor: "#000000",
    outlineWidth: 2,
    bold: true,
    italic: false,
    alignment: "center",
    positionY: 88,
  },
  {
    id: "bold",
    name: "Bold",
    fontFamily: "Arial",
    fontSize: 42,
    color: "#ffffff",
    backgroundColor: "#111111",
    backgroundOpacity: 0.82,
    outlineColor: "#111111",
    outlineWidth: 1,
    bold: true,
    italic: false,
    alignment: "center",
    positionY: 86,
  },
  {
    id: "minimal",
    name: "Minimal",
    fontFamily: "Arial",
    fontSize: 34,
    color: "#ffffff",
    backgroundColor: "#000000",
    backgroundOpacity: 0,
    outlineColor: "#000000",
    outlineWidth: 2,
    bold: false,
    italic: false,
    alignment: "center",
    positionY: 90,
  },
  {
    id: "highlight",
    name: "Highlight",
    fontFamily: "Arial",
    fontSize: 40,
    color: "#fff36b",
    backgroundColor: "#000000",
    backgroundOpacity: 0.28,
    outlineColor: "#171717",
    outlineWidth: 2,
    bold: true,
    italic: false,
    alignment: "center",
    positionY: 87,
  },
  {
    id: "creator-pop",
    name: "Creator Pop",
    fontFamily: "Arial Black",
    fontSize: 46,
    color: "#ffffff",
    backgroundColor: "#171717",
    backgroundOpacity: 0.36,
    outlineColor: "#090909",
    outlineWidth: 3,
    bold: true,
    italic: false,
    alignment: "center",
    positionY: 87,
  },
  {
    id: "neon-cyan",
    name: "Neon Cyan",
    fontFamily: "Arial",
    fontSize: 42,
    color: "#8cf5ff",
    backgroundColor: "#071b28",
    backgroundOpacity: 0.66,
    outlineColor: "#031018",
    outlineWidth: 2,
    bold: true,
    italic: false,
    alignment: "center",
    positionY: 87,
  },
  {
    id: "yellow-punch",
    name: "Yellow Punch",
    fontFamily: "Impact",
    fontSize: 48,
    color: "#ffe65b",
    backgroundColor: "#151515",
    backgroundOpacity: 0.22,
    outlineColor: "#080808",
    outlineWidth: 3,
    bold: false,
    italic: false,
    alignment: "center",
    positionY: 86,
  },
  {
    id: "streamer-purple",
    name: "Streamer Purple",
    fontFamily: "Arial",
    fontSize: 42,
    color: "#ffffff",
    backgroundColor: "#482b78",
    backgroundOpacity: 0.9,
    outlineColor: "#24133e",
    outlineWidth: 1,
    bold: true,
    italic: false,
    alignment: "center",
    positionY: 86,
  },
  {
    id: "clean-white",
    name: "Clean White",
    fontFamily: "Arial",
    fontSize: 36,
    color: "#ffffff",
    backgroundColor: "#000000",
    backgroundOpacity: 0.18,
    outlineColor: "#101010",
    outlineWidth: 2,
    bold: true,
    italic: false,
    alignment: "center",
    positionY: 90,
  },
  {
    id: "cinema-gold",
    name: "Cinema Gold",
    fontFamily: "Georgia",
    fontSize: 38,
    color: "#ffe7ad",
    backgroundColor: "#100b06",
    backgroundOpacity: 0.68,
    outlineColor: "#000000",
    outlineWidth: 1,
    bold: false,
    italic: true,
    alignment: "center",
    positionY: 88,
  },
  {
    id: "retro-terminal",
    name: "Retro Terminal",
    fontFamily: "Courier New",
    fontSize: 34,
    color: "#b8ffc4",
    backgroundColor: "#06140b",
    backgroundOpacity: 0.86,
    outlineColor: "#000000",
    outlineWidth: 0,
    bold: false,
    italic: false,
    alignment: "left",
    positionY: 86,
  },
  {
    id: "rose-pink",
    name: "Rose Pink",
    fontFamily: "Arial",
    fontSize: 39,
    color: "#ffe1f0",
    backgroundColor: "#491e37",
    backgroundOpacity: 0.86,
    outlineColor: "#1c0d17",
    outlineWidth: 1,
    bold: true,
    italic: false,
    alignment: "center",
    positionY: 87,
  },
  {
    id: "sky-blue",
    name: "Sky Blue",
    fontFamily: "Arial",
    fontSize: 40,
    color: "#eaf7ff",
    backgroundColor: "#143d5e",
    backgroundOpacity: 0.86,
    outlineColor: "#071b2a",
    outlineWidth: 1,
    bold: true,
    italic: false,
    alignment: "center",
    positionY: 87,
  },
  {
    id: "mint-card",
    name: "Mint Card",
    fontFamily: "Verdana",
    fontSize: 36,
    color: "#e5fff3",
    backgroundColor: "#164a3c",
    backgroundOpacity: 0.88,
    outlineColor: "#06291f",
    outlineWidth: 1,
    bold: true,
    italic: false,
    alignment: "center",
    positionY: 87,
  },
  {
    id: "orange-impact",
    name: "Orange Impact",
    fontFamily: "Impact",
    fontSize: 46,
    color: "#ffe4c5",
    backgroundColor: "#672709",
    backgroundOpacity: 0.84,
    outlineColor: "#2b1004",
    outlineWidth: 1,
    bold: false,
    italic: false,
    alignment: "center",
    positionY: 86,
  },
  {
    id: "lavender-glow",
    name: "Lavender Glow",
    fontFamily: "Arial",
    fontSize: 40,
    color: "#f1e9ff",
    backgroundColor: "#34275e",
    backgroundOpacity: 0.76,
    outlineColor: "#130b27",
    outlineWidth: 2,
    bold: true,
    italic: false,
    alignment: "center",
    positionY: 86,
  },
];

export function createCaptionCue(
  trackId: string,
  start: number,
  text = "Type your caption…",
  id = createId(),
): CaptionCue {
  const safeStart = Number.isFinite(start) ? Math.max(0, start) : 0;
  return {
    id,
    trackId,
    start: safeStart,
    end: safeStart + 3,
    text,
    styleId: DEFAULT_CAPTION_STYLE_ID,
  };
}

export function getCaptionStyle(
  styles: readonly CaptionStyle[],
  styleId: string,
): CaptionStyle {
  return styles.find((style) => style.id === styleId) ??
    styles.find((style) => style.id === DEFAULT_CAPTION_STYLE_ID) ??
    CAPTION_STYLE_PRESETS[0];
}

export function collectCaptionSnapPoints(
  captions: readonly CaptionCue[],
  timelineSnapPoints: readonly number[],
  playhead: number,
  excludedCaptionId: string,
): number[] {
  // Keep the playhead as a snap target even when it is already aligned with the selected cue.
  return [
    playhead,
    ...timelineSnapPoints,
    ...captions
      .filter((caption) => caption.id !== excludedCaptionId)
      .flatMap((caption) => [caption.start, caption.end]),
  ].filter((point) => Number.isFinite(point));
}


/**
 * Clamp a subtitle move so selected cues cannot overlap other cues on their
 * destination tracks. The selection moves as one group, preserving its
 * internal timing and spacing.
 */
export function constrainCaptionMoveDelta(
  captions: readonly CaptionCue[],
  captionIds: readonly string[],
  timelineDelta: number,
  targetTrackIds: Readonly<Record<string, string>> = {},
): number {
  if (!Number.isFinite(timelineDelta)) {
    throw new RangeError("A caption group must move by a finite timeline offset.");
  }

  const movingIds = new Set(captionIds);
  const moving = captions.filter((caption) => movingIds.has(caption.id));
  if (!moving.length) return timelineDelta;

  const targetTrack = (caption: CaptionCue) =>
    targetTrackIds[caption.id] ?? caption.trackId;

  const forbidden: Array<{ start: number; end: number }> = [];
  for (const caption of moving) {
    const trackId = targetTrack(caption);
    for (const obstacle of captions) {
      if (movingIds.has(obstacle.id) || targetTrack(obstacle) !== trackId) continue;
      const start = obstacle.start - caption.end;
      const end = obstacle.end - caption.start;
      if (start < end) forbidden.push({ start, end });
    }
  }

  if (!forbidden.length) {
    return Math.max(-Math.min(...moving.map((caption) => caption.start)), timelineDelta);
  }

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
    -Math.min(...moving.map((caption) => caption.start)),
    safeDelta,
  );
}

export function getActiveCaptionCues(
  captions: readonly CaptionCue[],
  time: number,
  visibleTrackIds?: ReadonlySet<string>,
): CaptionCue[] {
  if (!Number.isFinite(time) || time < 0) return [];
  return captions.filter((caption) =>
    caption.start <= time &&
    time < caption.end &&
    (!visibleTrackIds || visibleTrackIds.has(caption.trackId)),
  );
}

export function serializeSrt(captions: readonly CaptionCue[]): string {
  return [...captions]
    .filter((caption) => caption.text.trim() && caption.end > caption.start)
    .sort((a, b) => a.start - b.start)
    .map((caption, index) =>
      `${index + 1}\n${toSrtTimestamp(caption.start)} --> ${toSrtTimestamp(caption.end)}\n${caption.text.trim().replace(/\r?\n/g, "\n")}\n`,
    )
    .join("\n");
}

export function parseSrt(input: string, trackId: string, idFactory = createId): CaptionCue[] {
  const normalized = input.replace(/^\uFEFF/, "").replace(/\r/g, "").trim();
  if (!normalized) return [];
  const blocks = normalized.split(/\n\s*\n/);
  const parsed: Omit<CaptionCue, "id">[] = [];

  for (const block of blocks) {
    const lines = block.split("\n");
    const timingIndex = lines.findIndex((line) =>
      /^\s*(?:\d{1,2}:)?\d{2}:\d{2}[,.]\d{1,3}\s*-->\s*(?:\d{1,2}:)?\d{2}:\d{2}[,.]\d{1,3}/.test(line),
    );
    if (timingIndex < 0) continue;
    const timing = lines[timingIndex].match(
      /^\s*((?:\d{1,2}:)?\d{2}:\d{2}[,.]\d{1,3})\s*-->\s*((?:\d{1,2}:)?\d{2}:\d{2}[,.]\d{1,3})/,
    );
    if (!timing) continue;
    const start = fromSrtTimestamp(timing[1]);
    const end = fromSrtTimestamp(timing[2]);
    const text = lines.slice(timingIndex + 1).join("\n").trim();
    if (!text || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    parsed.push({
      trackId,
      start,
      end,
      text,
      styleId: DEFAULT_CAPTION_STYLE_ID,
    });
  }

  // Assign IDs after sorting so imported IDs follow the same chronological order as the timeline.
  return parsed
    .sort((a, b) => a.start - b.start)
    .map((cue) => ({ ...cue, id: idFactory() }));
}

export function toSrtTimestamp(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const milliseconds = Math.round(safe * 1000);
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor((milliseconds % 3_600_000) / 60_000);
  const wholeSeconds = Math.floor((milliseconds % 60_000) / 1000);
  const remainder = milliseconds % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(wholeSeconds).padStart(2, "0")},${String(remainder).padStart(3, "0")}`;
}

export function fromSrtTimestamp(value: string): number {
  const match = value.trim().match(/^(?:(\d{1,2}):)?(\d{2}):(\d{2})[,.](\d{1,3})$/);
  if (!match) return Number.NaN;
  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const fraction = Number(match[4].padEnd(3, "0"));
  if (minutes > 59 || seconds > 59) return Number.NaN;
  return hours * 3600 + minutes * 60 + seconds + fraction / 1000;
}

function createId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `caption-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
