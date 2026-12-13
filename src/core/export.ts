export type ExportResolution = "1080p" | "720p";
export type ExportAspectRatio = "16:9" | "9:16" | "1:1" | "4:5";

export interface ExportDimensions {
  width: number;
  height: number;
}

const DIMENSIONS: Record<ExportAspectRatio, Record<ExportResolution, ExportDimensions>> = {
  "16:9": {
    "1080p": { width: 1920, height: 1080 },
    "720p": { width: 1280, height: 720 },
  },
  "9:16": {
    "1080p": { width: 1080, height: 1920 },
    "720p": { width: 720, height: 1280 },
  },
  "1:1": {
    "1080p": { width: 1080, height: 1080 },
    "720p": { width: 720, height: 720 },
  },
  "4:5": {
    "1080p": { width: 1080, height: 1350 },
    "720p": { width: 720, height: 900 },
  },
};

export function getExportDimensions(
  aspectRatio: ExportAspectRatio,
  resolution: ExportResolution,
): ExportDimensions {
  return { ...DIMENSIONS[aspectRatio][resolution] };
}
