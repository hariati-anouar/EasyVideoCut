import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_CROP_TRANSFORM,
  createCropSelection,
  isCropViewport,
  moveCropSelection,
  resizeCropSelection,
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


test("creates a freely shaped crop viewport in every drag direction", () => {
  const downRight = createCropSelection(200, 100, 600, 325, 1600, 900);
  assert.ok(downRight);
  assert.equal(downRight.left, 12.5);
  assert.ok(Math.abs(downRight.top - 11.1111) < 0.001);
  assert.equal(downRight.width, 25);
  assert.equal(downRight.height, 25);

  const upLeft = createCropSelection(1200, 700, 800, 475, 1600, 900);
  assert.ok(upLeft);
  assert.equal(upLeft.left, 50);
  assert.ok(Math.abs(upLeft.top - 52.7777) < 0.001);
  assert.equal(upLeft.width, 25);
  assert.equal(upLeft.height, 25);

  const portrait = createCropSelection(400, 100, 650, 500, 1000, 1000);
  assert.deepEqual(portrait, { left: 40, top: 10, width: 25, height: 40 });
});

test("moves a crop viewport anywhere without moving it outside the canvas", () => {
  assert.deepEqual(
    moveCropSelection({ left: 20, top: 30, width: 25, height: 40 }, 50, -15),
    { left: 70, top: 15, width: 25, height: 40 },
  );
  assert.deepEqual(
    moveCropSelection({ left: 20, top: 30, width: 25, height: 40 }, 90, 90),
    { left: 75, top: 60, width: 25, height: 40 },
  );
});

test("resizes each crop corner from the opposite fixed corner", () => {
  const original = { left: 20, top: 20, width: 40, height: 30 };
  assert.deepEqual(resizeCropSelection(original, "nw", -10, -5), {
    left: 10, top: 15, width: 50, height: 35,
  });
  assert.deepEqual(resizeCropSelection(original, "se", 10, 5), {
    left: 20, top: 20, width: 50, height: 35,
  });
  assert.deepEqual(resizeCropSelection(original, "ne", 10, -5), {
    left: 20, top: 15, width: 50, height: 35,
  });
  assert.deepEqual(resizeCropSelection(original, "sw", -10, 5), {
    left: 10, top: 20, width: 50, height: 35,
  });
});

test("validates saved crop viewport geometry and rejects unsafe bounds", () => {
  assert.equal(isCropViewport({ left: 10, top: 12, width: 30, height: 40 }), true);
  assert.equal(isCropViewport({ left: -1, top: 12, width: 30, height: 40 }), false);
  assert.equal(isCropViewport({ left: 80, top: 12, width: 30, height: 40 }), false);
  assert.equal(isCropViewport({ left: 10, top: 12, width: 1, height: 40 }), false);
  assert.equal(isCropViewport({ left: 10, top: 12, width: Number.NaN, height: 40 }), false);
});
