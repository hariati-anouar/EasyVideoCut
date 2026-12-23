export type CropFitMode = "fit" | "fill";

export type RotationDegrees = number;

export interface CropTransform {
  fitMode: CropFitMode;
  zoom: number;
  positionX: number;
  positionY: number;
  /** Optional in saved v1 projects created before rotation was introduced. */
  rotation?: RotationDegrees;
  /** Optional saved horizontal mirror state; older projects default to false. */
  mirrorHorizontal?: boolean;
}

export const DEFAULT_CROP_TRANSFORM: CropTransform = {
  fitMode: "fit",
  zoom: 1,
  positionX: 50,
  positionY: 50,
  rotation: 0,
  mirrorHorizontal: false,
};

export const MIN_CROP_ZOOM = 0.25;
export const MAX_CROP_ZOOM = 10;

export function normalizeCropTransform(
  value: Partial<CropTransform>,
): CropTransform {
  const zoom = Number.isFinite(value.zoom) ? value.zoom! : DEFAULT_CROP_TRANSFORM.zoom;
  const positionX = Number.isFinite(value.positionX)
    ? value.positionX!
    : DEFAULT_CROP_TRANSFORM.positionX;
  const positionY = Number.isFinite(value.positionY)
    ? value.positionY!
    : DEFAULT_CROP_TRANSFORM.positionY;
  const rawRotation = Number.isFinite(value.rotation) ? value.rotation! : 0;
  const rotation = Math.round((((rawRotation % 360) + 360) % 360) * 100) / 100;
  const mirrorHorizontal = value.mirrorHorizontal === true;

  return {
    fitMode: value.fitMode === "fill" ? "fill" : "fit",
    zoom: clamp(zoom, MIN_CROP_ZOOM, MAX_CROP_ZOOM),
    positionX: clamp(positionX, 0, 100),
    positionY: clamp(positionY, 0, 100),
    rotation,
    mirrorHorizontal,
  };
}

export function getCropObjectPosition(_transform: CropTransform): string {
  // Position is applied to the entire frame transform, not a second time inside object-fit.
  return "50% 50%";
}

export function getCropCssTransform(transform: CropTransform): string {
  const normalized = normalizeCropTransform(transform);
  const panRange = Math.max(1, normalized.zoom - 1);
  const translateX = (0.5 - normalized.positionX / 100) * panRange;
  const translateY = (0.5 - normalized.positionY / 100) * panRange;
  const parts: string[] = [];
  if (Math.abs(translateX) > 0.0001 || Math.abs(translateY) > 0.0001) {
    parts.push(`translate(${(translateX * 100).toFixed(2)}%, ${(translateY * 100).toFixed(2)}%)`);
  }
  // Place the mirror before rotation in the CSS list so it is applied after the
  // clip rotation, matching FFmpeg's post-transform hflip during export.
  if (normalized.mirrorHorizontal) parts.push("scaleX(-1)");
  if (normalized.rotation) parts.push(`rotate(${normalized.rotation}deg)`);
  parts.push(`scale(${normalized.zoom})`);
  return parts.join(" ");
}

export function isCropTransformDefault(transform: CropTransform): boolean {
  const normalized = normalizeCropTransform(transform);
  return (
    normalized.fitMode === DEFAULT_CROP_TRANSFORM.fitMode &&
    normalized.zoom === DEFAULT_CROP_TRANSFORM.zoom &&
    normalized.positionX === DEFAULT_CROP_TRANSFORM.positionX &&
    normalized.positionY === DEFAULT_CROP_TRANSFORM.positionY &&
    normalized.rotation === DEFAULT_CROP_TRANSFORM.rotation &&
    normalized.mirrorHorizontal === DEFAULT_CROP_TRANSFORM.mirrorHorizontal
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Returns the centered crop position when the transformed frame is within snap range. */
export function snapCropPositionToCenter(
  position: number,
  zoom: number,
  frameSizePx: number,
  thresholdPx: number,
): number | null {
  const panRange = Math.max(1, zoom - 1);
  const centerOffsetPx = (0.5 - position / 100) * panRange * frameSizePx;
  return Math.abs(centerOffsetPx) <= thresholdPx ? 50 : null;
}


export type CropViewport = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type CropSelection = CropViewport;
export type CropSelectionHandle = "nw" | "ne" | "sw" | "se";

export const MIN_CROP_VIEWPORT_PERCENT = 3;

/** Build a free-ratio crop viewport from a drag inside the preview frame. */
export function createCropSelection(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  frameWidth: number,
  frameHeight: number,
): CropSelection | null {
  const values = [startX, startY, endX, endY, frameWidth, frameHeight];
  if (!values.every(Number.isFinite) || frameWidth <= 0 || frameHeight <= 0) return null;

  const originX = clamp(startX, 0, frameWidth);
  const originY = clamp(startY, 0, frameHeight);
  const targetX = clamp(endX, 0, frameWidth);
  const targetY = clamp(endY, 0, frameHeight);
  const left = Math.min(originX, targetX) / frameWidth * 100;
  const top = Math.min(originY, targetY) / frameHeight * 100;
  const width = Math.abs(targetX - originX) / frameWidth * 100;
  const height = Math.abs(targetY - originY) / frameHeight * 100;
  if (width < MIN_CROP_VIEWPORT_PERCENT || height < MIN_CROP_VIEWPORT_PERCENT) return null;
  return { left, top, width, height };
}

/** Move a crop viewport while keeping the full rectangle inside the canvas. */
export function moveCropSelection(
  selection: CropSelection,
  deltaXPercent: number,
  deltaYPercent: number,
): CropSelection {
  const width = clamp(selection.width, MIN_CROP_VIEWPORT_PERCENT, 100);
  const height = clamp(selection.height, MIN_CROP_VIEWPORT_PERCENT, 100);
  return {
    left: clamp(selection.left + deltaXPercent, 0, 100 - width),
    top: clamp(selection.top + deltaYPercent, 0, 100 - height),
    width,
    height,
  };
}

/** Resize one of the four crop corners without changing the opposite corner. */
export function resizeCropSelection(
  selection: CropSelection,
  handle: CropSelectionHandle,
  deltaXPercent: number,
  deltaYPercent: number,
): CropSelection {
  const minimum = MIN_CROP_VIEWPORT_PERCENT;
  const right = selection.left + selection.width;
  const bottom = selection.top + selection.height;
  let left = selection.left;
  let top = selection.top;
  let nextRight = right;
  let nextBottom = bottom;

  if (handle.includes("w")) {
    left = clamp(selection.left + deltaXPercent, 0, right - minimum);
  } else {
    nextRight = clamp(right + deltaXPercent, left + minimum, 100);
  }
  if (handle.includes("n")) {
    top = clamp(selection.top + deltaYPercent, 0, bottom - minimum);
  } else {
    nextBottom = clamp(bottom + deltaYPercent, top + minimum, 100);
  }

  return {
    left,
    top,
    width: nextRight - left,
    height: nextBottom - top,
  };
}

/** Validate persisted crop viewport geometry without modifying project data. */
export function isCropViewport(value: unknown): value is CropViewport {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const viewport = value as Record<string, unknown>;
  const left = viewport.left;
  const top = viewport.top;
  const width = viewport.width;
  const height = viewport.height;
  return (
    typeof left === "number" && Number.isFinite(left) && left >= 0 && left <= 100 &&
    typeof top === "number" && Number.isFinite(top) && top >= 0 && top <= 100 &&
    typeof width === "number" && Number.isFinite(width) && width >= MIN_CROP_VIEWPORT_PERCENT && width <= 100 &&
    typeof height === "number" && Number.isFinite(height) && height >= MIN_CROP_VIEWPORT_PERCENT && height <= 100 &&
    left + width <= 100.001 && top + height <= 100.001
  );
}
