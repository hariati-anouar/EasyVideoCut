import assert from "node:assert/strict";
import test from "node:test";
import {
  findClipAtTimelineTime,
  getTimelineDuration,
  removeClip,
  reflowClips,
  sourceTimeToTimelineTime,
  splitClip,
  timelineTimeToSourceTime,
  trimClipEndAtTime,
  trimClipStartAtTime,
  type TimelineClip,
} from "../src/core/timeline.ts";

const sampleClip: TimelineClip = {
  id: "clip-1",
  mediaId: "media-1",
  sourceStart: 2,
  sourceEnd: 12,
  timelineStart: 0,
};

test("splits a clip into two matching source ranges", () => {
  const result = splitClip(sampleClip, 4);

  assert.ok(result);
  assert.equal(result[0].sourceStart, 2);
  assert.equal(result[0].sourceEnd, 6);
  assert.equal(result[1].sourceStart, 6);
  assert.equal(result[1].sourceEnd, 12);
  assert.equal(result[1].timelineStart, 4);
});

test("does not split too close to an edge", () => {
  assert.equal(splitClip(sampleClip, 0.01), null);
  assert.equal(splitClip(sampleClip, 9.99), null);
});

test("trims the start and end without changing source media", () => {
  const startTrimmed = trimClipStartAtTime(sampleClip, 3);
  const endTrimmed = trimClipEndAtTime(sampleClip, 8);

  assert.equal(startTrimmed.sourceStart, 5);
  assert.equal(startTrimmed.sourceEnd, 12);
  assert.equal(endTrimmed.sourceStart, 2);
  assert.equal(endTrimmed.sourceEnd, 10);
});

test("reflows clips after deleting a segment", () => {
  const clips = reflowClips([
    sampleClip,
    { ...sampleClip, id: "clip-2", sourceStart: 12, sourceEnd: 15 },
    { ...sampleClip, id: "clip-3", sourceStart: 20, sourceEnd: 22 },
  ]);

  const next = removeClip(clips, "clip-2");

  assert.deepEqual(next.map((clip) => clip.timelineStart), [0, 10]);
  assert.equal(getTimelineDuration(next), 12);
});

test("maps playhead time between the timeline and source", () => {
  const clips = reflowClips([
    { ...sampleClip, sourceStart: 2, sourceEnd: 5 },
    { ...sampleClip, id: "clip-2", sourceStart: 9, sourceEnd: 12 },
  ]);

  assert.equal(timelineTimeToSourceTime(clips, 4), 10);
  assert.equal(sourceTimeToTimelineTime(clips, 10), 4);
  assert.equal(findClipAtTimelineTime(clips, 3)?.id, "clip-2");
  assert.equal(timelineTimeToSourceTime(clips, 3), 9);
});

test("returns null for a playhead in an empty timeline gap", () => {
  assert.equal(timelineTimeToSourceTime([], 1), null);
});

test("split keeps following segments aligned and preserves total duration", () => {
  const clips = reflowClips([
    sampleClip,
    { ...sampleClip, id: "clip-next", sourceStart: 20, sourceEnd: 23 },
  ]);
  const split = splitClip(clips[0], 4);

  assert.ok(split);
  const next = reflowClips([split[0], split[1], clips[1]]);
  assert.deepEqual(next.map((clip) => clip.timelineStart), [0, 4, 10]);
  assert.equal(getTimelineDuration(next), 13);
  assert.equal(timelineTimeToSourceTime(next, 5), 7);
});

test("rejects trims that would leave a zero-length or tiny clip", () => {
  assert.throws(() => trimClipStartAtTime(sampleClip, 12), /at least 0.04/);
  assert.throws(() => trimClipEndAtTime(sampleClip, 2), /at least 0.04/);
});
