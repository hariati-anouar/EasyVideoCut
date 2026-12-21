import assert from "node:assert/strict";
import test from "node:test";
import {
  findClipAtTimelineTime,
  getTimelineDuration,
  getTimelineCanvasDuration,
  timelinePixelsToTime,
  timelineDeltaPixelsToTime,
  timelineTimeToPixels,
  TIMELINE_PIXELS_PER_SECOND,
  MIN_TIMELINE_PIXELS_PER_SECOND,
  MAX_TIMELINE_PIXELS_PER_SECOND,
  moveClip,
  constrainTimelineMoveDelta,
  moveClipsTogether,
  moveClipsTogetherPreservingTracks,
  extractAudioFromClip,
  expandCompoundClipIds,
  compoundTimelineClips,
  uncompoundTimelineClips,
  getImageOverlayPositionPercent,
  snapImageOverlayOffsetToCenter,
  DEFAULT_IMAGE_OVERLAY,
  removeClip,
  reflowClips,
  sourceTimeToTimelineTime,
  splitClip,
  timelineTimeToSourceTime,
  trimClipEndAtTime,
  trimClipStartAtTime,
  trimTimelineSelectionAtTime,
  resizeSelectedClipsByDelta,
  setImageClipDuration,
  resizeClipStartAtTime,
  resizeClipEndAtTime,
  getClipDuration,
  getClipEnd,
  getClipAudioFadeGain,
  getClipKeyframedValue,
  upsertClipKeyframe,
  removeClipKeyframe,
  getClipPreviewPlayerKey,
  getAdjacentClipPair,
  getAdjacentClipPairAtTime,
  createTimelineTransition,
  isClipTransitionType,
  getClipTransitionPreviewState,
  getClipPreviewSourceTime,
  getTimelineTransitionPreviewState,
  getTimelineDipBlackHoldState,
  getTimelineTransitionSourceTime,
  getTimelineTransitionBlackOpacity,
  getTimelinePreviewLayerZIndex,
  isTransitionSourceExhausted,
  isClipAudibleAtTime,
  TRANSITION_PRELOAD_SECONDS,
  PREVIEW_CLIP_PRELOAD_SECONDS,
  isClipWithinPreviewPreloadWindow,
  normalizeTimelineTransitions,
  setClipTransition,
  removeClipTransition,
  normalizeClipTransitions,
  getTransitionBlackOpacity,
  DEFAULT_TRANSITION_DURATION_SECONDS,
  snapTimeToPoints,
  snapClipStartTime,
  type TimelineClip,
} from "../src/core/timeline.ts";

const sampleClip: TimelineClip = {
  id: "clip-1",
  mediaId: "media-1",
  trackId: "video-1",
  sourceStart: 2,
  sourceEnd: 12,
  timelineStart: 0,
};

test("keyframes interpolate values, can be toggled, and stay aligned through split and trim", () => {
  const clip = { ...sampleClip, sourceStart: 0, sourceEnd: 10, timelineStart: 0 };
  const withStart = upsertClipKeyframe(clip, "scale", 0, 1, "scale-start");
  const animated = upsertClipKeyframe(withStart, "scale", 10, 2, "scale-end");
  assert.equal(getClipKeyframedValue(animated, "scale", 0), 1);
  assert.equal(getClipKeyframedValue(animated, "scale", 5), 1.5);
  assert.equal(getClipKeyframedValue(animated, "scale", 10), 2);
  assert.equal(getClipKeyframedValue(animated, "opacity", 5, 0.6), 0.6);

  const eased = upsertClipKeyframe(
    upsertClipKeyframe(clip, "positionX", 0, 0, "x-start"),
    "positionX", 10, 100, "x-end", "ease-in",
  );
  assert.equal(getClipKeyframedValue(eased, "positionX", 5), 25);

  const removed = removeClipKeyframe(animated, "scale", 10);
  assert.equal(removed.keyframes?.length, 1);

  const keyed = upsertClipKeyframe(
    upsertClipKeyframe(clip, "volume", 0, 0, "volume-start"),
    "volume", 10, 200, "volume-end",
  );
  const split = splitClip(keyed, 5);
  assert.ok(split);
  const [left, right] = split;
  assert.equal(getClipKeyframedValue(left, "volume", 5), 100);
  assert.equal(getClipKeyframedValue(right, "volume", 0), 100);
  assert.equal(getClipKeyframedValue(right, "volume", 5), 200);

  const trimmedStart = trimClipStartAtTime(animated, 4);
  assert.equal(getClipKeyframedValue(trimmedStart, "scale", 0), 1.4);
  assert.equal(getClipKeyframedValue(trimmedStart, "scale", 6), 2);
  const trimmedEnd = trimClipEndAtTime(animated, 6);
  assert.equal(getClipKeyframedValue(trimmedEnd, "scale", 6), 1.6);
});

test("compound clips preserve their timeline layout and can be uncompounded", () => {
  const second = { ...sampleClip, id: "clip-2", trackId: "audio-1", timelineStart: 14 };
  const unrelated = { ...sampleClip, id: "clip-3", trackId: "video-1", timelineStart: 30 };
  const initial = [sampleClip, second, unrelated];

  const compounded = compoundTimelineClips(initial, ["clip-1", "clip-2"], "compound-1");
  assert.equal(compounded[0]?.compoundId, "compound-1");
  assert.equal(compounded[1]?.compoundId, "compound-1");
  assert.equal(compounded[2]?.compoundId, undefined);
  assert.deepEqual(expandCompoundClipIds(compounded, ["clip-2"]), ["clip-1", "clip-2"]);
  assert.equal(compounded[0]?.timelineStart, 0);
  assert.equal(compounded[1]?.timelineStart, 14);
  assert.equal(compounded[1]?.trackId, "audio-1");

  const separated = uncompoundTimelineClips(compounded, ["clip-1"]);
  assert.equal(separated[0]?.compoundId, undefined);
  assert.equal(separated[1]?.compoundId, undefined);
  assert.equal(separated[2]?.compoundId, undefined);
  assert.equal(separated[0]?.timelineStart, 0);
  assert.equal(separated[1]?.timelineStart, 14);
  assert.equal(separated[1]?.trackId, "audio-1");
});


test("creates a dip-to-black transition between two adjacent clips", () => {
  const first = { ...sampleClip, sourceStart: 0, sourceEnd: 4, timelineStart: 0 };
  const second = { ...sampleClip, id: "clip-2", sourceStart: 4, sourceEnd: 8, timelineStart: 4 };
  const pair = getAdjacentClipPair([first, second], ["clip-2", "clip-1"]);
  assert.deepEqual(pair?.map((clip) => clip.id), ["clip-1", "clip-2"]);

  const next = setClipTransition([first, second], "clip-1", "clip-2", "dip-black", DEFAULT_TRANSITION_DURATION_SECONDS);
  assert.deepEqual(next[0]?.transitionOut, {
    toClipId: "clip-2",
    type: "dip-black",
    durationSeconds: 0.6,
  });
  assert.equal(next[0]?.timelineStart, 0);
  assert.equal(next[1]?.timelineStart, 4);
  assert.equal(getTransitionBlackOpacity(next, 3.7), 0);
  assert.ok(Math.abs(getTransitionBlackOpacity(next, 3.85) - 0.5) < 0.000001);
  assert.equal(getTransitionBlackOpacity(next, 4), 1);
  assert.ok(Math.abs(getTransitionBlackOpacity(next, 4.15) - 0.5) < 0.000001);
  assert.equal(getTransitionBlackOpacity(next, 4.3), 0);
});

test("finds the nearest clip cut for a dragged transition preset", () => {
  const first = { ...sampleClip, sourceStart: 0, sourceEnd: 2, timelineStart: 0 };
  const second = { ...sampleClip, id: "clip-2", sourceStart: 2, sourceEnd: 5, timelineStart: 2 };
  const third = { ...sampleClip, id: "clip-3", sourceStart: 5, sourceEnd: 8, timelineStart: 5 };
  assert.deepEqual(
    getAdjacentClipPairAtTime([first, second, third], "video-1", 4.95, 0.2)?.map((clip) => clip.id),
    ["clip-2", "clip-3"],
  );
  assert.equal(getAdjacentClipPairAtTime([first, second], "video-1", 3, 0.2), null);
  assert.equal(getAdjacentClipPairAtTime([first, second], "other-track", 2, 0.2), null);
});

test("cross dissolve previews both clips with source handles and a smooth blend", () => {
  const first = { ...sampleClip, sourceStart: 1, sourceEnd: 4, timelineStart: 0 };
  const second = { ...sampleClip, id: "clip-2", sourceStart: 2, sourceEnd: 7, timelineStart: 3 };
  const next = setClipTransition([first, second], "clip-1", "clip-2", "cross-dissolve", 0.8);

  const outgoing = getClipTransitionPreviewState(next, "clip-1", 2.8);
  const incoming = getClipTransitionPreviewState(next, "clip-2", 3);
  assert.equal(outgoing?.role, "outgoing");
  assert.equal(incoming?.role, "incoming");
  assert.ok(Math.abs((outgoing?.progress ?? 0) - 0.25) < 0.000001);
  assert.ok(Math.abs((incoming?.progress ?? 0) - 0.5) < 0.000001);
  assert.ok(Math.abs(getClipPreviewSourceTime(next[0]!, next, 3.2, 10) - 4.2) < 0.000001);
  assert.ok(Math.abs(getClipPreviewSourceTime(next[0]!, next, 3.2, 0) - 4.2) < 0.000001);
  assert.ok(Math.abs(getClipPreviewSourceTime(next[1]!, next, 2.8, 10) - 1.8) < 0.000001);
  assert.ok(Math.abs(getClipPreviewSourceTime(next[1]!, next, 2.8, 2) - 1.8) < 0.000001);
  assert.equal(getTransitionBlackOpacity(next, 3), 0);
});

test("creates, moves, and trims an independent transition timeline item", () => {
  const first = { ...sampleClip, sourceStart: 0, sourceEnd: 3, timelineStart: 0 };
  const second = { ...sampleClip, id: "clip-2", sourceStart: 3, sourceEnd: 6, timelineStart: 3 };
  const third = { ...sampleClip, id: "clip-3", sourceStart: 6, sourceEnd: 9, timelineStart: 6 };
  const transition = createTimelineTransition([first, second], "cross-dissolve", 0.6, "transition-1");
  assert.deepEqual(transition, {
    id: "transition-1",
    type: "cross-dissolve",
    trackId: "video-1",
    fromClipId: "clip-1",
    toClipId: "clip-2",
    timelineStart: 2.7,
    durationSeconds: 0.6,
  });

  const moved = { ...transition, fromClipId: "clip-2", toClipId: "clip-3", timelineStart: 5.7 };
  assert.deepEqual(
    normalizeTimelineTransitions([moved], [first, second, third]),
    [{ ...moved, trackId: "video-1", timelineStart: 5.7 }],
  );
  const trimmed = { ...transition, durationSeconds: 1.2 };
  assert.ok(normalizeTimelineTransitions([trimmed], [first, second]).length === 1);
  assert.equal(normalizeTimelineTransitions([transition], [first, { ...second, timelineStart: 3.5 }, third]).length, 0);
  const blackTransition = { ...transition, type: "dip-black" as const };
  assert.equal(normalizeTimelineTransitions([blackTransition], [first, second])[0]?.type, "dip-black");
});

test("FFmpeg xfade presets are validated and preview both transition layers", () => {
  const first = { ...sampleClip, sourceStart: 0, sourceEnd: 3, timelineStart: 0 };
  const second = { ...sampleClip, id: "clip-2", sourceStart: 3, sourceEnd: 6, timelineStart: 3 };
  for (const type of ["wipe-left", "wipe-right", "wipe-up", "wipe-down", "slide-left", "slide-right", "slide-up", "slide-down", "circle-open", "zoom-in"] as const) {
    assert.equal(isClipTransitionType(type), true);
    const transition = createTimelineTransition([first, second], type, 0.8, "transition-" + type);
    const outgoing = getTimelineTransitionPreviewState([transition], first.id, transition.timelineStart + 0.2);
    const incoming = getTimelineTransitionPreviewState([transition], second.id, transition.timelineStart + 0.2);
    assert.equal(outgoing?.type, type);
    assert.equal(outgoing?.role, "outgoing");
    assert.equal(incoming?.type, type);
    assert.equal(incoming?.role, "incoming");
    assert.ok(Math.abs((incoming?.progress ?? 0) - 0.25) < 0.000001);
  }
  assert.equal(isClipTransitionType("missing-transition"), false);
});

test("Light Leak defaults warmth and exposes both transition preview layers", () => {
  const first = { ...sampleClip, sourceStart: 0, sourceEnd: 3, timelineStart: 0 };
  const second = { ...sampleClip, id: "clip-2", sourceStart: 3, sourceEnd: 6, timelineStart: 3 };
  const transition = createTimelineTransition([first, second], "light-leak", 1.2, "transition-light-leak");
  assert.equal(isClipTransitionType("light-leak"), true);
  assert.equal(transition.warmth, 70);
  const warmer = normalizeTimelineTransitions([{ ...transition, warmth: 92 }], [first, second]);
  assert.equal(warmer[0]?.warmth, 92);
  const outgoing = getTimelineTransitionPreviewState([transition], first.id, transition.timelineStart + 0.6);
  const incoming = getTimelineTransitionPreviewState([transition], second.id, transition.timelineStart + 0.6);
  assert.equal(outgoing?.type, "light-leak");
  assert.equal(incoming?.type, "light-leak");
  assert.equal(outgoing?.role, "outgoing");
  assert.equal(incoming?.role, "incoming");
  assert.ok(Math.abs((incoming?.progress ?? 0) - 0.5) < 0.000001);
});

test("Fade Through Black preloads incoming shot and holds both edit edges", () => {
  const first = { ...sampleClip, sourceStart: 0, sourceEnd: 3, timelineStart: 0 };
  const second = { ...sampleClip, id: "clip-2", sourceStart: 3, sourceEnd: 6, timelineStart: 3 };
  const transition = createTimelineTransition([first, second], "dip-black", 1.2, "transition-black");

  assert.equal(getTimelineDipBlackHoldState(second, [transition], 2.1), "incoming");
  assert.equal(getTimelineDipBlackHoldState(first, [transition], 2.1), null);
  assert.equal(getTimelineDipBlackHoldState(second, [transition], 3), null);
  assert.equal(getTimelineDipBlackHoldState(first, [transition], 3), "outgoing");
  assert.equal(getTimelineDipBlackHoldState(first, [transition], 3.3), "outgoing");
  assert.equal(getTimelineDipBlackHoldState(first, [transition], 3.7), null);
});

test("Fade Through Black preview visibly reaches full black at the cut", () => {
  const first = { ...sampleClip, sourceStart: 0, sourceEnd: 3, timelineStart: 0 };
  const second = { ...sampleClip, id: "clip-2", sourceStart: 3, sourceEnd: 6, timelineStart: 3 };
  const transition = createTimelineTransition([first, second], "dip-black", 1.2, "transition-black");

  assert.ok(Math.abs(getTimelineTransitionBlackOpacity([transition], 2.4) - 0) < 1e-9);
  assert.ok(Math.abs(getTimelineTransitionBlackOpacity([transition], 2.7) - 0.5) < 1e-9);
  assert.ok(Math.abs(getTimelineTransitionBlackOpacity([transition], 3.0) - 1) < 1e-9);
  assert.ok(Math.abs(getTimelineTransitionBlackOpacity([transition], 3.3) - 0.5) < 1e-9);
  assert.ok(Math.abs(getTimelineTransitionBlackOpacity([transition], 3.6) - 0) < 1e-9);
});

test("preview transition layers use valid integer z-index values without crossing track order", () => {
  const outgoing = getTimelinePreviewLayerZIndex(3, 1, false);
  const incoming = getTimelinePreviewLayerZIndex(3, 1, true);
  const higherTrack = getTimelinePreviewLayerZIndex(3, 0, false);
  const lowerTrackIncoming = getTimelinePreviewLayerZIndex(3, 2, true);

  assert.equal(Number.isInteger(outgoing), true);
  assert.equal(Number.isInteger(incoming), true);
  assert.equal(incoming, outgoing + 1);
  assert.ok(higherTrack > lowerTrackIncoming);
});

test("standalone transition preview identifies both shots through its own time range", () => {
  const first = { ...sampleClip, sourceStart: 0, sourceEnd: 3, timelineStart: 0 };
  const second = { ...sampleClip, id: "clip-2", sourceStart: 3, sourceEnd: 6, timelineStart: 3 };
  const transition = createTimelineTransition([first, second], "cross-dissolve", 0.8, "transition-1");
  const outgoing = getTimelineTransitionPreviewState([transition], "clip-1", 2.6);
  const incoming = getTimelineTransitionPreviewState([transition], "clip-2", 2.8);
  assert.equal(outgoing?.role, "outgoing");
  assert.equal(incoming?.role, "incoming");
  assert.ok(Math.abs((incoming?.progress ?? 0) - 0.25) < 0.000001);
  const preloaded = getTimelineTransitionPreviewState(
    [transition],
    "clip-2",
    transition.timelineStart - TRANSITION_PRELOAD_SECONDS / 2,
  );
  assert.equal(preloaded?.role, "incoming");
  assert.equal(preloaded?.progress, 0);
  const preRollTime = transition.timelineStart - TRANSITION_PRELOAD_SECONDS / 2;
  assert.ok(Math.abs(
    getTimelineTransitionSourceTime(second, [transition], preRollTime, 8)
      - (second.sourceStart + preRollTime - second.timelineStart),
  ) < 0.000001);
});

test("same-source split dissolve plays real, synchronized frames on both layers (no held frames)", () => {
  const first = { ...sampleClip, sourceStart: 0, sourceEnd: 5, timelineStart: 0 };
  const second = { ...sampleClip, id: "clip-2", sourceStart: 5, sourceEnd: 10, timelineStart: 5 };
  const transition = createTimelineTransition([first, second], "cross-dissolve", 1.2, "transition-1");
  const start = transition.timelineStart; // 4.4
  let previousIncoming = -Infinity;
  let previousOutgoing = -Infinity;
  for (let t = start - 0.3; t < start + transition.durationSeconds; t += 1 / 30) {
    const incoming = getTimelineTransitionSourceTime(second, [transition], t, 10);
    const outgoing = getTimelineTransitionSourceTime(first, [transition], t, 10);
    // Both layers show the true source instant of this timeline time.
    assert.ok(Math.abs(incoming - (5 + t - 5)) < 1e-9, `incoming at ${t}`);
    assert.ok(Math.abs(outgoing - t) < 1e-9, `outgoing at ${t}`);
    // Strictly advancing: no frozen or repeated frames, no backwards jumps.
    assert.ok(incoming > previousIncoming);
    assert.ok(outgoing > previousOutgoing);
    previousIncoming = incoming;
    previousOutgoing = outgoing;
    // Same footage on both layers at every instant, so a seamless cut stays seamless.
    assert.ok(Math.abs(incoming - outgoing) < 1e-9);
    assert.equal(isTransitionSourceExhausted(first, [transition], t, 10), false);
    assert.equal(isTransitionSourceExhausted(second, [transition], t, 10), false);
  }
});

test("transition between different sources also advances both layers through real handles", () => {
  const first = { ...sampleClip, mediaId: "media-a", sourceStart: 2, sourceEnd: 6, timelineStart: 0 };
  const second = { ...sampleClip, id: "clip-2", mediaId: "media-b", sourceStart: 3, sourceEnd: 7, timelineStart: 4 };
  const transition = createTimelineTransition([first, second], "cross-dissolve", 1, "transition-1");
  // Outgoing keeps playing 0.5s past its trimmed end; incoming started 0.5s before its trimmed start.
  assert.ok(Math.abs(getTimelineTransitionSourceTime(first, [transition], 4.4, 20) - 6.4) < 1e-9);
  assert.ok(Math.abs(getTimelineTransitionSourceTime(second, [transition], 3.6, 20) - 2.6) < 1e-9);
  assert.equal(isTransitionSourceExhausted(first, [transition], 4.4, 20), false);
  assert.equal(isTransitionSourceExhausted(second, [transition], 3.6, 20), false);
});

test("a layer without source handle is reported as exhausted so the player never restarts", () => {
  // Outgoing clip already ends at the end of the media file: nothing to play past the cut.
  const first = { ...sampleClip, mediaId: "media-a", sourceStart: 0, sourceEnd: 5, timelineStart: 0 };
  const second = { ...sampleClip, id: "clip-2", mediaId: "media-b", sourceStart: 0, sourceEnd: 4, timelineStart: 5 };
  const transition = createTimelineTransition([first, second], "cross-dissolve", 1, "transition-1");
  assert.equal(isTransitionSourceExhausted(first, [transition], 4.6, 5), false);
  assert.equal(isTransitionSourceExhausted(first, [transition], 5.2, 5), true);
  assert.ok(getTimelineTransitionSourceTime(first, [transition], 5.2, 5) <= 5 - 0.001 + 1e-9);
  // Incoming starts at media start: it rests on frame 0 until the timeline reaches the real range.
  assert.equal(isTransitionSourceExhausted(second, [transition], 4.8, 10), true);
  assert.equal(getTimelineTransitionSourceTime(second, [transition], 4.8, 10), 0);
  assert.equal(isTransitionSourceExhausted(second, [transition], 5.1, 10), false);
  // Outside any transition window nothing is exhausted.
  assert.equal(isTransitionSourceExhausted(first, [transition], 2, 5), false);
});

test("only the clip that is really on the timeline is audible during a transition", () => {
  const first = { ...sampleClip, sourceStart: 0, sourceEnd: 5, timelineStart: 0 };
  const second = { ...sampleClip, id: "clip-2", sourceStart: 5, sourceEnd: 10, timelineStart: 5 };
  // Before the cut: outgoing sounds, the pre-rolled incoming layer is silent.
  assert.equal(isClipAudibleAtTime(first, 4.7), true);
  assert.equal(isClipAudibleAtTime(second, 4.7), false);
  // After the cut: incoming sounds, the outgoing layer kept for the dissolve is silent.
  assert.equal(isClipAudibleAtTime(first, 5.2), false);
  assert.equal(isClipAudibleAtTime(second, 5.2), true);
  // Exactly one voice at every instant across the whole dissolve.
  for (let t = 4.4; t < 5.6; t += 0.01) {
    assert.equal([first, second].filter((clip) => isClipAudibleAtTime(clip, t)).length, 1, `t=${t}`);
  }
});

test("only allows transitions between immediate neighbors on the same track", () => {
  const first = { ...sampleClip, sourceStart: 0, sourceEnd: 2, timelineStart: 0 };
  const middle = { ...sampleClip, id: "clip-2", sourceStart: 0, sourceEnd: 2, timelineStart: 2, trackId: "video-1" };
  const last = { ...sampleClip, id: "clip-3", sourceStart: 0, sourceEnd: 2, timelineStart: 4, trackId: "video-1" };
  const otherTrack = { ...last, id: "clip-4", trackId: "video-2" };
  assert.equal(getAdjacentClipPair([first, middle, last], ["clip-1", "clip-3"]), null);
  assert.equal(getAdjacentClipPair([first, otherTrack], ["clip-1", "clip-4"]), null);
  assert.equal(getAdjacentClipPair([first, { ...middle, timelineStart: 2.1 }], ["clip-1", "clip-2"]), null);
  assert.throws(() => setClipTransition([first, middle, last], "clip-1", "clip-3", "dip-black", 0.6), /adjacent clips/);
});

test("removes transitions when neighboring clips are moved apart or deleted", () => {
  const first = {
    ...sampleClip,
    sourceStart: 0,
    sourceEnd: 2,
    timelineStart: 0,
    transitionOut: { toClipId: "clip-2", type: "dip-black" as const, durationSeconds: 0.6 },
  };
  const second = { ...sampleClip, id: "clip-2", sourceStart: 0, sourceEnd: 2, timelineStart: 2 };
  assert.equal(normalizeClipTransitions([first, { ...second, timelineStart: 3 }])[0]?.transitionOut, undefined);
  assert.equal(normalizeClipTransitions([first])[0]?.transitionOut, undefined);
  assert.equal(removeClipTransition([first, second], "clip-1")[0]?.transitionOut, undefined);
});

test("prevents incoming and outgoing transitions from overlapping inside a short middle clip", () => {
  const first = { ...sampleClip, sourceStart: 0, sourceEnd: 2, timelineStart: 0 };
  const middle = { ...sampleClip, id: "clip-2", sourceStart: 0, sourceEnd: 0.5, timelineStart: 2 };
  const last = { ...sampleClip, id: "clip-3", sourceStart: 0, sourceEnd: 2, timelineStart: 2.5 };
  const incoming = setClipTransition([first, middle, last], "clip-1", "clip-2", "dip-black", 0.6);
  assert.throws(
    () => setClipTransition(incoming, "clip-2", "clip-3", "dip-black", 0.6),
    /overlap inside this clip/,
  );
});

test("splits a clip into two matching source ranges", () => {
  const result = splitClip(sampleClip, 4);
  assert.ok(result);
  assert.equal(result[0].sourceStart, 2);
  assert.equal(result[0].sourceEnd, 6);
  assert.equal(result[1].sourceStart, 6);
  assert.equal(result[1].sourceEnd, 12);
  assert.equal(result[1].timelineStart, 4);
  assert.equal(result[0].trackId, "video-1");
});

test("preloads an upcoming clip shortly before its timeline start", () => {
  const upcoming = { ...sampleClip, timelineStart: 8 };
  assert.equal(PREVIEW_CLIP_PRELOAD_SECONDS, 1.5);
  assert.equal(isClipWithinPreviewPreloadWindow(upcoming, 6.5), true);
  assert.equal(isClipWithinPreviewPreloadWindow(upcoming, 7.25), true);
  assert.equal(isClipWithinPreviewPreloadWindow(upcoming, 6.49), false);
  assert.equal(isClipWithinPreviewPreloadWindow(upcoming, 8), false);
  assert.equal(isClipWithinPreviewPreloadWindow(upcoming, 9), false);
});

test("reuses the same preview player for both sides of a split", () => {
  const originalKey = getClipPreviewPlayerKey(sampleClip, [sampleClip]);
  const split = splitClip(sampleClip, 4);
  assert.ok(split);

  assert.equal(getClipPreviewPlayerKey(split[0], split), originalKey);
  assert.equal(getClipPreviewPlayerKey(split[1], split), originalKey);
});

test("keeps preview players separate across source gaps and transitions", () => {
  const split = splitClip(sampleClip, 4);
  assert.ok(split);
  const [first, second] = split;

  const sourceGapSecond = { ...second, sourceStart: second.sourceStart + 1 };
  assert.notEqual(
    getClipPreviewPlayerKey(first, [first, sourceGapSecond]),
    getClipPreviewPlayerKey(sourceGapSecond, [first, sourceGapSecond]),
  );

  const transition = {
    id: "transition-1",
    type: "cross-dissolve" as const,
    trackId: "video-1",
    fromClipId: first.id,
    toClipId: second.id,
    timelineStart: 3.7,
    durationSeconds: 0.6,
  };
  assert.notEqual(
    getClipPreviewPlayerKey(first, split, [transition]),
    getClipPreviewPlayerKey(second, split, [transition]),
  );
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
  assert.equal(startTrimmed.timelineStart, 3);
  assert.equal(endTrimmed.sourceStart, 2);
  assert.equal(endTrimmed.sourceEnd, 10);
});

test("reflows clips independently on each track after deleting a segment", () => {
  const clips = reflowClips([
    sampleClip,
    { ...sampleClip, id: "clip-2", sourceStart: 12, sourceEnd: 15 },
    { ...sampleClip, id: "clip-3", trackId: "overlay-1", sourceStart: 20, sourceEnd: 22 },
  ]);
  const next = removeClip(clips, "clip-2");
  assert.deepEqual(next.map((clip) => clip.timelineStart), [0, 0]);
  assert.deepEqual(next.map((clip) => clip.trackId), ["video-1", "overlay-1"]);
  assert.equal(getTimelineDuration(next), 10);
});

test("maps playhead time between timeline and source on a selected track", () => {
  const clips = reflowClips([
    { ...sampleClip, sourceStart: 2, sourceEnd: 5 },
    { ...sampleClip, id: "clip-2", sourceStart: 9, sourceEnd: 12 },
  ]);
  assert.equal(timelineTimeToSourceTime(clips, 4, "video-1"), 10);
  assert.equal(sourceTimeToTimelineTime(clips, 10, "media-1"), 4);
  assert.equal(findClipAtTimelineTime(clips, 3, "video-1")?.id, "clip-2");
});

test("returns null for a playhead in an empty timeline", () => {
  assert.equal(timelineTimeToSourceTime([], 1), null);
});

test("moving a clip to an occupied track stops after the existing clip", () => {
  const overlay: TimelineClip = { ...sampleClip, id: "overlay", trackId: "overlay-1", timelineStart: 2 };
  const moved = moveClip([sampleClip, overlay], "clip-1", "overlay-1", 5);
  assert.equal(moved[0].trackId, "overlay-1");
  assert.equal(moved[0].timelineStart, getClipEnd(overlay));
  assert.equal(moved[1].timelineStart, 2);
});

test("extracts a video clip's audio onto an aligned independent audio clip", () => {
  const clips = extractAudioFromClip([sampleClip], "clip-1", "audio-1", "extracted-audio");

  assert.equal(clips.length, 2);
  assert.equal(clips[0].audioEnabled, false);
  assert.equal(clips[1].id, "extracted-audio");
  assert.equal(clips[1].mediaId, sampleClip.mediaId);
  assert.equal(clips[1].trackId, "audio-1");
  assert.equal(clips[1].sourceStart, sampleClip.sourceStart);
  assert.equal(clips[1].sourceEnd, sampleClip.sourceEnd);
  assert.equal(clips[1].timelineStart, sampleClip.timelineStart);
  assert.equal(clips[1].audioEnabled, true);
  assert.equal(clips[1].crop, undefined);
  assert.equal(clips[1].overlay, undefined);
});

test("does not extract the same clip audio twice", () => {
  const separated = [{ ...sampleClip, audioEnabled: false }];
  assert.throws(
    () => extractAudioFromClip(separated, "clip-1", "audio-1", "audio-2"),
    /already been separated/,
  );
});

test("split keeps following segments aligned and preserves duration", () => {
  const clips = reflowClips([
    sampleClip,
    { ...sampleClip, id: "clip-next", sourceStart: 20, sourceEnd: 23 },
  ]);
  const split = splitClip(clips[0], 4);
  assert.ok(split);
  const next = reflowClips([split[0], split[1], clips[1]]);
  assert.deepEqual(next.map((clip) => clip.timelineStart), [0, 4, 10]);
  assert.equal(getTimelineDuration(next), 13);
  assert.equal(timelineTimeToSourceTime(next, 5, "video-1"), 7);
});

test("rejects trims that would leave a zero-length or tiny clip", () => {
  assert.throws(() => trimClipStartAtTime(sampleClip, 12), /at least 0.04/);
  assert.throws(() => trimClipEndAtTime(sampleClip, 0), /at least 0.04/);
});


test("timeline canvas reserves empty space after the final clip", () => {
  assert.equal(getTimelineCanvasDuration([]), 30);
  assert.equal(getTimelineCanvasDuration([sampleClip]), 40);
});

test("timeline pixel mapping uses a stable pixels-per-second scale", () => {
  assert.equal(timelineTimeToPixels(5), 5 * TIMELINE_PIXELS_PER_SECOND);
  assert.equal(timelinePixelsToTime(TIMELINE_PIXELS_PER_SECOND * 5), 5);
  assert.equal(timelinePixelsToTime(-20), 0);
  assert.equal(timelineDeltaPixelsToTime(-40), -8);
  assert.equal(timelineDeltaPixelsToTime(40, 16), 2.5);
  assert.equal(timelinePixelsToTime(320, 16), 20);
  assert.equal(timelineTimeToPixels(20, 16), 320);
  assert.equal(MIN_TIMELINE_PIXELS_PER_SECOND, 2);
  assert.equal(MAX_TIMELINE_PIXELS_PER_SECOND, 32);
});


test("can move a split segment into a gap between other segments", () => {
  const left = { ...sampleClip, id: "left", sourceStart: 0, sourceEnd: 3, timelineStart: 0 };
  const middle = { ...sampleClip, id: "middle", sourceStart: 3, sourceEnd: 5, timelineStart: 3 };
  const right = { ...sampleClip, id: "right", sourceStart: 5, sourceEnd: 8, timelineStart: 8 };
  const moved = moveClip([left, middle, right], "middle", "video-1", 5);
  assert.deepEqual(
    moved.map((clip) => ({ id: clip.id, start: clip.timelineStart })),
    [{ id: "left", start: 0 }, { id: "middle", start: 5 }, { id: "right", start: 8 }],
  );
  assert.equal(getTimelineDuration(moved), 11);
});


test("dropping onto an occupied section does not silently shift the other segments", () => {
  const moving: TimelineClip = {
    ...sampleClip,
    id: "inserted",
    trackId: "audio-1",
    sourceStart: 0,
    sourceEnd: 2,
    timelineStart: 0,
  };
  const first: TimelineClip = {
    ...sampleClip,
    id: "first",
    sourceStart: 0,
    sourceEnd: 3,
    timelineStart: 0,
  };
  const second: TimelineClip = {
    ...sampleClip,
    id: "second",
    sourceStart: 3,
    sourceEnd: 6,
    timelineStart: 3,
  };
  const third: TimelineClip = {
    ...sampleClip,
    id: "third",
    sourceStart: 6,
    sourceEnd: 9,
    timelineStart: 6,
  };

  const inserted = moveClip([moving, first, second, third], "inserted", "video-1", 2);
  assert.deepEqual(
    inserted.map((clip) => ({ id: clip.id, start: clip.timelineStart })),
    [{ id: "inserted", start: 9 }, { id: "first", start: 0 }, { id: "second", start: 3 }, { id: "third", start: 6 }],
  );
  // The clip is dropped after the occupied section instead of overlapping it.
});

test("moves a selected clip group together without pushing destination clips", () => {
  const first = { ...sampleClip, id: "group-first", trackId: "video-1", sourceStart: 0, sourceEnd: 2, timelineStart: 0 };
  const second = { ...sampleClip, id: "group-second", trackId: "video-1", sourceStart: 2, sourceEnd: 4, timelineStart: 3 };
  const obstacle = { ...sampleClip, id: "destination", trackId: "overlay-1", sourceStart: 0, sourceEnd: 2, timelineStart: 8 };
  const moved = moveClipsTogether([first, second, obstacle], [first.id, second.id], "overlay-1", 6);
  const byId = new Map(moved.map((clip) => [clip.id, clip]));
  assert.equal(byId.get(first.id)?.trackId, "overlay-1");
  assert.equal(byId.get(first.id)?.timelineStart, 3);
  assert.equal(byId.get(second.id)?.timelineStart, 6);
  assert.equal(byId.get(obstacle.id)?.timelineStart, 8);
});

test("moving a selection across tracks preserves each clip's original lane", () => {
  const video = { ...sampleClip, id: "selected-video", trackId: "video-1", sourceStart: 0, sourceEnd: 2, timelineStart: 1 };
  const audio = { ...sampleClip, id: "selected-audio", trackId: "audio-1", sourceStart: 0, sourceEnd: 3, timelineStart: 4 };
  const obstacle = { ...sampleClip, id: "audio-obstacle", trackId: "audio-1", sourceStart: 3, sourceEnd: 5, timelineStart: 12 };
  const moved = moveClipsTogetherPreservingTracks([video, audio, obstacle], [video.id, audio.id], 2);
  const byId = new Map(moved.map((clip) => [clip.id, clip]));

  assert.equal(byId.get(video.id)?.trackId, "video-1");
  assert.equal(byId.get(audio.id)?.trackId, "audio-1");
  assert.equal(byId.get(video.id)?.timelineStart, 3);
  assert.equal(byId.get(audio.id)?.timelineStart, 6);
  assert.equal(byId.get(obstacle.id)?.timelineStart, 12);
});

test("moving a split image segment keeps the exact drop position", () => {
  const first = { ...sampleClip, id: "image-first", trackId: "overlay-1", sourceStart: 0, sourceEnd: 2, timelineStart: 0 };
  const second = { ...sampleClip, id: "image-second", trackId: "overlay-1", sourceStart: 2, sourceEnd: 5, timelineStart: 2 };
  const moved = moveClip([first, second], second.id, "overlay-1", 7.25);
  assert.equal(moved[0].timelineStart, 0);
  assert.equal(moved[1].timelineStart, 7.25);
});

test("group movement does not push unrelated clips on its original lanes", () => {
  const moving = { ...sampleClip, id: "moving", trackId: "video-1", sourceStart: 0, sourceEnd: 2, timelineStart: 1 };
  const obstacle = { ...sampleClip, id: "obstacle", trackId: "video-1", sourceStart: 0, sourceEnd: 3, timelineStart: 4 };
  const moved = moveClipsTogetherPreservingTracks([moving, obstacle], [moving.id], 5);
  assert.equal(moved[0].timelineStart, 2);
  assert.equal(moved[1].timelineStart, 4);
});

test("moving a clip group left clamps at zero and preserves its relative timing", () => {
  const first = { ...sampleClip, id: "left-first", sourceStart: 0, sourceEnd: 2, timelineStart: 4 };
  const second = { ...sampleClip, id: "left-second", sourceStart: 0, sourceEnd: 3, timelineStart: 7 };
  const moved = moveClipsTogether([first, second], [first.id, second.id], "video-1", -20);
  assert.deepEqual(moved.map((clip) => clip.timelineStart), [0, 3]);
});

test("reflow keeps the visible order of clips after moving a segment into the middle", () => {
  const moving = { ...sampleClip, id: "moving", sourceStart: 0, sourceEnd: 2, trackId: "video-1", timelineStart: 3 };
  const first = { ...sampleClip, id: "first", sourceStart: 0, sourceEnd: 3, trackId: "video-1", timelineStart: 0 };
  const second = { ...sampleClip, id: "second", sourceStart: 3, sourceEnd: 6, trackId: "video-1", timelineStart: 5 };
  const reflowed = reflowClips([moving, first, second]);
  assert.deepEqual(reflowed.map((clip) => ({ id: clip.id, start: clip.timelineStart })), [
    { id: "moving", start: 3 },
    { id: "first", start: 0 },
    { id: "second", start: 5 },
  ]);
});

test("extends or shortens a still image clip without depending on source media duration", () => {
  const image: TimelineClip = {
    id: "image-clip",
    mediaId: "image-source",
    trackId: "overlay-1",
    sourceStart: 0,
    sourceEnd: 5,
    timelineStart: 12,
  };
  const extended = setImageClipDuration(image, 42.5);
  assert.equal(extended.sourceEnd, 42.5);
  assert.equal(getClipDuration(extended), 42.5);
  assert.equal(getClipEnd(extended), 54.5);
  const shortened = setImageClipDuration(extended, 2);
  assert.equal(getClipDuration(shortened), 2);
  assert.throws(() => setImageClipDuration(image, 0), /at least 0.04/);
});

test("resizes the left and right edges of video, audio, and still-image clips", () => {
  const video: TimelineClip = {
    id: "video", mediaId: "source-video", trackId: "video-1",
    sourceStart: 4, sourceEnd: 14, timelineStart: 20,
  };
  const leftVideo = resizeClipStartAtTime(video, 23);
  assert.equal(leftVideo.timelineStart, 23);
  assert.equal(leftVideo.sourceStart, 7);
  assert.equal(getClipEnd(leftVideo), 30);
  const rightVideo = resizeClipEndAtTime(video, 32, 40);
  assert.equal(rightVideo.sourceEnd, 16);
  assert.equal(getClipDuration(rightVideo), 12);
  assert.throws(() => resizeClipEndAtTime(video, 40, 14), /source media/);
  assert.throws(() => resizeClipStartAtTime(video, 10), /source media/);

  const audio: TimelineClip = { ...video, id: "audio", trackId: "audio-1" };
  assert.equal(resizeClipStartAtTime(audio, 22).sourceStart, 6);
  assert.equal(resizeClipEndAtTime(audio, 31, 40).sourceEnd, 15);

  const image: TimelineClip = {
    id: "image", mediaId: "source-image", trackId: "overlay-1",
    sourceStart: 0, sourceEnd: 5, timelineStart: 20,
  };
  const extendedLeft = resizeClipStartAtTime(image, 17, true);
  assert.equal(extendedLeft.timelineStart, 17);
  assert.equal(extendedLeft.sourceStart, 0);
  assert.equal(getClipDuration(extendedLeft), 8);
  assert.equal(getClipEnd(extendedLeft), 25);
  const shortenedLeft = resizeClipStartAtTime(image, 22, true);
  assert.equal(shortenedLeft.timelineStart, 22);
  assert.equal(getClipDuration(shortenedLeft), 3);
  const extendedRight = resizeClipEndAtTime(image, 35);
  assert.equal(getClipDuration(extendedRight), 15);
  assert.throws(() => resizeClipStartAtTime(image, 25, true), /at least 0.04/);
  assert.throws(() => resizeClipEndAtTime(image, 20), /at least 0.04/);
});


test("snaps the playhead to the nearest clip edge only within the magnetic range", () => {
  assert.equal(snapTimeToPoints(5.08, [2, 5, 7], 0.1), 5);
  assert.equal(snapTimeToPoints(5.2, [2, 5, 7], 0.1), 5.2);
  assert.equal(snapTimeToPoints(4.94, [5, 4.96], 0.1), 4.96);
});

test("snaps either edge of a moving clip to other track and media boundaries or the playhead", () => {
  const moving: TimelineClip = {
    id: "moving", mediaId: "video", trackId: "video-1",
    sourceStart: 0, sourceEnd: 5, timelineStart: 20,
  };
  const image: TimelineClip = {
    id: "image", mediaId: "still", trackId: "overlay-1",
    sourceStart: 0, sourceEnd: 4, timelineStart: 10,
  };
  const audio: TimelineClip = {
    id: "audio", mediaId: "sound", trackId: "audio-1",
    sourceStart: 0, sourceEnd: 3, timelineStart: 30,
  };

  // Leading edge snaps to the image's end at 14.
  assert.equal(snapClipStartTime(13.9, 5, [moving, image, audio], "moving", [], 0.15), 14);
  // Trailing edge snaps to the audio's start at 30 (30 - 5 = 25).
  assert.equal(snapClipStartTime(25.1, 5, [moving, image, audio], "moving", [], 0.15), 25);
  // Either clip edge can snap to the playhead, even when there are no other clips nearby.
  assert.equal(snapClipStartTime(40.1, 5, [moving], "moving", [45], 0.15), 40);
});


test("group snapping ignores the other clips in the same selection", () => {
  const primary: TimelineClip = {
    id: "primary", mediaId: "video", trackId: "video-1",
    sourceStart: 0, sourceEnd: 2, timelineStart: 0,
  };
  const selectedPeer: TimelineClip = {
    id: "selected-peer", mediaId: "video", trackId: "video-1",
    sourceStart: 2, sourceEnd: 4, timelineStart: 10,
  };
  const external: TimelineClip = {
    id: "external", mediaId: "video", trackId: "video-1",
    sourceStart: 4, sourceEnd: 6, timelineStart: 20,
  };
  assert.equal(
    snapClipStartTime(9.95, 2, [primary, selectedPeer, external], [primary.id, selectedPeer.id], [], 0.1),
    9.95,
  );
});

test("deleting a clip preserves the timeline positions and gaps of later clips", () => {
  const first: TimelineClip = {
    id: "first", mediaId: "media-a", trackId: "video-1",
    sourceStart: 0, sourceEnd: 3, timelineStart: 0,
  };
  const deleted: TimelineClip = {
    id: "deleted", mediaId: "media-b", trackId: "video-1",
    sourceStart: 0, sourceEnd: 2, timelineStart: 3,
  };
  const later: TimelineClip = {
    id: "later", mediaId: "media-c", trackId: "video-1",
    sourceStart: 0, sourceEnd: 4, timelineStart: 5,
  };

  const remaining = removeClip([first, deleted, later], "deleted");
  assert.deepEqual(
    remaining.map((clip) => ({ id: clip.id, timelineStart: clip.timelineStart })),
    [{ id: "first", timelineStart: 0 }, { id: "later", timelineStart: 5 }],
  );
  assert.equal(getTimelineDuration(remaining), 9);
});

test("image overlays can move beyond the canvas without changing their legacy placement", () => {
  assert.deepEqual(
    getImageOverlayPositionPercent({ ...DEFAULT_IMAGE_OVERLAY, offsetX: -80, offsetY: 125 }),
    { left: -47.5, top: 157.5 },
  );
});

test("image overlay center snapping adjusts free offsets on each axis", () => {
  assert.equal(snapImageOverlayOffsetToCenter(DEFAULT_IMAGE_OVERLAY, "x", -1, 1000, 12), 0);
  assert.equal(snapImageOverlayOffsetToCenter(DEFAULT_IMAGE_OVERLAY, "y", -10, 1000, 12), null);
});


test("trims every selected clip and subtitle at the playhead together", () => {
  const video: TimelineClip = {
    ...sampleClip,
    id: "selected-video",
    sourceStart: 10,
    sourceEnd: 20,
    timelineStart: 0,
  };
  const image: TimelineClip = {
    ...sampleClip,
    id: "selected-image",
    trackId: "image-1",
    sourceStart: 0,
    sourceEnd: 5,
    timelineStart: 2,
  };
  const unrelated: TimelineClip = {
    ...sampleClip,
    id: "unrelated-audio",
    trackId: "audio-1",
    sourceStart: 0,
    sourceEnd: 8,
    timelineStart: 1,
  };
  const subtitle = {
    id: "selected-subtitle",
    trackId: "caption-1",
    start: 1,
    end: 9,
    text: "Selected caption",
    styleId: "classic",
  };

  const result = trimTimelineSelectionAtTime(
    [video, image, unrelated],
    [subtitle],
    [video.id, image.id],
    [subtitle.id],
    4,
    "start",
  );
  const clipsById = new Map(result.clips.map((clip) => [clip.id, clip]));

  assert.equal(clipsById.get(video.id)?.timelineStart, 4);
  assert.equal(clipsById.get(video.id)?.sourceStart, 14);
  assert.equal(clipsById.get(image.id)?.timelineStart, 4);
  assert.equal(clipsById.get(image.id)?.sourceStart, 2);
  assert.deepEqual(clipsById.get(unrelated.id), unrelated);
  assert.equal(result.captions[0].start, 4);
  assert.deepEqual(result.trimmedClipIds, [video.id, image.id]);
  assert.deepEqual(result.trimmedCaptionIds, [subtitle.id]);
});

test("trims the end of selected clips and subtitles together", () => {
  const video: TimelineClip = {
    ...sampleClip,
    id: "end-video",
    sourceStart: 5,
    sourceEnd: 15,
    timelineStart: 0,
  };
  const audio: TimelineClip = {
    ...sampleClip,
    id: "end-audio",
    trackId: "audio-1",
    sourceStart: 2,
    sourceEnd: 10,
    timelineStart: 1,
  };
  const subtitle = {
    id: "end-subtitle",
    trackId: "caption-1",
    start: 1,
    end: 9,
    text: "End caption",
    styleId: "classic",
  };

  const result = trimTimelineSelectionAtTime(
    [video, audio],
    [subtitle],
    [video.id, audio.id],
    [subtitle.id],
    6,
    "end",
  );
  const clipsById = new Map(result.clips.map((clip) => [clip.id, clip]));

  assert.equal(clipsById.get(video.id)?.sourceEnd, 11);
  assert.equal(clipsById.get(audio.id)?.sourceEnd, 7);
  assert.equal(result.captions[0].end, 6);
  assert.equal(result.trimmedClipIds.length, 2);
  assert.equal(result.trimmedCaptionIds.length, 1);
});

test("group trim leaves selected items unchanged when the playhead is outside them", () => {
  const clip: TimelineClip = {
    ...sampleClip,
    id: "out-of-range-clip",
    timelineStart: 0,
    sourceStart: 0,
    sourceEnd: 10,
  };
  const subtitle = {
    id: "out-of-range-subtitle",
    trackId: "caption-1",
    start: 1,
    end: 5,
    text: "Do not shorten this caption",
    styleId: "classic",
  };

  const result = trimTimelineSelectionAtTime(
    [clip],
    [subtitle],
    [clip.id],
    [subtitle.id],
    12,
    "end",
  );

  assert.deepEqual(result.clips[0], clip);
  assert.deepEqual(result.captions[0], subtitle);
  assert.deepEqual(result.trimmedClipIds, []);
  assert.deepEqual(result.trimmedCaptionIds, []);
});


test("resizes selected clips on different tracks by the same start-edge delta", () => {
  const video: TimelineClip = {
    ...sampleClip,
    id: "group-video",
    sourceStart: 3,
    sourceEnd: 13,
    timelineStart: 1,
  };
  const image: TimelineClip = {
    ...sampleClip,
    id: "group-image",
    trackId: "image-1",
    sourceStart: 0,
    sourceEnd: 5,
    timelineStart: 2,
  };
  const unrelated: TimelineClip = {
    ...sampleClip,
    id: "unrelated",
    trackId: "audio-1",
    sourceStart: 0,
    sourceEnd: 8,
    timelineStart: 0,
  };

  const result = resizeSelectedClipsByDelta(
    [video, image, unrelated],
    [video.id, image.id],
    1,
    "start",
    {
      [video.id]: { maxSourceEnd: 20 },
      [image.id]: { isStillImage: true },
    },
  );
  const clipsById = new Map(result.map((clip) => [clip.id, clip]));

  assert.equal(clipsById.get(video.id)?.timelineStart, 2);
  assert.equal(clipsById.get(video.id)?.sourceStart, 4);
  assert.equal(clipsById.get(video.id)?.sourceEnd, 13);
  assert.equal(clipsById.get(image.id)?.timelineStart, 3);
  assert.equal(clipsById.get(image.id)?.sourceEnd, 4);
  assert.deepEqual(clipsById.get(unrelated.id), unrelated);
});

test("resizes selected clips on different tracks by the same end-edge delta", () => {
  const video: TimelineClip = {
    ...sampleClip,
    id: "group-end-video",
    sourceStart: 2,
    sourceEnd: 8,
    timelineStart: 1,
  };
  const image: TimelineClip = {
    ...sampleClip,
    id: "group-end-image",
    trackId: "image-1",
    sourceStart: 0,
    sourceEnd: 5,
    timelineStart: 3,
  };

  const result = resizeSelectedClipsByDelta(
    [video, image],
    [video.id, image.id],
    2,
    "end",
    {
      [video.id]: { maxSourceEnd: 12 },
      [image.id]: { isStillImage: true },
    },
  );
  const clipsById = new Map(result.map((clip) => [clip.id, clip]));

  assert.equal(clipsById.get(video.id)?.sourceEnd, 10);
  assert.equal(clipsById.get(image.id)?.sourceEnd, 7);
  assert.equal(getClipEnd(clipsById.get(video.id)!), 9);
  assert.equal(getClipEnd(clipsById.get(image.id)!), 10);
});

test("group resize clamps to the tightest selected source limit", () => {
  const video: TimelineClip = {
    ...sampleClip,
    id: "limited-video",
    sourceStart: 0,
    sourceEnd: 8,
    timelineStart: 0,
  };
  const image: TimelineClip = {
    ...sampleClip,
    id: "resizable-image",
    trackId: "image-1",
    sourceStart: 0,
    sourceEnd: 6,
    timelineStart: 2,
  };

  const result = resizeSelectedClipsByDelta(
    [video, image],
    [video.id, image.id],
    5,
    "end",
    {
      [video.id]: { maxSourceEnd: 9 },
      [image.id]: { isStillImage: true },
    },
  );
  const clipsById = new Map(result.map((clip) => [clip.id, clip]));

  assert.equal(clipsById.get(video.id)?.sourceEnd, 9);
  assert.equal(clipsById.get(image.id)?.sourceEnd, 7);
  assert.equal(getClipEnd(clipsById.get(video.id)!), 9);
  assert.equal(getClipEnd(clipsById.get(image.id)!), 9);
});


test("same-track image clips stop at the neighboring clip instead of overlapping", () => {
  const first = {
    ...sampleClip,
    id: "first-image",
    trackId: "images",
    sourceStart: 0,
    sourceEnd: 4,
    timelineStart: 0,
  };
  const second = {
    ...sampleClip,
    id: "second-image",
    trackId: "images",
    sourceStart: 4,
    sourceEnd: 7,
    timelineStart: 6,
  };

  const moved = moveClip([first, second], second.id, "images", 2);
  const movedSecond = moved.find((clip) => clip.id === second.id)!;
  assert.equal(movedSecond.timelineStart, 4);
  assert.equal(getClipEnd(movedSecond), 7);
  assert.equal(movedSecond.timelineStart, getClipEnd(first));
});

test("same-track audio clips cannot be placed over another audio clip", () => {
  const moving = {
    ...sampleClip,
    id: "moving-audio",
    trackId: "audio",
    sourceStart: 0,
    sourceEnd: 3,
    timelineStart: 10,
  };
  const existing = {
    ...sampleClip,
    id: "existing-audio",
    trackId: "audio",
    sourceStart: 3,
    sourceEnd: 7,
    timelineStart: 0,
  };

  const moved = moveClip([moving, existing], moving.id, "audio", 2);
  assert.equal(moved[0].timelineStart, 4);
  assert.equal(moved[0].timelineStart, getClipEnd(existing));
});

test("clips may overlap when they are on different tracks", () => {
  const image = {
    ...sampleClip,
    id: "image",
    trackId: "images",
    sourceStart: 0,
    sourceEnd: 4,
    timelineStart: 0,
  };
  const audio = {
    ...sampleClip,
    id: "audio",
    trackId: "audio",
    sourceStart: 0,
    sourceEnd: 4,
    timelineStart: 8,
  };

  const moved = moveClip([image, audio], audio.id, "audio", 1);
  assert.equal(moved[1].timelineStart, 1);
});

test("moving selected clips together stops before an occupied part of the destination track", () => {
  const first = {
    ...sampleClip,
    id: "group-first",
    trackId: "video",
    sourceStart: 0,
    sourceEnd: 2,
    timelineStart: 0,
  };
  const second = {
    ...sampleClip,
    id: "group-second",
    trackId: "video",
    sourceStart: 0,
    sourceEnd: 2,
    timelineStart: 3,
  };
  const obstacle = {
    ...sampleClip,
    id: "lane-obstacle",
    trackId: "video",
    sourceStart: 0,
    sourceEnd: 3,
    timelineStart: 8,
  };

  const moved = moveClipsTogether([first, second, obstacle], [first.id, second.id], "video", 6);
  const byId = new Map(moved.map((clip) => [clip.id, clip]));
  assert.equal(byId.get(first.id)?.timelineStart, 3);
  assert.equal(byId.get(second.id)?.timelineStart, 6);
  assert.equal(getClipEnd(byId.get(second.id)!), byId.get(obstacle.id)!.timelineStart);
});

test("collision limits are calculated independently for every retained track in a selection", () => {
  const image = {
    ...sampleClip,
    id: "moving-image",
    trackId: "images",
    sourceStart: 0,
    sourceEnd: 2,
    timelineStart: 0,
  };
  const audio = {
    ...sampleClip,
    id: "moving-audio",
    trackId: "audio",
    sourceStart: 0,
    sourceEnd: 2,
    timelineStart: 0,
  };
  const imageObstacle = {
    ...sampleClip,
    id: "image-obstacle",
    trackId: "images",
    sourceStart: 0,
    sourceEnd: 2,
    timelineStart: 5,
  };
  const audioObstacle = {
    ...sampleClip,
    id: "audio-obstacle",
    trackId: "audio",
    sourceStart: 0,
    sourceEnd: 2,
    timelineStart: 4,
  };

  const delta = constrainTimelineMoveDelta(
    [image, audio, imageObstacle, audioObstacle],
    [image.id, audio.id],
    5,
  );
  assert.equal(delta, 2);
});

test("snap exclusion and collision prevention do not treat clips on other tracks as obstacles", () => {
  const image = {
    ...sampleClip,
    id: "image",
    trackId: "images",
    sourceStart: 0,
    sourceEnd: 4,
    timelineStart: 0,
  };
  const audio = {
    ...sampleClip,
    id: "audio",
    trackId: "audio",
    sourceStart: 0,
    sourceEnd: 4,
    timelineStart: 2,
  };

  const delta = constrainTimelineMoveDelta([image, audio], [image.id], 2);
  assert.equal(delta, 2);
});


test("audio fade envelopes rise at the start and fall at the end of a clip", () => {
  const clip = {
    ...sampleClip,
    sourceStart: 0,
    sourceEnd: 10,
    audioFadeInSeconds: 2,
    audioFadeOutSeconds: 2,
  };

  assert.equal(getClipAudioFadeGain(clip, 0), 0);
  assert.equal(getClipAudioFadeGain(clip, 1), 0.5);
  assert.equal(getClipAudioFadeGain(clip, 2), 1);
  assert.equal(getClipAudioFadeGain(clip, 5), 1);
  assert.equal(getClipAudioFadeGain(clip, 8), 1);
  assert.equal(getClipAudioFadeGain(clip, 9), 0.5);
  assert.equal(getClipAudioFadeGain(clip, 10), 0);
  assert.equal(getClipAudioFadeGain(clip, -0.1), 0);
  assert.equal(getClipAudioFadeGain(clip, 10.1), 0);
});

test("overlapping audio fades combine smoothly and remain within the gain range", () => {
  const clip = {
    ...sampleClip,
    sourceStart: 0,
    sourceEnd: 4,
    audioFadeInSeconds: 3,
    audioFadeOutSeconds: 3,
  };

  assert.equal(getClipAudioFadeGain(clip, 0), 0);
  assert.equal(getClipAudioFadeGain(clip, 2), 2 / 3 * 2 / 3);
  assert.ok(getClipAudioFadeGain(clip, 2) >= 0);
  assert.ok(getClipAudioFadeGain(clip, 2) <= 1);
});
