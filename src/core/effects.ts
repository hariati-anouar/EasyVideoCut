export const MAX_CLIP_EFFECTS_PER_CLIP = 8;

export const CLIP_EFFECT_PRESETS = [
  { type: "brightness", name: "Brightness", description: "Make the shot lighter.", symbol: "☼", defaultIntensity: 40 },
  { type: "contrast", name: "Contrast", description: "Add punch and definition.", symbol: "◐", defaultIntensity: 30 },
  { type: "saturation", name: "Saturation", description: "Make colours more vivid.", symbol: "✺", defaultIntensity: 30 },
  { type: "blur", name: "Blur", description: "Soften the image.", symbol: "◌", defaultIntensity: 28 },
  { type: "grayscale", name: "Grayscale", description: "Remove colour for a monochrome look.", symbol: "◍", defaultIntensity: 100 },
  { type: "sepia", name: "Sepia", description: "Give the shot a warm vintage tone.", symbol: "◒", defaultIntensity: 65 },
  { type: "warmth", name: "Warmth", description: "Push the colours towards warm amber.", symbol: "☀", defaultIntensity: 45 },
  { type: "cool", name: "Cool", description: "Add a cooler blue tone.", symbol: "❄", defaultIntensity: 45 },
] as const;

export type ClipEffectType = (typeof CLIP_EFFECT_PRESETS)[number]["type"];

export interface ClipEffect {
  id: string;
  type: ClipEffectType;
  intensity: number;
}

const EFFECT_TYPES = new Set<string>(CLIP_EFFECT_PRESETS.map((preset) => preset.type));

export function isClipEffect(value: unknown): value is ClipEffect {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const effect = value as Record<string, unknown>;
  return typeof effect.id === "string" && effect.id.length > 0 &&
    typeof effect.type === "string" && EFFECT_TYPES.has(effect.type) &&
    typeof effect.intensity === "number" && Number.isFinite(effect.intensity) &&
    effect.intensity >= 0 && effect.intensity <= 100;
}

export function getClipEffectName(type: ClipEffectType): string {
  return CLIP_EFFECT_PRESETS.find((preset) => preset.type === type)?.name ?? type;
}

/** CSS preview counterpart to the FFmpeg effect chain used by video export. */
export function getClipEffectsCssFilter(effects: readonly ClipEffect[] | undefined): string | undefined {
  if (!effects?.length) return undefined;
  const filters: string[] = [];
  for (const effect of effects) {
    const intensity = Math.max(0, Math.min(100, effect.intensity)) / 100;
    if (intensity <= 0) continue;
    switch (effect.type) {
      case "brightness":
        filters.push(`brightness(${(1 + intensity * 0.35).toFixed(3)})`);
        break;
      case "contrast":
        filters.push(`contrast(${(1 + intensity * 0.8).toFixed(3)})`);
        break;
      case "saturation":
        filters.push(`saturate(${(1 + intensity * 2).toFixed(3)})`);
        break;
      case "blur":
        filters.push(`blur(${(intensity * 8).toFixed(2)}px)`);
        break;
      case "grayscale":
        filters.push(`grayscale(${intensity.toFixed(3)})`);
        break;
      case "sepia":
        filters.push(`sepia(${intensity.toFixed(3)})`);
        break;
      case "warmth":
        filters.push(`sepia(${(intensity * 0.45).toFixed(3)}) saturate(${(1 + intensity * 0.15).toFixed(3)})`);
        break;
      case "cool":
        filters.push(`hue-rotate(${(intensity * 20).toFixed(2)}deg) saturate(${(1 + intensity * 0.15).toFixed(3)})`);
        break;
    }
  }
  return filters.length ? filters.join(" ") : undefined;
}
