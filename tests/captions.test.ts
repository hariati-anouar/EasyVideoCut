import assert from "node:assert/strict";
import test from "node:test";
import {
  CAPTION_STYLE_PRESETS,
  collectCaptionSnapPoints,
  constrainCaptionMoveDelta,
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

test("provides Concat-inspired caption presets with stable unique IDs", () => {
  assert.ok(CAPTION_STYLE_PRESETS.length >= 9);
  assert.equal(new Set(CAPTION_STYLE_PRESETS.map((style) => style.id)).size, CAPTION_STYLE_PRESETS.length);

  for (const style of CAPTION_STYLE_PRESETS) {
    assert.ok(style.name.trim().length > 0);
    assert.ok(style.fontFamily.trim().length > 0);
    assert.ok(style.fontSize >= 8 && style.fontSize <= 160);
    assert.match(style.color, /^#[0-9a-f]{6}$/i);
    assert.match(style.backgroundColor, /^#[0-9a-f]{6}$/i);
    assert.match(style.outlineColor, /^#[0-9a-f]{6}$/i);
    assert.ok(style.backgroundOpacity >= 0 && style.backgroundOpacity <= 1);
    assert.ok(style.outlineWidth >= 0 && style.outlineWidth <= 12);
    assert.ok(style.positionY >= 5 && style.positionY <= 95);
    if (style.textCase !== undefined) assert.ok(["original", "upper"].includes(style.textCase));
  }

  for (const id of [
    "classic", "concat-box", "concat-flash", "concat-highlight",
    "concat-karaoke", "concat-pop", "concat-subtle",
  ]) {
    assert.ok(CAPTION_STYLE_PRESETS.some((style) => style.id === id), `missing style family: ${id}`);
  }
  assert.equal(CAPTION_STYLE_PRESETS.find((style) => style.id === "concat-flash")?.textCase, "upper");
  assert.equal(CAPTION_STYLE_PRESETS.find((style) => style.id === "concat-pop")?.textCase, "upper");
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

test("active captions preserve real timing gaps between neighboring segments", () => {
  const cues = [
    { id: "before", trackId: "captions", start: 1, end: 2.2, text: "Before", styleId: "classic" },
    { id: "after", trackId: "captions", start: 3.7, end: 5, text: "After", styleId: "classic" },
  ];
  assert.deepEqual(getActiveCaptionCues(cues, 2.5), []);
  assert.deepEqual(getActiveCaptionCues(cues, 3).map((cue) => cue.id), []);
  assert.deepEqual(getActiveCaptionCues(cues, 4).map((cue) => cue.id), ["after"]);
});


test("caption dragging stops at the nearest non-overlapping edge", () => {
  const cues = [
    { id: "moving", trackId: "captions", start: 4, end: 6, text: "Moving", styleId: "classic" },
    { id: "next", trackId: "captions", start: 7, end: 9, text: "Next", styleId: "classic" },
  ];
  assert.equal(constrainCaptionMoveDelta(cues, ["moving"], 2), 1);
  assert.equal(constrainCaptionMoveDelta(cues, ["moving"], -1), -1);
});

test("caption dragging allows a cue to move past another cue without overlap", () => {
  const cues = [
    { id: "moving", trackId: "captions", start: 0, end: 2, text: "Moving", styleId: "classic" },
    { id: "other", trackId: "captions", start: 3, end: 5, text: "Other", styleId: "classic" },
  ];
  assert.equal(constrainCaptionMoveDelta(cues, ["moving"], 6), 6);
});

test("caption collision checks respect the destination track", () => {
  const cues = [
    { id: "moving", trackId: "captions-a", start: 0, end: 2, text: "Moving", styleId: "classic" },
    { id: "other", trackId: "captions-b", start: 1, end: 4, text: "Other", styleId: "classic" },
  ];
  assert.equal(constrainCaptionMoveDelta(cues, ["moving"], 1, { moving: "captions-b" }), 4);
  assert.equal(constrainCaptionMoveDelta(cues, ["moving"], 1, { moving: "captions-a" }), 1);
});
