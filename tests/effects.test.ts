import assert from "node:assert/strict";
import test from "node:test";
import {
  CLIP_EFFECT_PRESETS,
  getClipEffectsCssFilter,
  isClipEffect,
} from "../src/core/effects.ts";

test("offers a curated set of supported clip effects", () => {
  assert.deepEqual(
    CLIP_EFFECT_PRESETS.map((preset) => preset.type),
    ["brightness", "contrast", "saturation", "blur", "grayscale", "sepia", "warmth", "cool"],
  );
});

test("builds preview CSS filters in effect stack order", () => {
  assert.equal(
    getClipEffectsCssFilter([
      { id: "a", type: "brightness", intensity: 40 },
      { id: "b", type: "grayscale", intensity: 100 },
    ]),
    "brightness(1.140) grayscale(1.000)",
  );
});

test("returns no filter for an empty or zero-intensity stack", () => {
  assert.equal(getClipEffectsCssFilter([]), undefined);
  assert.equal(getClipEffectsCssFilter([{ id: "a", type: "blur", intensity: 0 }]), undefined);
});

test("validates effect identifiers, types, and intensity ranges", () => {
  assert.equal(isClipEffect({ id: "fx-1", type: "sepia", intensity: 65 }), true);
  assert.equal(isClipEffect({ id: "", type: "sepia", intensity: 65 }), false);
  assert.equal(isClipEffect({ id: "fx-1", type: "not-an-effect", intensity: 65 }), false);
  assert.equal(isClipEffect({ id: "fx-1", type: "sepia", intensity: 101 }), false);
});
