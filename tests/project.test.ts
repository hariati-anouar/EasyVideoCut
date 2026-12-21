import assert from "node:assert/strict";
import test from "node:test";
import { CAPTION_STYLE_PRESETS } from "../src/core/captions.ts";
import {
  getRelativeMediaPath,
  resolveRelativeMediaPath,
} from "../src/core/media-paths.ts";
import {
  createEmptyProject,
  parseProjectDocument,
  serializeProjectDocument,
  pruneEmptyTracks,
  orderTracksForTimelineLayers,
  type ProjectTrack,
} from "../src/core/project.ts";

test("normalizes legacy mixed-media tracks and preserves extracted video audio lanes", () => {
  const project = createEmptyProject("Mixed timeline migration", "mixed-track-migration");
  project.media = [
    { id: "video", fileName: "scene.mp4", durationSeconds: 20, kind: "video", sourcePath: "C:/media/scene.mp4" },
    { id: "image", fileName: "logo.png", durationSeconds: 5, kind: "image", sourcePath: "C:/media/logo.png" },
  ];
  project.tracks = [
    { id: "mixed-track", name: "Track 1", kind: "video" },
    { id: "extracted-audio-track", name: "Audio 1", kind: "audio" },
  ];
  project.clips = [
    { id: "video-clip", mediaId: "video", trackId: "mixed-track", sourceStart: 0, sourceEnd: 8, timelineStart: 0 },
    { id: "image-clip", mediaId: "image", trackId: "mixed-track", sourceStart: 0, sourceEnd: 5, timelineStart: 2 },
    // Extracted audio intentionally references the same source file as the video.
    { id: "extracted-audio", mediaId: "video", trackId: "extracted-audio-track", sourceStart: 1, sourceEnd: 7, timelineStart: 1 },
  ];

  const parsed = parseProjectDocument(serializeProjectDocument(project));
  const clipsById = new Map(parsed.clips.map((clip) => [clip.id, clip]));
  const tracksById = new Map(parsed.tracks.map((track) => [track.id, track]));

  const videoClip = clipsById.get("video-clip");
  const imageClip = clipsById.get("image-clip");
  const extractedAudio = clipsById.get("extracted-audio");
  assert.ok(videoClip);
  assert.ok(imageClip);
  assert.ok(extractedAudio);
  assert.equal(tracksById.get(videoClip.trackId ?? "")?.kind, "video");
  assert.equal(tracksById.get(imageClip.trackId ?? "")?.kind, "overlay");
  assert.equal(tracksById.get(extractedAudio.trackId ?? "")?.kind, "audio");
  assert.equal(imageClip.timelineStart, 2);
  assert.equal(extractedAudio.timelineStart, 1);
  assert.equal(extractedAudio.mediaId, "video");
});


test("preserves saved Fade Through Black transitions when loading a project", () => {
  const project = createEmptyProject("Transition round trip", "transition-project");
  project.media = [{ id: "source", fileName: "scene.mp4", durationSeconds: 8, kind: "video", sourcePath: "C:/media/scene.mp4" }];
  project.tracks = [{ id: "video-track", name: "Video 1", kind: "video" }];
  project.clips = [
    {
      id: "first",
      mediaId: "source",
      trackId: "video-track",
      sourceStart: 0,
      sourceEnd: 4,
      timelineStart: 0,
      transitionOut: { toClipId: "second", type: "dip-black", durationSeconds: 0.6 },
    },
    {
      id: "second",
      mediaId: "source",
      trackId: "video-track",
      sourceStart: 4,
      sourceEnd: 8,
      timelineStart: 4,
    },
  ];

  const parsed = parseProjectDocument(serializeProjectDocument(project));
  assert.equal(parsed.clips[0]?.transitionOut, undefined);
  assert.deepEqual(parsed.transitions, [{
    id: "transition-first",
    type: "dip-black",
    trackId: "video-track",
    fromClipId: "first",
    toClipId: "second",
    timelineStart: 3.7,
    durationSeconds: 0.6,
  }]);
});

test("drops a saved transition when its clips are no longer adjacent", () => {
  const project = createEmptyProject("Stale transition", "stale-transition-project");
  project.media = [{ id: "source", fileName: "scene.mp4", durationSeconds: 8, kind: "video", sourcePath: "C:/media/scene.mp4" }];
  project.tracks = [{ id: "video-track", name: "Video 1", kind: "video" }];
  project.clips = [
    {
      id: "first",
      mediaId: "source",
      trackId: "video-track",
      sourceStart: 0,
      sourceEnd: 2,
      timelineStart: 0,
      transitionOut: { toClipId: "second", type: "dip-black", durationSeconds: 0.6 },
    },
    {
      id: "second",
      mediaId: "source",
      trackId: "video-track",
      sourceStart: 2,
      sourceEnd: 4,
      timelineStart: 3,
    },
  ];

  const parsed = parseProjectDocument(serializeProjectDocument(project));
  assert.equal(parsed.clips[0]?.transitionOut, undefined);
  assert.deepEqual(parsed.transitions, []);
});

test("saves and restores a standalone transition item", () => {
  const project = createEmptyProject("Standalone transition", "standalone-transition");
  project.media = [{ id: "source", fileName: "scene.mp4", durationSeconds: 8, kind: "video", sourcePath: "C:/media/scene.mp4" }];
  project.tracks = [{ id: "video-track", name: "Video 1", kind: "video" }];
  project.clips = [
    { id: "first", mediaId: "source", trackId: "video-track", sourceStart: 0, sourceEnd: 4, timelineStart: 0 },
    { id: "second", mediaId: "source", trackId: "video-track", sourceStart: 4, sourceEnd: 8, timelineStart: 4 },
  ];
  project.transitions = [{
    id: "transition-1",
    type: "cross-dissolve",
    trackId: "video-track",
    fromClipId: "first",
    toClipId: "second",
    timelineStart: 3.7,
    durationSeconds: 0.6,
  }];

  const parsed = parseProjectDocument(serializeProjectDocument(project));
  assert.deepEqual(parsed.transitions, project.transitions);
  assert.equal(parsed.clips[0]?.transitionOut, undefined);
});

test("round-trips keyframes and opacity in a project clip", () => {
  const project = createEmptyProject("Keyframe round trip", "keyframe-round-trip");
  project.media = [{ id: "media-1", fileName: "source.mp4", durationSeconds: 10 }];
  project.clips = [{
    id: "clip-1",
    mediaId: "media-1",
    sourceStart: 0,
    sourceEnd: 8,
    timelineStart: 0,
    opacity: 0.8,
    keyframes: [
      { id: "scale-0", property: "scale", time: 0, value: 1 },
      { id: "scale-1", property: "scale", time: 4, value: 1.5, interpolation: "ease-in-out" },
      { id: "volume-1", property: "volume", time: 2, value: 140 },
    ],
  }];
  const parsed = parseProjectDocument(serializeProjectDocument(project));
  assert.equal(parsed.clips[0]?.opacity, 0.8);
  assert.deepEqual(parsed.clips[0]?.keyframes, project.clips[0]?.keyframes);
});

test("rejects invalid keyframe properties, times, and values", () => {
  const project = createEmptyProject("Invalid keyframes", "invalid-keyframes");
  project.media = [{ id: "media-1", fileName: "source.mp4", durationSeconds: 10 }];
  const invalid = {
    ...project,
    clips: [{
      id: "clip-1", mediaId: "media-1", sourceStart: 0, sourceEnd: 5, timelineStart: 0,
      keyframes: [{ id: "bad", property: "positionZ", time: -1, value: Number.NaN }],
    }],
  };
  assert.throws(() => parseProjectDocument(JSON.stringify(invalid)), /missing required or valid fields/);
});

test("rejects keyframes outside clip duration and duplicate property timestamps", () => {
  const project = createEmptyProject("Invalid keyframe bounds", "invalid-keyframe-bounds");
  project.media = [{ id: "media-1", fileName: "source.mp4", durationSeconds: 10 }];
  const baseClip = {
    id: "clip-1", mediaId: "media-1", sourceStart: 0, sourceEnd: 5, timelineStart: 0,
  };
  const outsideDuration = {
    ...project,
    clips: [{
      ...baseClip,
      keyframes: [{ id: "late", property: "scale", time: 6, value: 2 }],
    }],
  };
  assert.throws(() => parseProjectDocument(JSON.stringify(outsideDuration)), /missing required or valid fields/);

  const duplicateTime = {
    ...project,
    clips: [{
      ...baseClip,
      keyframes: [
        { id: "scale-a", property: "scale", time: 2, value: 1 },
        { id: "scale-b", property: "scale", time: 2, value: 2 },
      ],
    }],
  };
  assert.throws(() => parseProjectDocument(JSON.stringify(duplicateTime)), /missing required or valid fields/);
});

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
  assert.equal(project.tracks.length, 1);
  assert.equal(project.tracks[0].name, "Track 1");
  assert.equal(project.tracks[0].kind, "general");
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
      crop: { fitMode: "fill", zoom: 11, positionX: 50, positionY: 50 },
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

test("round-trips multiple source types and independent timeline tracks", () => {
  const project = createEmptyProject("Layered edit", "layered-project");
  project.media = [
    { id: "video", fileName: "scene.mp4", durationSeconds: 12, kind: "video", sourcePath: "C:/media/scene.mp4" },
    { id: "image", fileName: "logo.png", durationSeconds: 5, kind: "image", sourcePath: "C:/media/logo.png" },
    { id: "audio", fileName: "music.wav", durationSeconds: 40, kind: "audio", sourcePath: "C:/media/music.wav" },
  ];
  project.tracks = [
    { id: "video-1", name: "Video 1", kind: "video" },
    { id: "overlay-1", name: "Overlay 1", kind: "overlay" },
    { id: "audio-1", name: "Audio 1", kind: "audio" },
  ];
  project.clips = [
    { id: "v1", mediaId: "video", trackId: "video-1", sourceStart: 0, sourceEnd: 12, timelineStart: 0, audioEnabled: false },
    { id: "img1", mediaId: "image", trackId: "overlay-1", sourceStart: 0, sourceEnd: 5, timelineStart: 2, overlay: { scale: 0.25, positionX: 80, positionY: 15, offsetX: -12.5, offsetY: 24 } },
    { id: "aud1", mediaId: "audio", trackId: "audio-1", sourceStart: 0, sourceEnd: 40, timelineStart: 0 },
  ];
  project.settings.exportResolution = "2160p";
  project.settings.exportFps = "custom";
  project.settings.customFps = 59.94;
  project.settings.exportFormat = "webm";
  const parsed = parseProjectDocument(serializeProjectDocument(project));
  assert.deepEqual(parsed.media.map((item) => item.kind), ["video", "image", "audio"]);
  assert.deepEqual(parsed.tracks.map((track) => track.kind), ["video", "overlay", "audio"]);
  assert.equal(parsed.clips[0].audioEnabled, false);
  assert.equal(parsed.clips[1].timelineStart, 2);
  assert.deepEqual(parsed.clips[1].overlay, { scale: 0.25, positionX: 80, positionY: 15, offsetX: -12.5, offsetY: 24 });
  assert.equal(parsed.settings.exportResolution, "2160p");
  assert.equal(parsed.settings.customFps, 59.94);
  assert.equal(parsed.settings.exportFormat, "webm");
});

test("defaults legacy projects to one video track", () => {
  const project = createEmptyProject("Old project", "old-project");
  const legacy = JSON.parse(serializeProjectDocument(project)) as Record<string, unknown>;
  delete legacy.tracks;
  const parsed = parseProjectDocument(JSON.stringify(legacy));
  assert.equal(parsed.tracks.length, 1);
  assert.equal(parsed.tracks[0].kind, "video");
});

test("rejects image overlay settings outside the allowed range", () => {
  const project = createEmptyProject("Invalid image overlay", "invalid-image-overlay");
  project.media = [{ id: "image", fileName: "logo.png", durationSeconds: 5, kind: "image" }];
  project.tracks = [{ id: "overlay-1", name: "Overlay 1", kind: "overlay" }];
  const invalid = {
    ...project,
    clips: [{
      id: "image-clip",
      mediaId: "image",
      trackId: "overlay-1",
      sourceStart: 0,
      sourceEnd: 5,
      timelineStart: 0,
      overlay: { scale: 10.1, positionX: 50, positionY: 50 },
    }],
  };
  assert.throws(() => parseProjectDocument(JSON.stringify(invalid)), /missing required or valid fields/);
});


test("accepts image overlays larger than the canvas", () => {
  const project = createEmptyProject("Oversized image overlay", "oversized-image-overlay");
  project.media = [{ id: "image", fileName: "logo.png", durationSeconds: 5, kind: "image" }];
  project.tracks = [{ id: "overlay-1", name: "Overlay 1", kind: "overlay" }];
  project.clips = [{
    id: "image-clip",
    mediaId: "image",
    trackId: "overlay-1",
    sourceStart: 0,
    sourceEnd: 5,
    timelineStart: 0,
    overlay: { scale: 2.5, positionX: 50, positionY: 50 },
  }];

  const parsed = parseProjectDocument(serializeProjectDocument(project));
  assert.equal(parsed.clips[0].overlay?.scale, 2.5);
});

test("preserves resize and rotation settings for a clip", () => {
  const project = createEmptyProject("Rotated clip", "rotated-project");
  project.media = [{ id: "media-1", fileName: "source.mp4", durationSeconds: 10 }];
  project.clips = [{
    id: "clip-1",
    mediaId: "media-1",
    sourceStart: 0,
    sourceEnd: 5,
    timelineStart: 0,
    crop: { fitMode: "fill", zoom: 1.75, positionX: 25, positionY: 70, rotation: 90 },
  }];

  const parsed = parseProjectDocument(serializeProjectDocument(project));
  assert.deepEqual(parsed.clips[0].crop, {
    fitMode: "fill",
    zoom: 1.75,
    positionX: 25,
    positionY: 70,
    rotation: 90,
  });
});

test("accepts old crop settings that do not contain a rotation property", () => {
  const project = createEmptyProject("Older crop", "older-crop-project");
  project.media = [{ id: "media-1", fileName: "source.mp4", durationSeconds: 10 }];
  project.clips = [{
    id: "clip-1",
    mediaId: "media-1",
    sourceStart: 0,
    sourceEnd: 5,
    timelineStart: 0,
    crop: { fitMode: "fill", zoom: 1.5, positionX: 25, positionY: 70 },
  }];

  const parsed = parseProjectDocument(serializeProjectDocument(project));
  assert.equal(parsed.clips[0].crop?.rotation, undefined);
});

test("accepts reducing a clip frame below its original size", () => {
  const project = createEmptyProject("Reduced frame", "reduced-frame-project");
  project.media = [{ id: "media-1", fileName: "source.mp4", durationSeconds: 10 }];
  project.clips = [{
    id: "clip-1",
    mediaId: "media-1",
    sourceStart: 0,
    sourceEnd: 5,
    timelineStart: 0,
    crop: { fitMode: "fit", zoom: 0.5, positionX: 50, positionY: 50 },
  }];

  const parsed = parseProjectDocument(serializeProjectDocument(project));
  assert.equal(parsed.clips[0].crop?.zoom, 0.5);
});

test("accepts and saves 1000 percent video and image sizing and track controls", () => {
  const project = createEmptyProject("Maximum sizing", "maximum-sizing");
  project.media = [
    { id: "video", fileName: "scene.mp4", durationSeconds: 12, kind: "video" },
    { id: "image", fileName: "logo.png", durationSeconds: 5, kind: "image" },
  ];
  project.tracks = [
    { id: "video-1", name: "Video 1", kind: "video", visible: false, audioEnabled: false },
    { id: "overlay-1", name: "Overlay 1", kind: "overlay", visible: false },
    { id: "audio-1", name: "Audio 1", kind: "audio", audioEnabled: false },
  ];
  project.clips = [
    { id: "v1", mediaId: "video", trackId: "video-1", sourceStart: 0, sourceEnd: 12, timelineStart: 0,
      crop: { fitMode: "fill", zoom: 10, positionX: 50, positionY: 50 } },
    { id: "i1", mediaId: "image", trackId: "overlay-1", sourceStart: 0, sourceEnd: 25, timelineStart: 2,
      overlay: { scale: 10, positionX: 50, positionY: 50 } },
  ];
  const parsed = parseProjectDocument(serializeProjectDocument(project));
  assert.equal(parsed.clips[0].crop?.zoom, 10);
  assert.equal(parsed.clips[1].overlay?.scale, 10);
  assert.equal(parsed.tracks[0].visible, false);
  assert.equal(parsed.tracks[0].audioEnabled, false);
  assert.equal(parsed.tracks[1].visible, false);
  assert.equal(parsed.tracks[2].audioEnabled, false);
});


test("prunes empty duplicate tracks while preserving one base lane per media type", () => {
  const tracks: ProjectTrack[] = [
    { id: "video-1", name: "Video 1", kind: "video" },
    { id: "video-2", name: "Video 2", kind: "video" },
    { id: "video-3", name: "Video 3", kind: "video" },
    { id: "overlay-1", name: "Overlay 1", kind: "overlay" },
    { id: "overlay-2", name: "Overlay 2", kind: "overlay" },
    { id: "audio-1", name: "Audio 1", kind: "audio" },
    { id: "audio-2", name: "Audio 2", kind: "audio" },
  ];
  const clips = [
    { id: "v", mediaId: "mv", sourceStart: 0, sourceEnd: 4, timelineStart: 0, trackId: "video-3" },
    { id: "i", mediaId: "mi", sourceStart: 0, sourceEnd: 4, timelineStart: 0, trackId: "overlay-1" },
    { id: "a", mediaId: "ma", sourceStart: 0, sourceEnd: 4, timelineStart: 0, trackId: "audio-2" },
  ];

  assert.deepEqual(
    pruneEmptyTracks(tracks, clips).map((track) => track.id),
    ["video-1", "video-3", "overlay-1", "audio-1", "audio-2"],
  );
});

test("keeps every occupied track and the only empty track for a media type", () => {
  const tracks: ProjectTrack[] = [
    { id: "overlay-1", name: "Overlay 1", kind: "overlay" },
    { id: "overlay-2", name: "Overlay 2", kind: "overlay" },
  ];
  const clips = [
    { id: "image-clip", mediaId: "image", sourceStart: 0, sourceEnd: 5, timelineStart: 0, trackId: "overlay-2" },
  ];

  assert.deepEqual(pruneEmptyTracks(tracks, clips).map((track) => track.id), ["overlay-1", "overlay-2"]);
  assert.deepEqual(pruneEmptyTracks(tracks, []).map((track) => track.id), ["overlay-1"]);
});

test("keeps one empty general-purpose track after every track has been deleted", () => {
  assert.deepEqual(pruneEmptyTracks([], []), [
    { id: "track-video-main", name: "Track 1", kind: "general" },
  ]);
});


test("round-trips caption cues, caption tracks, styles, and the default style", () => {
  const project = createEmptyProject("Caption project", "caption-project");
  project.tracks.push({ id: "caption-1", name: "Captions 1", kind: "caption", visible: true });
  project.captions = [{
    id: "cue-1",
    trackId: "caption-1",
    start: 1.25,
    end: 3.75,
    text: "Hello there",
    styleId: "bold",
  }];
  project.captionStyles[1].fontSize = 54;
  project.defaultCaptionStyleId = "bold";

  const parsed = parseProjectDocument(serializeProjectDocument(project));
  assert.deepEqual(parsed.captions, project.captions);
  assert.equal(parsed.defaultCaptionStyleId, "bold");
  assert.equal(parsed.captionStyles.find((style) => style.id === "bold")?.fontSize, 54);
  assert.equal(parsed.tracks.find((track) => track.kind === "caption")?.id, "caption-1");
});

test("migrates older project files that have no caption fields", () => {
  const project = createEmptyProject("Older project", "older-caption-project");
  const legacy = JSON.parse(serializeProjectDocument(project)) as Record<string, unknown>;
  delete legacy.captions;
  delete legacy.captionStyles;
  delete legacy.defaultCaptionStyleId;

  const parsed = parseProjectDocument(JSON.stringify(legacy));
  assert.deepEqual(parsed.captions, []);
  assert.equal(parsed.defaultCaptionStyleId, "classic");
  assert.deepEqual(parsed.captionStyles.map((style) => style.id), CAPTION_STYLE_PRESETS.map((style) => style.id));
});

test("adds new built-in styles to older projects without overwriting customized presets", () => {
  const project = createEmptyProject("Older style library", "older-style-library");
  project.captionStyles = project.captionStyles.filter((style) =>
    ["classic", "bold", "minimal", "highlight"].includes(style.id),
  );
  const classic = project.captionStyles.find((style) => style.id === "classic");
  assert.ok(classic);
  classic.fontSize = 51;
  classic.color = "#ffcc55";

  const parsed = parseProjectDocument(serializeProjectDocument(project));
  assert.equal(parsed.captionStyles.length, CAPTION_STYLE_PRESETS.length);
  assert.equal(parsed.captionStyles.find((style) => style.id === "classic")?.fontSize, 51);
  assert.equal(parsed.captionStyles.find((style) => style.id === "classic")?.color, "#ffcc55");
  assert.ok(parsed.captionStyles.some((style) => style.id === "concat-box"));
  assert.ok(parsed.captionStyles.some((style) => style.id === "concat-subtle"));
});

test("replaces the previous unwanted style pack when opening a project", () => {
  const project = createEmptyProject("Replace previous styles", "replace-previous-styles");
  project.tracks.push({ id: "caption-1", name: "Captions 1", kind: "caption" });
  const retiredIds = [
    "creator-pop", "neon-cyan", "yellow-punch", "streamer-purple", "clean-white",
    "cinema-gold", "retro-terminal", "rose-pink", "sky-blue", "mint-card",
    "orange-impact", "lavender-glow",
  ];
  project.captionStyles.push(...retiredIds.map((id) => ({
    id,
    name: id,
    fontFamily: "Arial",
    fontSize: 36,
    color: "#ffffff",
    backgroundColor: "#000000",
    backgroundOpacity: 0,
    outlineColor: "#000000",
    outlineWidth: 1,
    bold: true,
    italic: false,
    alignment: "center" as const,
    positionY: 88,
  })));
  project.captions = [{
    id: "cue-1", trackId: "caption-1", start: 0, end: 2,
    text: "Migrated caption", styleId: "streamer-purple",
  }];
  project.defaultCaptionStyleId = "yellow-punch";

  const parsed = parseProjectDocument(serializeProjectDocument(project));
  assert.equal(parsed.captions[0].styleId, "concat-box");
  assert.equal(parsed.defaultCaptionStyleId, "concat-flash");
  assert.ok(!parsed.captionStyles.some((style) => retiredIds.includes(style.id)));
  assert.ok(parsed.captionStyles.some((style) => style.id === "concat-box"));
  assert.ok(parsed.captionStyles.some((style) => style.id === "concat-flash"));
});

test("replaces an unknown caption style reference with the project's default style", () => {
  const project = createEmptyProject("Caption migration", "caption-style-migration");
  project.tracks.push({ id: "caption-1", name: "Captions 1", kind: "caption" });
  project.captions = [{
    id: "cue-1",
    trackId: "caption-1",
    start: 0,
    end: 2,
    text: "A subtitle",
    styleId: "removed-preset",
  }];
  project.defaultCaptionStyleId = "minimal";

  const parsed = parseProjectDocument(serializeProjectDocument(project));
  assert.equal(parsed.captions[0].styleId, "minimal");
});

test("rejects duplicate caption style identifiers", () => {
  const project = createEmptyProject("Duplicate styles", "duplicate-caption-styles");
  project.captionStyles[1].id = project.captionStyles[0].id;

  assert.throws(
    () => parseProjectDocument(serializeProjectDocument(project)),
    /duplicate media, caption, style, or track data/,
  );
});

test("rejects captions assigned to a non-caption track", () => {
  const project = createEmptyProject("Caption track validation", "caption-track-validation");
  project.captions = [{
    id: "cue-1",
    trackId: "track-video-main",
    start: 0,
    end: 2,
    text: "Wrong lane",
    styleId: "classic",
  }];

  assert.throws(
    () => parseProjectDocument(serializeProjectDocument(project)),
    /missing or duplicate media, caption, style, or track data/,
  );
});


test("preserves every caption track that contains subtitle cues", () => {
  const tracks: ProjectTrack[] = [
    { id: "caption-1", name: "Captions 1", kind: "caption" },
    { id: "caption-2", name: "Captions 2", kind: "caption" },
    { id: "caption-3", name: "Captions 3", kind: "caption" },
  ];
  const captions = [
    { id: "cue-1", trackId: "caption-2", start: 0, end: 2, text: "Hello", styleId: "classic" },
    { id: "cue-2", trackId: "caption-3", start: 2, end: 4, text: "World", styleId: "classic" },
  ];

  assert.deepEqual(
    pruneEmptyTracks(tracks, [], captions).map((track) => track.id),
    ["caption-1", "caption-2", "caption-3"],
  );
  assert.deepEqual(
    pruneEmptyTracks(tracks, [], [captions[0]]).map((track) => track.id),
    ["caption-1", "caption-2"],
  );
});


test("orders visual tracks by compositing priority regardless of import order", () => {
  const tracks: ProjectTrack[] = [
    { id: "video-1", name: "Video 1", kind: "video" },
    { id: "audio-1", name: "Audio 1", kind: "audio" },
    { id: "images-1", name: "Images 1", kind: "overlay" },
    { id: "captions-1", name: "Captions 1", kind: "caption" },
    { id: "video-2", name: "Video 2", kind: "video" },
    { id: "general", name: "Track 1", kind: "general" },
  ];

  assert.deepEqual(
    orderTracksForTimelineLayers(tracks).map((track) => track.id),
    ["captions-1", "images-1", "video-1", "video-2", "audio-1", "general"],
  );
});

test("keeps the first-created video below a later-created image overlay", () => {
  const tracks: ProjectTrack[] = [
    { id: "main-video", name: "Video 1", kind: "video" },
    { id: "later-image", name: "Images 1", kind: "overlay" },
  ];

  const ordered = orderTracksForTimelineLayers(tracks);
  assert.equal(ordered[0].id, "later-image");
  assert.equal(ordered[1].id, "main-video");
});


test("stores and resolves media paths relative to the project folder", () => {
  const projectPath = "C:\\Projects\\Studio\\edit.evc";
  const mediaPath = "C:\\Projects\\Media\\scene.mp4";
  const relativePath = getRelativeMediaPath(projectPath, mediaPath);

  assert.equal(relativePath, "../Media/scene.mp4");
  assert.equal(resolveRelativeMediaPath(projectPath, relativePath ?? ""), "C:/Projects/Media/scene.mp4");
  assert.equal(getRelativeMediaPath(projectPath, "D:/Media/scene.mp4"), undefined);
});


test("preserves horizontal mirror state in a saved project document", () => {
  const project = createEmptyProject("Mirrored clip", "mirror-project");
  project.media = [{ id: "media-1", fileName: "source.mp4", durationSeconds: 10, kind: "video" }];
  project.clips = [{
    id: "clip-1",
    mediaId: "media-1",
    sourceStart: 0,
    sourceEnd: 5,
    timelineStart: 0,
    crop: { fitMode: "fit", zoom: 1, positionX: 50, positionY: 50, rotation: 90, mirrorHorizontal: true },
  }];

  const parsed = parseProjectDocument(serializeProjectDocument(project));
  assert.equal(parsed.clips[0].crop?.mirrorHorizontal, true);
  assert.equal(parsed.clips[0].crop?.rotation, 90);
});

test("rejects a non-boolean horizontal mirror value in saved projects", () => {
  const project = createEmptyProject("Invalid mirror", "invalid-mirror-project");
  const invalid = {
    ...project,
    media: [{ id: "media-1", fileName: "source.mp4", durationSeconds: 10 }],
    clips: [{
      id: "clip-1", mediaId: "media-1", sourceStart: 0,
      sourceEnd: 5, timelineStart: 0,
      crop: { fitMode: "fit", zoom: 1, positionX: 50, positionY: 50, mirrorHorizontal: "yes" },
    }],
  };

  assert.throws(() => parseProjectDocument(JSON.stringify(invalid)), /missing required or valid fields/);
});
