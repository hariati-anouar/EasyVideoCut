import assert from "node:assert/strict";
import test from "node:test";
import { automaticProxyScale, shouldGenerateAutomaticProxy } from "../src/core/media-performance.ts";

test("keeps ordinary HD media on the original file", () => {
  assert.equal(shouldGenerateAutomaticProxy(1280, 720, { logicalCores: 4, memoryGiB: 4 }), false);
  assert.equal(shouldGenerateAutomaticProxy(1920, 1080, { logicalCores: 8, memoryGiB: 16 }), false);
});

test("uses a proxy for full HD when device resources are limited", () => {
  assert.equal(shouldGenerateAutomaticProxy(1920, 1080, { logicalCores: 4, memoryGiB: 16 }), true);
  assert.equal(shouldGenerateAutomaticProxy(1920, 1080, { logicalCores: 8, memoryGiB: 4 }), true);
});

test("adapts 2K proxy selection to device resources", () => {
  assert.equal(shouldGenerateAutomaticProxy(2560, 1440, { logicalCores: 6, memoryGiB: 16 }), true);
  assert.equal(shouldGenerateAutomaticProxy(2560, 1440, { logicalCores: 12, memoryGiB: 32 }), false);
});

test("uses a proxy for 4K on mid-range devices but not high-end systems", () => {
  assert.equal(shouldGenerateAutomaticProxy(3840, 2160, { logicalCores: 8, memoryGiB: 16 }), true);
  assert.equal(shouldGenerateAutomaticProxy(7680, 4320, { logicalCores: 16, memoryGiB: 32 }), false);
  assert.equal(shouldGenerateAutomaticProxy(3840, 2160, { logicalCores: 16, memoryGiB: 8 }), true);
});

test("uses CPU information when device memory is unavailable", () => {
  assert.equal(shouldGenerateAutomaticProxy(2560, 1440, { logicalCores: 6 }), true);
  assert.equal(shouldGenerateAutomaticProxy(2560, 1440, { logicalCores: 12 }), false);
});

test("uses half scale below 4K and quarter scale at 4K or above", () => {
  assert.equal(automaticProxyScale(1920, 1080), 0.5);
  assert.equal(automaticProxyScale(2560, 1440), 0.5);
  assert.equal(automaticProxyScale(3840, 2160), 0.25);
  assert.equal(automaticProxyScale(4320, 7680), 0.25);
});
