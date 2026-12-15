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
export const GENERATED_CAPTION_GAP_SECONDS = 0.12;

/** Add a small visible pause between generated cues without changing their starts. */
export function addCaptionGaps(
  captions: readonly CaptionCue[],
  gapSeconds = GENERATED_CAPTION_GAP_SECONDS,
): CaptionCue[] {
  const gap = Number.isFinite(gapSeconds) ? Math.max(0, gapSeconds) : GENERATED_CAPTION_GAP_SECONDS;
  const sorted = [...captions].sort((a, b) => a.trackId.localeCompare(b.trackId) || a.start - b.start);
  const nextById = new Map<string, number>();
  for (let index = 0; index < sorted.length; index += 1) {
    const current = sorted[index];
    const next = sorted.slice(index + 1).find((candidate) => candidate.trackId === current.trackId);
    if (next && current.end > next.start - gap) {
      nextById.set(current.id, Math.max(current.start + MIN_CAPTION_DURATION_SECONDS, next.start - gap));
    }
  }
  return captions.map((caption) => {
    const end = nextById.get(caption.id);
    return end === undefined ? { ...caption } : { ...caption, end: Math.min(caption.end, end) };
  });
}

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
