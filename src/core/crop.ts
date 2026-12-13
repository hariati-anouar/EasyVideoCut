export type CropFitMode = "fit" | "fill";

export interface CropTransform {
  fitMode: CropFitMode;
  zoom: number;
  positionX: number;
  positionY: number;
}

export const DEFAULT_CROP_TRANSFORM: CropTransform = {
  fitMode: "fit",
  zoom: 1,
  positionX: 50,
  positionY: 50,
};

export const MIN_CROP_ZOOM = 1;
export const MAX_CROP_ZOOM = 3;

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

  return {
    fitMode: value.fitMode === "fill" ? "fill" : "fit",
    zoom: clamp(zoom, MIN_CROP_ZOOM, MAX_CROP_ZOOM),
    positionX: clamp(positionX, 0, 100),
    positionY: clamp(positionY, 0, 100),
  };
}

export function getCropObjectPosition(transform: CropTransform): string {
  const normalized = normalizeCropTransform(transform);
  return `${normalized.positionX}% ${normalized.positionY}%`;
}

export function getCropCssTransform(transform: CropTransform): string {
  const normalized = normalizeCropTransform(transform);
  return `scale(${normalized.zoom})`;
}

export function isCropTransformDefault(transform: CropTransform): boolean {
  const normalized = normalizeCropTransform(transform);
  return (
    normalized.fitMode === DEFAULT_CROP_TRANSFORM.fitMode &&
    normalized.zoom === DEFAULT_CROP_TRANSFORM.zoom &&
    normalized.positionX === DEFAULT_CROP_TRANSFORM.positionX &&
    normalized.positionY === DEFAULT_CROP_TRANSFORM.positionY
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
