import assert from "node:assert/strict";
import test from "node:test";
import {
  createEmptyProject,
  parseProjectDocument,
  serializeProjectDocument,
} from "../src/core/project.ts";

test("creates a predictable empty project document", () => {
  const project = createEmptyProject(
    "Test edit",
    "project-test",
    "2026-12-13T00:00:00.000Z",
  );

  assert.equal(project.format, "easyvideocut-project");
  assert.equal(project.version, 1);
  assert.equal(project.name, "Test edit");
  assert.deepEqual(project.media, []);
  assert.deepEqual(project.clips, []);
  assert.equal(project.settings.aspectRatio, "16:9");
  assert.equal(project.settings.exportResolution, "1080p");
});

test("serializes and parses a project without losing data", () => {
  const project = createEmptyProject(
    "Round trip",
    "project-round-trip",
    "2026-12-13T00:00:00.000Z",
  );
  const parsed = parseProjectDocument(serializeProjectDocument(project));

  assert.deepEqual(parsed, project);
});

test("rejects unsupported project versions", () => {
  const project = createEmptyProject("Future version", "future");
  const invalid = { ...project, version: 99 };

  assert.throws(
    () => parseProjectDocument(JSON.stringify(invalid)),
    /Unsupported project version/,
  );
});

test("preserves per-clip crop settings in a saved project document", () => {
  const project = createEmptyProject("Crop settings", "crop-project");
  project.media = [{ id: "media-1", fileName: "source.mp4", durationSeconds: 10 }];
  project.clips = [{
    id: "clip-1",
    mediaId: "media-1",
    sourceStart: 0,
    sourceEnd: 5,
    timelineStart: 0,
    crop: { fitMode: "fill", zoom: 1.7, positionX: 25, positionY: 70 },
  }];

  const parsed = parseProjectDocument(serializeProjectDocument(project));
  assert.deepEqual(parsed.clips[0].crop, {
    fitMode: "fill",
    zoom: 1.7,
    positionX: 25,
    positionY: 70,
  });
});

test("rejects invalid per-clip crop settings", () => {
  const project = createEmptyProject("Invalid crop", "invalid-crop");
  const invalid = {
    ...project,
    clips: [{
      id: "clip-1", mediaId: "media-1", sourceStart: 0,
      sourceEnd: 5, timelineStart: 0,
      crop: { fitMode: "fill", zoom: 8, positionX: 50, positionY: 50 },
    }],
  };

  assert.throws(() => parseProjectDocument(JSON.stringify(invalid)), /missing required or valid fields/);
});



test("round-trips the original source path with project media", () => {
  const project = createEmptyProject("Source path", "source-path-project");
  project.media = [{
    id: "media-1",
    fileName: "source.mp4",
    durationSeconds: 12,
    sourcePath: "C:/Videos/source.mp4",
  }];

  const parsed = parseProjectDocument(serializeProjectDocument(project));
  assert.equal(parsed.media[0].sourcePath, "C:/Videos/source.mp4");
});

test("rejects a malformed source path", () => {
  const project = createEmptyProject("Bad source", "bad-source-project");
  const invalid = {
    ...project,
    media: [{
      id: "media-1",
      fileName: "source.mp4",
      durationSeconds: 12,
      sourcePath: 42,
    }],
  };

  assert.throws(() => parseProjectDocument(JSON.stringify(invalid)), /missing required or valid fields/);
});

test("rejects timeline clips that reference missing project media", () => {
  const project = createEmptyProject("Missing media", "missing-media-project");
  const invalid = {
    ...project,
    clips: [{
      id: "clip-1",
      mediaId: "unknown-media",
      sourceStart: 0,
      sourceEnd: 5,
      timelineStart: 0,
    }],
  };

  assert.throws(() => parseProjectDocument(JSON.stringify(invalid)), /references missing or duplicate media/);
});

test("keeps older projects compatible by defaulting export size to 1080p", () => {
  const project = createEmptyProject("Legacy project", "legacy-export-size");
  const legacy = JSON.parse(serializeProjectDocument(project)) as {
    settings: { aspectRatio: string; exportResolution?: string };
  };
  delete legacy.settings.exportResolution;

  const parsed = parseProjectDocument(JSON.stringify(legacy));
  assert.equal(parsed.settings.exportResolution, "1080p");
});

test("round-trips 720p export resolution", () => {
  const project = createEmptyProject("720p project", "720p-export");
  project.settings.exportResolution = "720p";

  const parsed = parseProjectDocument(serializeProjectDocument(project));
  assert.equal(parsed.settings.exportResolution, "720p");
});

test("rejects unknown export resolution settings", () => {
  const project = createEmptyProject("Invalid export size", "invalid-export-size");
  const invalid = {
    ...project,
    settings: { ...project.settings, exportResolution: "4K" },
  };

  assert.throws(() => parseProjectDocument(JSON.stringify(invalid)), /missing required or valid fields/);
});
