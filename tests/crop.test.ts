import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_CROP_TRANSFORM,
  getCropCssTransform,
  getCropObjectPosition,
  isCropTransformDefault,
  normalizeCropTransform,
} from "../src/core/crop.ts";

test("uses a centered fit transform by default", () => {
  assert.deepEqual(normalizeCropTransform({}), DEFAULT_CROP_TRANSFORM);
  assert.equal(getCropObjectPosition(DEFAULT_CROP_TRANSFORM), "50% 50%");
  assert.equal(getCropCssTransform(DEFAULT_CROP_TRANSFORM), "scale(1)");
  assert.equal(isCropTransformDefault(DEFAULT_CROP_TRANSFORM), true);
});

test("clamps zoom and crop position to safe ranges", () => {
  assert.deepEqual(normalizeCropTransform({
    fitMode: "fill",
    zoom: 9,
    positionX: -20,
    positionY: 140,
  }), {
    fitMode: "fill",
    zoom: 3,
    positionX: 0,
    positionY: 100,
  });
});

test("replaces non-finite crop values with defaults", () => {
  assert.deepEqual(normalizeCropTransform({
    fitMode: "unknown" as "fit",
    zoom: Number.NaN,
    positionX: Number.POSITIVE_INFINITY,
    positionY: Number.NEGATIVE_INFINITY,
  }), DEFAULT_CROP_TRANSFORM);
});
