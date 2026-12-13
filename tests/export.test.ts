import assert from "node:assert/strict";
import test from "node:test";
import { getExportDimensions } from "../src/core/export.ts";

test("calculates landscape export sizes", () => {
  assert.deepEqual(getExportDimensions("16:9", "1080p"), { width: 1920, height: 1080 });
  assert.deepEqual(getExportDimensions("16:9", "720p"), { width: 1280, height: 720 });
});

test("calculates portrait export sizes", () => {
  assert.deepEqual(getExportDimensions("9:16", "1080p"), { width: 1080, height: 1920 });
  assert.deepEqual(getExportDimensions("9:16", "720p"), { width: 720, height: 1280 });
});

test("calculates square and 4:5 export sizes", () => {
  assert.deepEqual(getExportDimensions("1:1", "1080p"), { width: 1080, height: 1080 });
  assert.deepEqual(getExportDimensions("4:5", "720p"), { width: 720, height: 900 });
});
