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


export type CropSelection = {
  left: number;
  top: number;
  width: number;
  height: number;
};

/** Builds an aspect-locked crop rectangle from pointer coordinates inside the preview frame. */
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
  const deltaX = targetX - originX;
  const deltaY = targetY - originY;
  if (Math.abs(deltaX) < 2 && Math.abs(deltaY) < 2) return null;

  const directionX = deltaX < 0 ? -1 : 1;
  const directionY = deltaY < 0 ? -1 : 1;
  const aspect = frameWidth / frameHeight;
  const availableWidth = directionX > 0 ? frameWidth - originX : originX;
  const availableHeight = directionY > 0 ? frameHeight - originY : originY;
  const requestedWidth = Math.max(Math.abs(deltaX), Math.abs(deltaY) * aspect);
  const width = Math.min(requestedWidth, availableWidth, availableHeight * aspect);
  const height = width / aspect;
  if (!Number.isFinite(width) || width < frameWidth * 0.1 || height < frameHeight * 0.1) return null;

  const left = directionX > 0 ? originX : originX - width;
  const top = directionY > 0 ? originY : originY - height;
  return {
    left: left / frameWidth * 100,
    top: top / frameHeight * 100,
    width: width / frameWidth * 100,
    height: height / frameHeight * 100,
  };
}

/** Converts a preview selection to the existing saved/exportable crop transform. */
export function getCropTransformFromSelection(
  base: Partial<CropTransform>,
  selection: CropSelection,
  sourceDimensions?: { width: number; height: number },
  frameAspect?: number,
): CropTransform | null {
  const values = [selection.left, selection.top, selection.width, selection.height];
  if (!values.every(Number.isFinite)) return null;
  const left = clamp(selection.left, 0, 100);
  const top = clamp(selection.top, 0, 100);
  const width = clamp(selection.width, 0, 100 - left);
  const height = clamp(selection.height, 0, 100 - top);
  if (width < 10 || height < 10 || Math.abs(width - height) > 1) return null;

  // FFmpeg's position values describe the crop's top-left position in the
  // available source overflow, not the crop's centre in the preview.
  let sourceWidth = sourceDimensions?.width;
  let sourceHeight = sourceDimensions?.height;
  let aspect = frameAspect;
  if (!Number.isFinite(sourceWidth) || !Number.isFinite(sourceHeight) || sourceWidth! <= 0 || sourceHeight! <= 0) {
    sourceWidth = 100;
    sourceHeight = 100;
    aspect = 1;
  }
  if (!Number.isFinite(aspect) || aspect! <= 0) aspect = sourceWidth! / sourceHeight!;

  const radians = ((base.rotation ?? 0) % 360) * Math.PI / 180;
  const rotatedWidth = Math.abs(sourceWidth! * Math.cos(radians)) + Math.abs(sourceHeight! * Math.sin(radians));
  const rotatedHeight = Math.abs(sourceHeight! * Math.cos(radians)) + Math.abs(sourceWidth! * Math.sin(radians));
  const baseCropWidth = Math.min(rotatedWidth, rotatedHeight * aspect!);
  const baseCropHeight = Math.min(rotatedHeight, rotatedWidth / aspect!);
  const baseLeft = (rotatedWidth - baseCropWidth) / 2;
  const baseTop = (rotatedHeight - baseCropHeight) / 2;
  const selectedLeft = baseLeft + left / 100 * baseCropWidth;
  const selectedTop = baseTop + top / 100 * baseCropHeight;
  const selectedWidth = width / 100 * baseCropWidth;
  const selectedHeight = height / 100 * baseCropHeight;
  const availableX = rotatedWidth - selectedWidth;
  const availableY = rotatedHeight - selectedHeight;
  let positionX = availableX > 0.0001 ? selectedLeft / availableX * 100 : 50;
  const positionY = availableY > 0.0001 ? selectedTop / availableY * 100 : 50;
  if (base.mirrorHorizontal === true) positionX = 100 - positionX;

  return normalizeCropTransform({
    ...base,
    fitMode: "fill",
    zoom: 100 / width,
    positionX,
    positionY,
  });
}
