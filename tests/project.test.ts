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
