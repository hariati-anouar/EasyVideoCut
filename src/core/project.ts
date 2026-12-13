import type { TimelineClip } from "./timeline.ts";
import type { CropTransform } from "./crop.ts";
import type { ExportResolution } from "./export.ts";

export const PROJECT_FORMAT = "easyvideocut-project";
export const PROJECT_VERSION = 1 as const;

export type AspectRatio = "16:9" | "9:16" | "1:1" | "4:5";

export interface ProjectMedia {
  id: string;
  fileName: string;
  durationSeconds: number;
  relativePath?: string;
  sourcePath?: string;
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
  };
  media: ProjectMedia[];
  clips: TimelineClip[];
}

export function createEmptyProject(
  name = "Untitled project",
  id = createId(),
  now = new Date().toISOString(),
): ProjectDocument {
  return {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    id,
    name,
    createdAt: now,
    updatedAt: now,
    settings: { aspectRatio: "16:9", exportResolution: "1080p" },
    media: [],
    clips: [],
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

  if (!isRecord(value)) {
    throw new Error("The project file must contain a JSON object.");
  }

  if (value.format !== PROJECT_FORMAT) {
    throw new Error("This file is not an EasyVideoCut project.");
  }

  if (value.version !== PROJECT_VERSION) {
    throw new Error(
      `Unsupported project version: ${String(value.version)}.`,
    );
  }

  if (isRecord(value.settings) && value.settings.exportResolution === undefined) {
    value.settings.exportResolution = "1080p";
  }

  if (
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    typeof value.createdAt !== "string" ||
    typeof value.updatedAt !== "string" ||
    !isRecord(value.settings) ||
    !isAspectRatio(value.settings.aspectRatio) ||
    !isExportResolution(value.settings.exportResolution) ||
    !Array.isArray(value.media) ||
    !Array.isArray(value.clips) ||
    !value.media.every(isProjectMedia) ||
    !value.clips.every(isTimelineClip)
  ) {
    throw new Error("The project file is missing required or valid fields.");
  }

  const media = value.media as ProjectMedia[];
  const mediaIds = new Set(media.map((item) => item.id));
  if (mediaIds.size !== media.length || !(value.clips as TimelineClip[]).every((clip) => mediaIds.has(clip.mediaId))) {
    throw new Error("The project timeline references missing or duplicate media items.");
  }

  return value as unknown as ProjectDocument;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isExportResolution(value: unknown): value is ExportResolution {
  return value === "1080p" || value === "720p";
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
    (value.relativePath === undefined || typeof value.relativePath === "string") &&
    (value.sourcePath === undefined || typeof value.sourcePath === "string")
  );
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
    (value.crop === undefined || isCropTransform(value.crop))
  );
}

function isCropTransform(value: unknown): value is CropTransform {
  return (
    isRecord(value) &&
    (value.fitMode === "fit" || value.fitMode === "fill") &&
    typeof value.zoom === "number" && Number.isFinite(value.zoom) && value.zoom >= 1 && value.zoom <= 3 &&
    typeof value.positionX === "number" && Number.isFinite(value.positionX) && value.positionX >= 0 && value.positionX <= 100 &&
    typeof value.positionY === "number" && Number.isFinite(value.positionY) && value.positionY >= 0 && value.positionY <= 100
  );
}

function createId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `project-${Date.now()}`;
}
