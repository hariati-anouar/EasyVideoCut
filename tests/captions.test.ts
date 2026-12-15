import assert from "node:assert/strict";
import test from "node:test";
import {
  CAPTION_STYLE_PRESETS,
  addCaptionGaps,
  collectCaptionSnapPoints,
  createCaptionCue,
  fromSrtTimestamp,
  getActiveCaptionCues,
  getCaptionStyle,
  parseSrt,
  serializeSrt,
  toSrtTimestamp,
} from "../src/core/captions.ts";

test("manual captions start at the playhead and receive the default style", () => {
  const cue = createCaptionCue("track-captions-1", 12.5, "Hello", "cue-1");
  assert.deepEqual(cue, {
    id: "cue-1",
    trackId: "track-captions-1",
    start: 12.5,
    end: 15.5,
    text: "Hello",
    styleId: "classic",
  });
});

test("caption style lookup falls back to the classic preset", () => {
  assert.equal(getCaptionStyle(CAPTION_STYLE_PRESETS, "missing").id, "classic");
  assert.equal(getCaptionStyle([], "missing").id, "classic");
});

test("active captions respect cue boundaries and hidden tracks", () => {
  const cues = [
    { id: "a", trackId: "one", start: 2, end: 4, text: "A", styleId: "classic" },
    { id: "b", trackId: "two", start: 3, end: 5, text: "B", styleId: "classic" },
  ];
  assert.deepEqual(getActiveCaptionCues(cues, 3).map((cue) => cue.id), ["a", "b"]);
  assert.deepEqual(getActiveCaptionCues(cues, 3, new Set(["one"])).map((cue) => cue.id), ["a"]);
  assert.deepEqual(getActiveCaptionCues(cues, 4).map((cue) => cue.id), ["b"]);
});

test("caption snapping keeps the playhead even when it matches the selected cue edge", () => {
  const cues = [
    { id: "selected", trackId: "text", start: 10, end: 13, text: "Selected", styleId: "classic" },
    { id: "other", trackId: "text", start: 18, end: 21, text: "Other", styleId: "classic" },
  ];
  assert.deepEqual(collectCaptionSnapPoints(cues, [2, 6], 10, "selected"), [10, 2, 6, 18, 21]);
  assert.deepEqual(collectCaptionSnapPoints(cues, [2, 6], 13, "selected"), [13, 2, 6, 18, 21]);
});

test("playhead snapping can target subtitle edges alongside media edges", () => {
  const cues = [
    { id: "selected", trackId: "text", start: 4, end: 7, text: "Selected", styleId: "classic" },
    { id: "other", trackId: "text", start: 9, end: 11, text: "Other", styleId: "classic" },
  ];
  assert.deepEqual(collectCaptionSnapPoints(cues, [1, 3], 5.5, "selected"), [5.5, 1, 3, 9, 11]);
});

test("SubRip timestamps round-trip milliseconds and long durations", () => {
  assert.equal(toSrtTimestamp(3661.234), "01:01:01,234");
  assert.equal(fromSrtTimestamp("01:01:01,234"), 3661.234);
  assert.equal(fromSrtTimestamp("00:01:02.5"), 62.5);
});

test("SubRip import and export keep multiline text and chronological order", () => {
  const input = [
    "2",
    "00:00:03,000 --> 00:00:05,250",
    "Second line",
    "",
    "1",
    "00:00:00,500 --> 00:00:02,000",
    "First line",
    "continued",
  ].join("\n");
  let next = 0;
  const cues = parseSrt(input, "track-captions-1", () => `cue-${++next}`);
  assert.deepEqual(cues.map((cue) => cue.text), ["First line\ncontinued", "Second line"]);
  assert.equal(cues[0].id, "cue-1");
  assert.equal(
    serializeSrt(cues),
    "1\n00:00:00,500 --> 00:00:02,000\nFirst line\ncontinued\n\n2\n00:00:03,000 --> 00:00:05,250\nSecond line\n",
  );
});

test("generated captions have a short visible pause without disturbing source starts", () => {
  const cues = [
    { id: "first", trackId: "captions-1", start: 1, end: 3, text: "First", styleId: "classic" },
    { id: "second", trackId: "captions-1", start: 3, end: 4.5, text: "Second", styleId: "classic" },
    { id: "third", trackId: "captions-2", start: 3, end: 4, text: "Other lane", styleId: "classic" },
  ];
  const spaced = addCaptionGaps(cues, 0.12);
  assert.equal(spaced[0].start, 1);
  assert.equal(spaced[0].end, 2.88);
  assert.equal(spaced[1].start, 3);
  assert.equal(spaced[1].end, 4.5);
  assert.equal(spaced[2].end, 4);
});
