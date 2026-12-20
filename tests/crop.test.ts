import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_CROP_TRANSFORM,
  createCropSelection,
  getCropTransformFromSelection,
  getCropCssTransform,
  getCropObjectPosition,
  isCropTransformDefault,
  normalizeCropTransform,
  snapCropPositionToCenter,
} from "../src/core/crop.ts";

test("uses a centered fit transform by default", () => {
  assert.deepEqual(normalizeCropTransform({}), DEFAULT_CROP_TRANSFORM);
  assert.equal(getCropObjectPosition(DEFAULT_CROP_TRANSFORM), "50% 50%");
  assert.equal(getCropCssTransform(DEFAULT_CROP_TRANSFORM), "scale(1)");
  assert.equal(isCropTransformDefault(DEFAULT_CROP_TRANSFORM), true);
});

test("clamps zoom to 1000% and crop position to safe ranges", () => {
  assert.deepEqual(normalizeCropTransform({
    fitMode: "fill",
    zoom: 20,
    positionX: -20,
    positionY: 140,
  }), {
    fitMode: "fill",
    zoom: 10,
    positionX: 0,
    positionY: 100,
    rotation: 0,
    mirrorHorizontal: false,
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


test("supports reduced frame size and moves it within the canvas", () => {
  const reduced = normalizeCropTransform({
    fitMode: "fit",
    zoom: 0.5,
    positionX: 0,
    positionY: 100,
  });
  assert.equal(reduced.zoom, 0.5);
  assert.equal(getCropCssTransform(reduced), "translate(50.00%, -50.00%) scale(0.5)");
});

test("supports four right-angle rotations", () => {
  assert.equal(
    getCropCssTransform({ fitMode: "fit", zoom: 1, positionX: 50, positionY: 50, rotation: 270 }),
    "rotate(270deg) scale(1)",
  );
});

test("moves a full-size frame with horizontal and vertical positions", () => {
  assert.equal(
    getCropCssTransform({ fitMode: "fill", zoom: 1, positionX: 0, positionY: 100 }),
    "translate(50.00%, -50.00%) scale(1)",
  );
  assert.equal(getCropObjectPosition({ fitMode: "fill", zoom: 1, positionX: 0, positionY: 100 }), "50% 50%");
});

test("keeps video frame zoom values up to 1000 percent", () => {
  assert.equal(normalizeCropTransform({ zoom: 9.5 }).zoom, 9.5);
  assert.equal(normalizeCropTransform({ zoom: 12 }).zoom, 10);
});

test("snaps video frame centers to the canvas center within the pixel threshold", () => {
  assert.equal(snapCropPositionToCenter(50.5, 2, 1080, 8), 50);
  assert.equal(snapCropPositionToCenter(55, 2, 1000, 8), null);
  assert.equal(snapCropPositionToCenter(50.1, 10, 1000, 8), null);
});


test("normalizes free rotation angles and wraps a full turn to zero", () => {
  assert.equal(normalizeCropTransform({ rotation: 37.5 }).rotation, 37.5);
  assert.equal(normalizeCropTransform({ rotation: 359.8 }).rotation, 359.8);
  assert.equal(normalizeCropTransform({ rotation: 360 }).rotation, 0);
  assert.equal(getCropCssTransform({ ...DEFAULT_CROP_TRANSFORM, rotation: 37.5 }), "rotate(37.5deg) scale(1)");
});

test("mirrors the selected frame horizontally after rotation", () => {
  assert.equal(
    getCropCssTransform({ ...DEFAULT_CROP_TRANSFORM, mirrorHorizontal: true }),
    "scaleX(-1) scale(1)",
  );
  assert.equal(
    getCropCssTransform({ ...DEFAULT_CROP_TRANSFORM, rotation: 90, mirrorHorizontal: true }),
    "scaleX(-1) rotate(90deg) scale(1)",
  );
  assert.equal(
    normalizeCropTransform({ mirrorHorizontal: true }).mirrorHorizontal,
    true,
  );
  assert.equal(isCropTransformDefault({ ...DEFAULT_CROP_TRANSFORM, mirrorHorizontal: true }), false);
});


test("creates a canvas-aspect crop selection in every drag direction", () => {
  const downRight = createCropSelection(200, 100, 600, 325, 1600, 900);
  assert.ok(downRight);
  assert.ok(Math.abs(downRight.width - downRight.height) < 0.01);
  assert.ok(Math.abs(downRight.left - 12.5) < 0.01);
  assert.ok(Math.abs(downRight.top - 11.11) < 0.02);

  const upLeft = createCropSelection(1200, 700, 800, 475, 1600, 900);
  assert.ok(upLeft);
  assert.ok(Math.abs(upLeft.left - 50) < 0.01);
  assert.ok(Math.abs(upLeft.top - 52.78) < 0.02);
  assert.ok(Math.abs(upLeft.width - downRight.width) < 0.01);
  assert.ok(Math.abs(upLeft.height - downRight.height) < 0.01);
});

test("maps a drawn crop rectangle to a saved crop transform", () => {
  const crop = getCropTransformFromSelection(
    { ...DEFAULT_CROP_TRANSFORM, rotation: 12.5, mirrorHorizontal: true },
    { left: 30, top: 30, width: 40, height: 40 },
  );
  assert.ok(crop);
  assert.equal(crop.fitMode, "fill");
  assert.equal(crop.zoom, 2.5);
  assert.equal(crop.positionX, 50);
  assert.equal(crop.positionY, 50);
  assert.equal(crop.rotation, 12.5);
  assert.equal(crop.mirrorHorizontal, true);
});

test("limits crop selection to the supported 1000 percent maximum", () => {
  assert.equal(
    getCropTransformFromSelection(DEFAULT_CROP_TRANSFORM, { left: 0, top: 0, width: 5, height: 5 }),
    null,
  );
  assert.equal(
    getCropTransformFromSelection(DEFAULT_CROP_TRANSFORM, { left: 0, top: 0, width: 10, height: 10 })?.zoom,
    10,
  );
  assert.equal(createCropSelection(800, 450, 805, 452, 1600, 900), null);
});


test("maps crop positions through the baseline fill crop for mismatched source ratios", () => {
  const crop = getCropTransformFromSelection(
    DEFAULT_CROP_TRANSFORM,
    { left: 0, top: 0, width: 50, height: 50 },
    { width: 1440, height: 1080 },
    16 / 9,
  );
  assert.ok(crop);
  assert.equal(crop.zoom, 2);
  assert.equal(crop.positionX, 0);
  assert.equal(crop.positionY, 20);
});

test("mirrors the selected horizontal crop region consistently", () => {
  const crop = getCropTransformFromSelection(
    { ...DEFAULT_CROP_TRANSFORM, mirrorHorizontal: true },
    { left: 0, top: 0, width: 50, height: 50 },
  );
  assert.ok(crop);
  assert.equal(crop.positionX, 100);
  assert.equal(crop.positionY, 0);
});
