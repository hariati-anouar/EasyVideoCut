import { test, expect } from "@playwright/test";

async function installDesktopBridge(page) {
  await page.addInitScript(() => {
    const callbacks = new Map();
    const listeners = new Map();
    let nextCallbackId = 0;
    let nextListenerId = 0;
    const state = {
      openSelections: [[
        "C:\\EVC-QA\\scene-a.mp4",
        "C:\\EVC-QA\\scene-b.mp4",
      ]],
      saveSelections: [
        "C:\\EVC-QA\\qa-project.evc",
        "C:\\EVC-QA\\render.mp4",
      ],
      projects: {},
      exportRequest: null,
      releaseExport: null,
    };

    const emit = (eventName, payload) => {
      for (const [id, entry] of listeners) {
        if (entry.event !== eventName) continue;
        const callback = callbacks.get(entry.handlerId);
        callback?.({ event: eventName, id, payload });
      }
    };

    const invoke = async (command, args = {}) => {
      switch (command) {
        case "plugin:event|listen": {
          const id = ++nextListenerId;
          listeners.set(id, { event: args.event, handlerId: args.handler });
          return id;
        }
        case "plugin:event|unlisten":
          listeners.delete(args.eventId);
          return;
        case "plugin:dialog|open":
          return state.openSelections.shift() ?? null;
        case "plugin:dialog|save":
          return state.saveSelections.shift() ?? "C:\\EVC-QA\\output.mp4";
        case "get_media_tools_status":
          return { ffmpegVersion: "ffmpeg e2e-stub", ffprobeVersion: "ffprobe e2e-stub" };
        case "generate_media_proxy":
          return args.path.replace(/\.mp4$/i, args.scale === 0.25 ? ".proxy-quarter.mp4" : ".proxy-half.mp4");
        case "get_transcription_models":
          return { models: [], activeModelId: "base.en", modelsDirectory: "C:\\EVC-QA\\models" };
        case "get_audio_waveform":
          return Array.from({ length: Math.max(32, args.bars ?? 128) }, (_, index) => 0.2 + (index % 11) / 14);
        case "save_project_file":
          state.projects[args.path] = args.contents;
          return null;
        case "load_project_file": {
          const contents = state.projects[args.path];
          if (!contents) throw new Error("The E2E project file does not exist.");
          return contents;
        }
        case "check_media_paths":
          return (args.paths ?? []).map(() => true);
        case "find_media_files_in_directory":
          return (args.fileNames ?? []).map(() => null);
        case "export_timeline":
          state.exportRequest = args.request;
          emit("export-progress", {
            phase: "encoding",
            percent: 24,
            elapsedSeconds: 1,
            remainingSeconds: 3,
            speed: "2.0x",
          });
          await new Promise((resolve) => { state.releaseExport = resolve; });
          emit("export-progress", {
            phase: "encoding",
            percent: 82,
            elapsedSeconds: 3,
            remainingSeconds: 1,
            speed: "2.2x",
          });
          return { outputPath: args.request.outputPath, message: "E2E export completed." };
        case "get_runtime_platform":
          return "windows-x86_64";
        case "exit_application":
          return null;
        default:
          return null;
      }
    };

    // Match the flag used by @tauri-apps/api/core.isTauri() so UI
    // code takes the same native-dialog path as the desktop application.
    window.isTauri = true;
    window.__TAURI_INTERNALS__ = {
      invoke,
      transformCallback(callback) {
        const id = ++nextCallbackId;
        callbacks.set(id, callback);
        return id;
      },
      unregisterCallback(id) {
        callbacks.delete(id);
      },
      convertFileSrc(path) {
        return "e2e-media:///" + encodeURIComponent(path);
      },
      metadata: {
        currentWindow: { label: "main" },
        currentWebview: { label: "main" },
      },
    };

    window.__EVC_E2E__ = {
      releaseExport() {
        const release = state.releaseExport;
        state.releaseExport = null;
        release?.();
      },
      getExportRequest() {
        return state.exportRequest;
      },
      getSavedProject(path) {
        return state.projects[path] ?? null;
      },
    };

    // Fake only the media decoder boundary. React, timeline gestures, project
    // serialization, and the editor UI still run in a real Chromium browser.
    const mediaPrototype = HTMLMediaElement.prototype;
    Object.defineProperties(mediaPrototype, {
      src: {
        configurable: true,
        get() { return this.__evcSource ?? ""; },
        set(value) {
          this.__evcSource = String(value);
          if (!value) return;
          queueMicrotask(() => {
            this.dispatchEvent(new Event("loadedmetadata"));
            this.dispatchEvent(new Event("loadeddata"));
          });
        },
      },
      duration: { configurable: true, get() { return 8; } },
      readyState: { configurable: true, get() { return 4; } },
      paused: { configurable: true, get() { return this.__evcPaused ?? true; } },
      currentTime: {
        configurable: true,
        get() { return this.__evcCurrentTime ?? 0; },
        set(value) {
          this.__evcCurrentTime = Number(value);
          queueMicrotask(() => this.dispatchEvent(new Event("seeked")));
        },
      },
    });
    Object.defineProperties(HTMLVideoElement.prototype, {
      videoWidth: { configurable: true, get() { return 1280; } },
      videoHeight: { configurable: true, get() { return 720; } },
    });
    mediaPrototype.load = function () {
      if (!this.__evcSource) return;
      queueMicrotask(() => {
        this.dispatchEvent(new Event("loadedmetadata"));
        this.dispatchEvent(new Event("loadeddata"));
      });
    };
    mediaPrototype.play = function () {
      this.__evcPaused = false;
      return Promise.resolve();
    };
    mediaPrototype.pause = function () {
      this.__evcPaused = true;
    };
  });
}

async function startEditorWithTwoVideos(page) {
  await installDesktopBridge(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Ready for your next cut?" })).toBeVisible();
  await page.getByRole("button", { name: /New Project/ }).click();
  await expect(page.locator(".topbar")).toBeVisible();

  await page.locator(".import-button").click();
  await expect(page.locator(".media-card-open")).toHaveCount(2);
  await page.locator(".media-card-open").nth(0).click();
  await page.locator(".media-card-open").nth(1).click();
  await expect(page.locator(".clip-block")).toHaveCount(2);
}

async function addLightLeakAtCut(page) {
  await page.getByRole("button", { name: "Transitions", exact: true }).click();
  const firstClip = page.locator(".clip-block").nth(0);
  const clipBounds = await firstClip.boundingBox();
  const track = page.locator(".track-content[data-track-id]").first();
  const trackBounds = await track.boundingBox();
  const preset = page.locator('button[title="Drag Light Leak to a cut"]');
  const presetBounds = await preset.boundingBox();

  expect(clipBounds).not.toBeNull();
  expect(trackBounds).not.toBeNull();
  expect(presetBounds).not.toBeNull();

  const startX = presetBounds.x + presetBounds.width / 2;
  const startY = presetBounds.y + presetBounds.height / 2;
  const cutX = clipBounds.x + clipBounds.width;
  const cutY = trackBounds.y + trackBounds.height / 2;

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(cutX, cutY, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator(".timeline-transition-block")).toHaveCount(1);
}

test("the editor has a layered studio header and a refined, keyboard-accessible timeline divider", async ({ page }) => {
  await startEditorWithTwoVideos(page);

  const brandRow = page.locator(".topbar-brand-row");
  const menuRow = page.locator(".topbar-menu-row");
  await expect(brandRow).toBeVisible();
  await expect(menuRow).toBeVisible();
  const brandBounds = await brandRow.boundingBox();
  const menuBounds = await menuRow.boundingBox();
  expect(brandBounds).not.toBeNull();
  expect(menuBounds).not.toBeNull();
  expect(brandBounds.height).toBeLessThan(menuBounds.height);

  const divider = page.locator(".workspace-resize-handle");
  const dividerBounds = await divider.boundingBox();
  expect(dividerBounds).not.toBeNull();
  expect(dividerBounds.height).toBe(8);
  const timeline = page.locator(".timeline-panel");
  const heightBefore = await timeline.evaluate((element) => element.getBoundingClientRect().height);
  await divider.focus();
  await page.keyboard.press("ArrowUp");
  await expect.poll(() => timeline.evaluate((element) => element.getBoundingClientRect().height))
    .toBeGreaterThan(heightBefore);
});

test("timeline Mirror and Rotate actions persist on the selected clip", async ({ page }) => {
  await startEditorWithTwoVideos(page);

  const clip = page.locator(".clip-block").first();
  const clipId = await clip.getAttribute("data-clip-id");
  expect(clipId).toBeTruthy();
  await clip.click();

  const mirrorButton = page.getByRole("button", { name: "Mirror selected clips" });
  const rotateButton = page.getByRole("button", { name: "Rotate selected clips 90 degrees clockwise" });
  await expect(mirrorButton).toBeEnabled();
  await expect(rotateButton).toBeEnabled();

  await mirrorButton.click();
  await expect(mirrorButton).toHaveAttribute("aria-pressed", "true");
  await rotateButton.click();

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".save-state")).toHaveText("Saved project");
  const saved = await page.evaluate(() => JSON.parse(
    window.__EVC_E2E__.getSavedProject("C:\\EVC-QA\\qa-project.evc"),
  ));
  const savedClip = saved.clips.find((item) => item.id === clipId);
  expect(savedClip.crop.mirrorHorizontal).toBe(true);
  expect(savedClip.crop.rotation).toBe(90);
});

test("keyframe diamonds animate scale, interpolate, and persist with the project", async ({ page }) => {
  await startEditorWithTwoVideos(page);

  const clip = page.locator(".clip-block").first();
  const clipId = await clip.getAttribute("data-clip-id");
  expect(clipId).toBeTruthy();
  await clip.click();

  const ruler = page.locator(".ruler-track");
  const rulerBounds = await ruler.boundingBox();
  const clipBounds = await clip.boundingBox();
  expect(rulerBounds).not.toBeNull();
  expect(clipBounds).not.toBeNull();
  const pixelsPerSecond = clipBounds.width / 8;
  const rulerY = rulerBounds.y + rulerBounds.height / 2;

  // Create a starting scale keyframe at one second.
  await page.mouse.click(rulerBounds.x + pixelsPerSecond, rulerY);
  const addScaleKeyframe = page.getByRole("button", { name: "Add keyframe for Scale", exact: true });
  await expect(addScaleKeyframe).toBeVisible();
  await addScaleKeyframe.click();
  await expect(page.getByRole("button", { name: "Remove keyframe for Scale", exact: true })).toBeVisible();

  // Change scale at five seconds. An existing animation turns the slider edit into a new keyframe.
  await page.mouse.click(rulerBounds.x + pixelsPerSecond * 5, rulerY);
  const frameSize = page.getByLabel("Frame size percentage");
  await frameSize.fill("200");
  await frameSize.press("Tab");
  await expect(page.getByRole("button", { name: "Remove keyframe for Scale", exact: true })).toBeVisible();

  // The linear midpoint between 100% and 200% is 150%.
  await page.mouse.click(rulerBounds.x + pixelsPerSecond * 3, rulerY);
  await expect(frameSize).toHaveValue("150");

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".save-state")).toHaveText("Saved project");
  const saved = await page.evaluate(() => JSON.parse(
    window.__EVC_E2E__.getSavedProject("C:\\EVC-QA\\qa-project.evc"),
  ));
  const savedClip = saved.clips.find((item) => item.id === clipId);
  expect(savedClip.keyframes).toEqual(expect.arrayContaining([
    expect.objectContaining({ property: "scale", time: 1, value: 1 }),
    expect.objectContaining({ property: "scale", time: 5, value: 2 }),
  ]));
});

test("the timeline supports real pointer splitting, trimming, and clip movement", async ({ page }) => {
  await startEditorWithTwoVideos(page);

  const firstClip = page.locator(".clip-block").nth(0);
  // The second video is selected by default when added; explicitly select the first.
  await firstClip.click();
  await expect(firstClip).toHaveClass(/selected/);
  const initialBounds = await firstClip.boundingBox();
  const ruler = page.locator(".ruler-track");
  const rulerBounds = await ruler.boundingBox();
  expect(initialBounds).not.toBeNull();
  expect(rulerBounds).not.toBeNull();
  const pixelsPerSecond = initialBounds.width / 8;

  // Seeking from the ruler must preserve the selected clip so Split stays enabled.
  await page.mouse.click(
    rulerBounds.x + pixelsPerSecond * 3,
    rulerBounds.y + rulerBounds.height / 2,
  );
  const splitButton = page.getByRole("button", { name: "Split", exact: true });
  await expect(splitButton).toBeEnabled();
  await splitButton.click();
  await expect(page.locator(".clip-block")).toHaveCount(3);

  // Trim the right edge of the new second segment.
  const middleClip = page.locator(".clip-block").nth(1);
  const middleBefore = await middleClip.boundingBox();
  const rightHandle = middleClip.locator(".clip-resize-handle.right");
  const handleBounds = await rightHandle.boundingBox();
  expect(middleBefore).not.toBeNull();
  expect(handleBounds).not.toBeNull();
  await page.mouse.move(
    handleBounds.x + handleBounds.width / 2,
    handleBounds.y + handleBounds.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    handleBounds.x + handleBounds.width / 2 - pixelsPerSecond * 0.6,
    handleBounds.y + handleBounds.height / 2,
    { steps: 6 },
  );
  await page.mouse.up();
  await expect.poll(() => middleClip.evaluate((element) => Number.parseFloat(element.style.width)))
    .toBeLessThan(middleBefore.width - pixelsPerSecond * 0.3);

  // Move the last clip later. The trimmed middle segment must not ripple with it.
  const middleLeftBefore = await middleClip.evaluate((element) => Number.parseFloat(element.style.left));
  const lastClip = page.locator(".clip-block").nth(2);
  const lastLeftBefore = await lastClip.evaluate((element) => Number.parseFloat(element.style.left));
  const lastBounds = await lastClip.boundingBox();
  expect(lastBounds).not.toBeNull();
  const dragStartX = lastBounds.x + lastBounds.width / 2;
  const dragY = lastBounds.y + lastBounds.height / 2;
  await page.mouse.move(dragStartX, dragY);
  await page.mouse.down();
  await page.mouse.move(dragStartX + pixelsPerSecond * 3, dragY, { steps: 10 });
  await page.mouse.up();

  await expect.poll(() => lastClip.evaluate((element) => Number.parseFloat(element.style.left)))
    .toBeGreaterThan(lastLeftBefore + pixelsPerSecond * 2);
  await expect.poll(() => middleClip.evaluate((element) => Number.parseFloat(element.style.left)))
    .toBe(middleLeftBefore);
});

test("dragging a clip vertically creates a separate video track", async ({ page }) => {
  await startEditorWithTwoVideos(page);

  const clip = page.locator(".clip-block").first();
  const originalTrackId = await clip.locator("xpath=ancestor::div[contains(@class, 'track-area')]").getAttribute("data-track-id");
  const bounds = await clip.boundingBox();
  expect(bounds).not.toBeNull();

  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  // The pointer is released above the existing row, where a new lane is created.
  await page.mouse.move(x + 24, y - 48, { steps: 10 });
  await page.mouse.up();

  await expect(page.locator(".track-area")).toHaveCount(2);
  await expect.poll(() => clip.locator("xpath=ancestor::div[contains(@class, 'track-area')]").getAttribute("data-track-id"))
    .not.toBe(originalTrackId);
});

test("Light Leak can be dropped on a cut, previewed, and removed", async ({ page }) => {
  await startEditorWithTwoVideos(page);
  await addLightLeakAtCut(page);

  await expect(page.getByRole("button", { name: "Preview", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.getByText(/Previewing Light Leak/)).toBeVisible();

  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.locator(".timeline-transition-block")).toHaveCount(0);
});

test("a saved project reopens with its transition and can export with live progress updates", async ({ page }) => {
  page.on("dialog", (dialog) => dialog.accept());
  await startEditorWithTwoVideos(page);
  await addLightLeakAtCut(page);

  await page.getByLabel("Project name").fill("QA Project");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".save-state")).toHaveText("Saved project");

  await page.locator(".brand-home").click();
  const recentProject = page.locator(".recent-project-card").filter({ hasText: "QA Project" });
  await expect(recentProject).toBeVisible();
  await recentProject.click();

  await expect(page.locator(".clip-block")).toHaveCount(2);
  await expect(page.locator(".timeline-transition-block")).toHaveCount(1);
  await expect(page.getByLabel("Project name")).toHaveValue("QA Project");

  await page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Export project" })).toBeVisible();
  await page.getByRole("button", { name: "Export MP4", exact: true }).click();

  const progress = page.getByRole("progressbar", { name: "Export progress" });
  await expect(progress).toHaveAttribute("aria-valuenow", "24");
  await expect(page.getByText("Rendering your video")).toBeVisible();

  await page.evaluate(() => window.__EVC_E2E__.releaseExport());
  await expect(progress).toHaveAttribute("aria-valuenow", "100");
  await expect(page.locator(".export-progress-status")).toContainText("Export complete");

  const request = await page.evaluate(() => window.__EVC_E2E__.getExportRequest());
  expect(request.media).toHaveLength(2);
  expect(request.clips).toHaveLength(2);
  expect(request.clips.some((clip) => clip.transitionType === "light-leak")).toBe(true);
});


test("Resize toggles off by clearing the full timeline selection", async ({ page }) => {
  await startEditorWithTwoVideos(page);
  await page.locator(".clip-block").first().click();
  const resize = page.getByRole("button", { name: "Resize selected item" });
  await expect(resize).toHaveAttribute("aria-pressed", "true");
  await resize.click();
  await expect(resize).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".clip-block.selected")).toHaveCount(0);
});

test("proxy preview uses a cached copy while export keeps original media paths", async ({ page }) => {
  await startEditorWithTwoVideos(page);

  await page.getByLabel("Preview proxy for scene-a.mp4").selectOption("0.5");
  await expect(page.getByLabel("Use proxy copies in preview")).toBeChecked();
  await expect.poll(() => page.locator(".preview-player video.preview-layer").first().getAttribute("src"))
    .toContain("proxy-half.mp4");

  await page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Export project" })).toBeVisible();
  await page.getByRole("button", { name: "Export MP4", exact: true }).click();
  const progress = page.getByRole("progressbar", { name: "Export progress" });
  await expect(progress).toHaveAttribute("aria-valuenow", "24");
  const request = await page.evaluate(() => window.__EVC_E2E__.getExportRequest());
  expect(request.media.map((item) => item.path)).toEqual([
    "C:\\EVC-QA\\scene-a.mp4",
    "C:\\EVC-QA\\scene-b.mp4",
  ]);
  await page.evaluate(() => window.__EVC_E2E__.releaseExport());
});


test("selecting a visual timeline clip automatically activates Resize", async ({ page }) => {
  await startEditorWithTwoVideos(page);

  const resizeButton = page.getByRole("button", { name: "Resize selected item" });
  if (await resizeButton.getAttribute("aria-pressed") === "true") {
    await resizeButton.click();
  }
  await expect(resizeButton).toHaveAttribute("aria-pressed", "false");

  await page.locator(".clip-block").first().click();
  await expect(resizeButton).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".clip-block.selected")).toHaveCount(1);
});
