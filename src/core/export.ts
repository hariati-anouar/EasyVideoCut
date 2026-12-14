export type ExportResolution = "original" | "480p" | "720p" | "1080p" | "1440p" | "2160p" | "4320p";
export type ExportAspectRatio = "16:9" | "9:16" | "1:1" | "4:5";
export type ExportFps = "original" | "24" | "30" | "50" | "60" | "custom";
export type ExportFormat = "mp4" | "webm" | "mkv" | "mov";
export type ExportMode = "video" | "audio";
export type AudioFormat = "mp3" | "wav" | "aac";

export interface ExportDimensions {
  width: number;
  height: number;
}

const SHORT_SIDE: Record<Exclude<ExportResolution, "original">, number> = {
  "480p": 480,
  "720p": 720,
  "1080p": 1080,
  "1440p": 1440,
  "2160p": 2160,
  "4320p": 4320,
};

function even(value: number): number {
  return Math.max(2, Math.floor(value / 2) * 2);
}

export function getExportDimensions(
  aspectRatio: ExportAspectRatio,
  resolution: ExportResolution,
  original?: ExportDimensions,
): ExportDimensions {
  if (
    resolution === "original" &&
    original &&
    Number.isFinite(original.width) &&
    Number.isFinite(original.height) &&
    original.width >= 2 &&
    original.height >= 2
  ) {
    return { width: even(original.width), height: even(original.height) };
  }

  const shortSide = SHORT_SIDE[resolution === "original" ? "1080p" : resolution];
  let width: number;
  let height: number;
  switch (aspectRatio) {
    case "9:16":
      width = shortSide;
      height = shortSide * 16 / 9;
      break;
    case "1:1":
      width = shortSide;
      height = shortSide;
      break;
    case "4:5":
      width = shortSide;
      height = shortSide * 5 / 4;
      break;
    default:
      width = shortSide * 16 / 9;
      height = shortSide;
  }
  return { width: even(width), height: even(height) };
}

export function isSupportedOriginalResolution(width: number, height: number): boolean {
  return Math.min(width, height) >= 360 && Math.max(width, height) <= 7680;
}
