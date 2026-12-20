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
