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
  rearrangeClipWithinTrack,
  constrainTimelineMoveDelta,
  moveClipsTogether,
  moveClipsTogetherPreservingTracks,
  extractAudioFromClip,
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


test("rearranges a split image segment between two clips and shifts the later clip right", () => {
  const first = {
    ...sampleClip,
    id: "image-first",
    trackId: "images",
    sourceStart: 0,
    sourceEnd: 2,
    timelineStart: 0,
  };
  const second = {
    ...sampleClip,
    id: "image-second",
    trackId: "images",
    sourceStart: 2,
    sourceEnd: 4,
    timelineStart: 2,
  };
  const last = {
    ...sampleClip,
    id: "image-last",
    trackId: "images",
    sourceStart: 4,
    sourceEnd: 6,
    timelineStart: 4,
  };

  const result = rearrangeClipWithinTrack([first, second, last], last.id, 2);
  const byId = new Map(result.map((clip) => [clip.id, clip]));

  assert.equal(byId.get(first.id)?.timelineStart, 0);
  assert.equal(byId.get(last.id)?.timelineStart, 2);
  assert.equal(byId.get(second.id)?.timelineStart, 4);
  assert.equal(getClipEnd(byId.get(last.id)!), byId.get(second.id)!.timelineStart);
  assert.equal(getClipEnd(byId.get(second.id)!), 6);
});

test("rearranging an early clip to the end closes its old gap and keeps the track contiguous", () => {
  const first = { ...sampleClip, id: "early", sourceStart: 0, sourceEnd: 2, timelineStart: 0 };
  const second = { ...sampleClip, id: "middle", sourceStart: 0, sourceEnd: 2, timelineStart: 2 };
  const third = { ...sampleClip, id: "last", sourceStart: 0, sourceEnd: 2, timelineStart: 4 };

  const result = rearrangeClipWithinTrack([first, second, third], first.id, 6);
  const byId = new Map(result.map((clip) => [clip.id, clip]));

  assert.equal(byId.get(second.id)?.timelineStart, 0);
  assert.equal(byId.get(third.id)?.timelineStart, 2);
  assert.equal(byId.get(first.id)?.timelineStart, 4);
  assert.equal(getClipEnd(byId.get(first.id)!), 6);
});

test("rearranging into a clip moves the whole clip and its tail without splitting", () => {
  const moving = {
    ...sampleClip,
    id: "moving-audio",
    trackId: "audio-1",
    sourceStart: 0,
    sourceEnd: 2,
    timelineStart: 8,
  };
  const target = {
    ...sampleClip,
    id: "target-audio",
    trackId: "audio-1",
    sourceStart: 10,
    sourceEnd: 14,
    timelineStart: 2,
  };
  const later = {
    ...sampleClip,
    id: "later-audio",
    trackId: "audio-1",
    sourceStart: 14,
    sourceEnd: 16,
    timelineStart: 6,
  };

  const result = rearrangeClipWithinTrack([moving, target, later], moving.id, 4);
  const moved = result.find((clip) => clip.id === moving.id)!;
  const shiftedTarget = result.find((clip) => clip.id === target.id)!;
  const shiftedLater = result.find((clip) => clip.id === later.id)!;

  // The drop was inside the target, so it is moved as a whole to the right.
  assert.equal(moved.timelineStart, 2);
  assert.equal(getClipEnd(moved), 4);
  assert.equal(shiftedTarget.timelineStart, 4);
  assert.equal(shiftedTarget.sourceStart, target.sourceStart);
  assert.equal(shiftedTarget.sourceEnd, target.sourceEnd);
  assert.equal(getClipEnd(shiftedTarget), 8);
  assert.equal(shiftedLater.timelineStart, 8);
  assert.equal(result.length, 3);
  assert.equal(result.some((clip) => clip.id.includes("-left") || clip.id.includes("-right")), false);
});


test("moving a split segment forward into its neighbor inserts after the neighbor without splitting", () => {
  const first = {
    ...sampleClip,
    id: "split-first",
    trackId: "video",
    sourceStart: 0,
    sourceEnd: 2,
    timelineStart: 0,
  };
  const second = {
    ...sampleClip,
    id: "split-second",
    trackId: "video",
    sourceStart: 2,
    sourceEnd: 4,
    timelineStart: 2,
  };
  const third = {
    ...sampleClip,
    id: "following",
    trackId: "video",
    sourceStart: 4,
    sourceEnd: 6,
    timelineStart: 4,
  };

  const result = rearrangeClipWithinTrack([first, second, third], first.id, 3);
  const byId = new Map(result.map((clip) => [clip.id, clip]));

  // The forward drag lands after the neighboring half, preserving its cut.
  assert.equal(byId.get(second.id)?.timelineStart, 0);
  assert.equal(byId.get(first.id)?.timelineStart, 2);
  assert.equal(byId.get(third.id)?.timelineStart, 4);
  assert.equal(byId.get(first.id)?.sourceStart, first.sourceStart);
  assert.equal(byId.get(first.id)?.sourceEnd, first.sourceEnd);
  assert.equal(result.length, 3);
});

test("rearranging into a short gap only pushes the overlapping clips by the missing space", () => {
  const moving = {
    ...sampleClip,
    id: "moving",
    trackId: "video",
    sourceStart: 0,
    sourceEnd: 2,
    timelineStart: 8,
  };
  const first = {
    ...sampleClip,
    id: "first",
    trackId: "video",
    sourceStart: 0,
    sourceEnd: 2,
    timelineStart: 0,
  };
  const next = {
    ...sampleClip,
    id: "next",
    trackId: "video",
    sourceStart: 2,
    sourceEnd: 4,
    timelineStart: 4,
  };
  const after = {
    ...sampleClip,
    id: "after",
    trackId: "video",
    sourceStart: 4,
    sourceEnd: 6,
    timelineStart: 6,
  };

  const result = rearrangeClipWithinTrack([first, next, after, moving], moving.id, 3);
  const byId = new Map(result.map((clip) => [clip.id, clip]));

  assert.equal(byId.get(moving.id)?.timelineStart, 3);
  // There was one second of overlap, so the downstream sequence shifts by 1s.
  assert.equal(byId.get(next.id)?.timelineStart, 5);
  assert.equal(byId.get(after.id)?.timelineStart, 7);
  assert.equal(result.length, 4);
});

test("rearranging a clip leaves other tracks unchanged", () => {
  const moving = {
    ...sampleClip,
    id: "moving-image",
    trackId: "images",
    sourceStart: 0,
    sourceEnd: 2,
    timelineStart: 4,
  };
  const first = {
    ...sampleClip,
    id: "first-image",
    trackId: "images",
    sourceStart: 0,
    sourceEnd: 2,
    timelineStart: 0,
  };
  const otherTrack = {
    ...sampleClip,
    id: "background-audio",
    trackId: "audio",
    sourceStart: 0,
    sourceEnd: 10,
    timelineStart: 0,
  };

  const result = rearrangeClipWithinTrack([moving, first, otherTrack], moving.id, 0);
  assert.deepEqual(result.find((clip) => clip.id === otherTrack.id), otherTrack);
  assert.equal(result.find((clip) => clip.id === moving.id)?.timelineStart, 0);
  assert.equal(result.find((clip) => clip.id === first.id)?.timelineStart, 2);
});

test("rearranging to the original position does not split or shift clips", () => {
  const first = { ...sampleClip, id: "unchanged", sourceStart: 0, sourceEnd: 2, timelineStart: 0 };
  const second = { ...sampleClip, id: "following", sourceStart: 0, sourceEnd: 2, timelineStart: 2 };
  const result = rearrangeClipWithinTrack([first, second], first.id, 1);

  assert.deepEqual(result, [first, second]);
});
