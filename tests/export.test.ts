import assert from "node:assert/strict";
import test from "node:test";
import { getExportDimensions, isSupportedOriginalResolution } from "../src/core/export.ts";

test("calculates landscape export sizes", () => {
  assert.deepEqual(getExportDimensions("16:9", "1080p"), { width: 1920, height: 1080 });
  assert.deepEqual(getExportDimensions("16:9", "720p"), { width: 1280, height: 720 });
  assert.deepEqual(getExportDimensions("16:9", "480p"), { width: 852, height: 480 });
});

test("calculates portrait and square export sizes", () => {
  assert.deepEqual(getExportDimensions("9:16", "1080p"), { width: 1080, height: 1920 });
  assert.deepEqual(getExportDimensions("9:16", "720p"), { width: 720, height: 1280 });
  assert.deepEqual(getExportDimensions("1:1", "1440p"), { width: 1440, height: 1440 });
});

test("calculates 2K, 4K, and 8K output dimensions without changing aspect ratio", () => {
  assert.deepEqual(getExportDimensions("16:9", "1440p"), { width: 2560, height: 1440 });
  assert.deepEqual(getExportDimensions("16:9", "2160p"), { width: 3840, height: 2160 });
  assert.deepEqual(getExportDimensions("16:9", "4320p"), { width: 7680, height: 4320 });
  assert.deepEqual(getExportDimensions("4:5", "720p"), { width: 720, height: 900 });
});

test("Original uses the source dimensions and does not upscale", () => {
  assert.deepEqual(
    getExportDimensions("16:9", "original", { width: 1280, height: 720 }),
    { width: 1280, height: 720 },
  );
  assert.deepEqual(
    getExportDimensions("16:9", "original", { width: 641, height: 361 }),
    { width: 640, height: 360 },
  );
  assert.equal(isSupportedOriginalResolution(1920, 1080), true);
  assert.equal(isSupportedOriginalResolution(4320, 7680), true);
  assert.equal(isSupportedOriginalResolution(480, 854), true);
  assert.equal(isSupportedOriginalResolution(320, 180), false);
});
