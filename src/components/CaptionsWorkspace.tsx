import type { CaptionCue, CaptionStyle } from "../core/captions";

export type CaptionPanelSection = "captions" | "auto" | "styles";

export interface CaptionModelOption {
  id: string;
  label: string;
  description: string;
  sizeBytes: number;
  englishOnly: boolean;
  downloaded: boolean;
  active: boolean;
}

export interface CaptionProgress {
  stage: string;
  progress: number;
  receivedBytes?: number;
  totalBytes?: number;
}

type Props = {
  section: CaptionPanelSection;
  onSectionChange: (section: CaptionPanelSection) => void;
  captions: CaptionCue[];
  selectedCaptionId: string | null;
  selectedCaptionIds: string[];
  selectedCaptionCount: number;
  styleEditingScope: "all" | "selected";
  onStyleEditingScopeChange: (scope: "all" | "selected") => void;
  defaultStyleId: string;
  styles: CaptionStyle[];
  models: CaptionModelOption[];
  activeModelId: string;
  selectedModelId: string;
  onModelChange: (id: string) => void;
  onActivateModel: () => void;
  onDownloadModel: () => void;
  onDeleteModel: () => void;
  onCancelDownload: () => void;
  onCancelTranscription: () => void;
  onGenerate: () => void;
  onLanguageChange: (language: string) => void;
  language: string;
  selectedSourceName: string | null;
  canTranscribe: boolean;
  isDesktop: boolean;
  isDownloading: boolean;
  isTranscribing: boolean;
  downloadProgress: CaptionProgress | null;
  transcriptionProgress: CaptionProgress | null;
  error: string;
  onAddCaption: () => void;
  onImportSrt: () => void;
  onExportSrt: () => void;
  canExportSrt: boolean;
  onSelectCaption: (caption: CaptionCue, additive?: boolean) => void;
  onSelectStyle: (styleId: string) => void;
  onCreateStyle: () => void;
  onRenameStyle: (styleId: string, name: string) => void;
  onDeleteStyle: (styleId: string) => void;
  onUpdateStyle: (styleId: string, patch: Partial<CaptionStyle>) => void;
};

const formatTime = (seconds: number) => {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const minutes = Math.floor(safe / 60);
  const remainder = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${remainder.toFixed(2).padStart(5, "0")}`;
};

const formatBytes = (bytes: number) => {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes >= 1024 * 1024 * 100 ? 0 : 1)} MB`;
};

export default function CaptionsWorkspace(props: Props) {
  const selectedModel = props.models.find((model) => model.id === props.selectedModelId) ?? null;
  const activeModel = props.models.find((model) => model.id === props.activeModelId && model.downloaded) ?? null;
  const selectedStyle = props.styles.find((style) => style.id === props.defaultStyleId) ?? props.styles[0] ?? null;
  const sortedCaptions = [...props.captions].sort((a, b) => a.start - b.start);

  return (
    <aside className="sidebar captions-sidebar">
      <div className="caption-panel-heading">
        <div>
          <div className="section-heading">CAPTIONS</div>
          <span className="media-library-subtitle">Create, generate and style subtitles</span>
        </div>
        <span className="media-count">{props.captions.length}</span>
      </div>

      <div className="caption-subnav" aria-label="Caption tools">
        <button type="button" className={props.section === "captions" ? "selected" : ""} onClick={() => props.onSectionChange("captions")}>Subtitles</button>
        <button type="button" className={props.section === "auto" ? "selected" : ""} onClick={() => props.onSectionChange("auto")}>Auto</button>
        <button type="button" className={props.section === "styles" ? "selected" : ""} onClick={() => props.onSectionChange("styles")}>Styles</button>
      </div>

      <div className="caption-panel-scroll">
      {props.section === "captions" && <>
        <div className="caption-panel-toolbar caption-subtitle-toolbar" aria-label="Subtitle list actions">
          <div className="caption-subtitle-toolbar-title">
            <strong>Subtitle list</strong>
            <small>Review and edit timed text</small>
          </div>
          <span className="caption-toolbar-count" aria-label={`${sortedCaptions.length} subtitles`}>{sortedCaptions.length}</span>
          <button type="button" className="caption-add-button caption-add-compact" onClick={props.onAddCaption}>＋ Add</button>
          <button type="button" className="caption-add-button caption-add-compact caption-file-action" onClick={props.onImportSrt} disabled={!props.isDesktop}><span>↥</span> Import SRT</button>
          <button type="button" className="caption-add-button caption-add-compact caption-file-action" onClick={props.onExportSrt} disabled={!props.isDesktop || !props.canExportSrt}><span>↧</span> Export SRT</button>
        </div>
        <div className={sortedCaptions.length ? "caption-cue-list" : "caption-cue-list caption-cue-list-empty"}>
          {sortedCaptions.length ? sortedCaptions.map((caption, index) => (
            <button
              type="button"
              className={props.selectedCaptionIds.includes(caption.id) ? "caption-cue-item selected" : "caption-cue-item"}
              key={caption.id}
              onClick={(event) => props.onSelectCaption(caption, event.ctrlKey || event.metaKey || event.shiftKey)}
            >
              <span className="caption-cue-index">{String(index + 1).padStart(2, "0")}</span>
              <span className="caption-cue-copy">
                <small className="caption-cue-time">{formatTime(caption.start)} <i>→</i> {formatTime(caption.end)}</small>
                <strong>{caption.text || "Empty caption"}</strong>
              </span>
              <span className="caption-cue-arrow">›</span>
            </button>
          )) : (
            <div className="caption-empty-state">
              <span className="caption-empty-icon">T</span>
              <strong>No subtitles yet</strong>
              <span>Add a subtitle, import an SRT file, or generate captions from a video or audio clip.</span>
              <button type="button" onClick={props.onAddCaption}>Add your first subtitle</button>
            </div>
          )}
        </div>
        <div className="caption-panel-footnote">Select a subtitle to edit its text and timing in the Inspector. Use Ctrl/⌘-click or the timeline selection box to style several together.</div>
      </>}

      {props.section === "auto" && <>
        <div className="caption-panel-toolbar">
          <div><strong>Auto Captions</strong><small>On-device speech recognition</small></div>
          <span className="caption-local-tag"><i /> LOCAL AI</span>
        </div>
        <div className="caption-source-card">
          <span className="caption-source-icon">♫</span>
          <span><small>SOURCE CLIP</small><strong>{props.selectedSourceName ?? "Select a video or audio clip"}</strong></span>
        </div>
        <div className="caption-setting">
          <label htmlFor="caption-model-select">Transcription model</label>
          <select id="caption-model-select" value={props.selectedModelId} onChange={(event) => props.onModelChange(event.target.value)}>
            {props.models.map((model) => (
              <option key={model.id} value={model.id}>{model.label}{model.active ? " · In use" : ""}</option>
            ))}
          </select>
          {selectedModel && <p>{selectedModel.description}</p>}
          {selectedModel && <div className="caption-model-meta">
            <span>{formatBytes(selectedModel.sizeBytes)}</span>
            <span>{selectedModel.englishOnly ? "English only" : "Multilingual"}</span>
            <span className={selectedModel.downloaded ? "model-state installed" : "model-state"}>{selectedModel.downloaded ? "Downloaded" : "Not downloaded"}</span>
          </div>}
          {selectedModel && !selectedModel.downloaded && (
            <button type="button" className="caption-secondary-button" onClick={props.onDownloadModel} disabled={!props.isDesktop || props.isDownloading || props.isTranscribing}>
              {props.isDownloading ? "Downloading…" : `Download model · ${formatBytes(selectedModel.sizeBytes)}`}
            </button>
          )}
          {selectedModel?.downloaded && !selectedModel.active && (
            <button type="button" className="caption-secondary-button" onClick={props.onActivateModel} disabled={props.isTranscribing || props.isDownloading}>
              Use this model
            </button>
          )}
          {selectedModel?.downloaded && (
            <button type="button" className="caption-remove-model" onClick={props.onDeleteModel} disabled={props.isTranscribing || props.isDownloading}>
              Remove downloaded model
            </button>
          )}
          {activeModel
            ? <div className="caption-active-model">Currently using <strong>{activeModel.label}</strong></div>
            : <div className="caption-active-model">Preferred model: <strong>{props.activeModelId}</strong> · download it to use it.</div>}
        </div>

        <div className="caption-setting">
          <label htmlFor="caption-language-select">Spoken language</label>
          <select id="caption-language-select" value={props.language} onChange={(event) => props.onLanguageChange(event.target.value)}>
            <option value="auto">Auto detect</option>
            <option value="en">English</option>
            <option value="ar">Arabic</option>
            <option value="fr">French</option>
            <option value="es">Spanish</option>
            <option value="de">German</option>
            <option value="pt">Portuguese</option>
            <option value="it">Italian</option>
            <option value="tr">Turkish</option>
          </select>
          <p>English-only models always use English. Multilingual models can detect or use the language selected here.</p>
        </div>

        {props.downloadProgress && <div className="caption-progress-block">
          <div><span>{props.downloadProgress.stage}</span><strong>{Math.round(props.downloadProgress.progress * 100)}%</strong></div>
          <div className="caption-progress-track"><i style={{ width: `${Math.round(props.downloadProgress.progress * 100)}%` }} /></div>
          {props.downloadProgress.receivedBytes !== undefined && props.downloadProgress.totalBytes !== undefined &&
            <small>{formatBytes(props.downloadProgress.receivedBytes)} / {formatBytes(props.downloadProgress.totalBytes)}</small>}
        </div>}
        {props.isDownloading && <button type="button" className="caption-cancel-button" onClick={props.onCancelDownload}>Cancel download</button>}
        {props.transcriptionProgress && <div className="caption-progress-block">
          <div><span>{props.transcriptionProgress.stage}</span><strong>{Math.round(props.transcriptionProgress.progress * 100)}%</strong></div>
          <div className="caption-progress-track"><i style={{ width: `${Math.round(props.transcriptionProgress.progress * 100)}%` }} /></div>
        </div>}
        {props.isTranscribing && <button type="button" className="caption-cancel-button" onClick={props.onCancelTranscription}>Cancel transcription</button>}
        {!props.isDesktop && <div className="caption-info-message">Model downloads and Auto Captions are available in the desktop app.</div>}
        {props.isDesktop && !props.canTranscribe && <div className="caption-info-message">Select one or more video/audio segments on the timeline. Drag a box around them or Ctrl/⌘-click.</div>}
      </>}

      {props.section === "styles" && <>
        <div className="caption-panel-toolbar">
          <div><strong>Caption Styles</strong><small>Choose the look of your subtitles</small></div>
          <button type="button" className="caption-add-button" onClick={props.onCreateStyle}>＋ New Style</button>
        </div>
        <div className="caption-style-scope">
          <label>Apply style changes to
            <select value={props.styleEditingScope} onChange={(event) => props.onStyleEditingScopeChange(event.target.value as "all" | "selected")}>
              <option value="all">All subtitles</option>
              <option value="selected" disabled={!props.selectedCaptionCount}>Selected captions only ({props.selectedCaptionCount})</option>
            </select>
          </label>
          <small>{props.selectedCaptionCount ? `${props.selectedCaptionCount} subtitle(s) selected · drag a box or Ctrl/⌘-click more on the timeline` : "Select subtitles on the timeline to edit only those."}</small>
        </div>
        <div className="caption-style-list">
          {props.styles.map((style) => (
            <button
              type="button"
              key={style.id}
              className={props.defaultStyleId === style.id ? "caption-style-card selected" : "caption-style-card"}
              onClick={() => props.onSelectStyle(style.id)}
            >
              <span
                className="caption-style-preview"
                style={{
                  color: style.color,
                  fontFamily: style.fontFamily,
                  fontSize: `${Math.max(10, Math.min(17, style.fontSize / 2.5))}px`,
                  fontWeight: style.bold ? 700 : 400,
                  fontStyle: style.italic ? "italic" : "normal",
                  textTransform: style.textCase === "upper" ? "uppercase" : "none",
                  backgroundColor: style.backgroundOpacity > 0 ? style.backgroundColor : "transparent",
                  textShadow: style.outlineWidth > 0 ? `-1px -1px 0 ${style.outlineColor},1px 1px 0 ${style.outlineColor},1px -1px 0 ${style.outlineColor},-1px 1px 0 ${style.outlineColor}` : "none",
                }}
              >{style.sample ?? "Your captions"}</span>
              <span className="caption-style-copy">
                <strong className="caption-style-name">{style.name}</strong>
                <small>{style.description ?? "Your custom caption style"}</small>
              </span>
              {props.defaultStyleId === style.id && <span className="caption-style-check">✓</span>}
            </button>
          ))}
        </div>
        {selectedStyle && <details className="caption-style-editor"><summary className="caption-style-editor-summary"><strong>Edit {selectedStyle.name}</strong><small>Click to open style controls</small></summary><div className="caption-style-editor-content">
          <label className="caption-style-name-input">Name
            <input type="text" maxLength={40} value={selectedStyle.name} onChange={(event) => props.onRenameStyle(selectedStyle.id, event.target.value)} />
          </label>
          <label className="caption-style-range">
            <span>Font size <strong>{selectedStyle.fontSize}px</strong></span>
            <div className="caption-style-size-controls">
              <input type="range" min="8" max="160" step="1" value={selectedStyle.fontSize} onChange={(event) => props.onUpdateStyle(selectedStyle.id, { fontSize: Number(event.target.value) })} />
              <input type="number" min="8" max="160" step="1" value={selectedStyle.fontSize} aria-label="Font size in pixels" onChange={(event) => props.onUpdateStyle(selectedStyle.id, { fontSize: Math.max(8, Math.min(160, Number(event.target.value) || 8)) })} />
            </div>
          </label>
          <label className="caption-style-range">
            <span>Letter case</span>
            <select
              value={selectedStyle.textCase ?? "original"}
              onChange={(event) => props.onUpdateStyle(selectedStyle.id, { textCase: event.target.value as "original" | "upper" })}
            >
              <option value="original">Original</option>
              <option value="upper">UPPERCASE</option>
            </select>
          </label>
          <label className="caption-style-range">
            <span>Background <strong>{Math.round(selectedStyle.backgroundOpacity * 100)}%</strong></span>
            <input type="range" min="0" max="100" step="5" value={Math.round(selectedStyle.backgroundOpacity * 100)} onChange={(event) => props.onUpdateStyle(selectedStyle.id, { backgroundOpacity: Number(event.target.value) / 100 })} />
          </label>
          <label className="caption-style-range">
            <span>Outline <strong>{selectedStyle.outlineWidth}px</strong></span>
            <input type="range" min="0" max="8" step="1" value={selectedStyle.outlineWidth} onChange={(event) => props.onUpdateStyle(selectedStyle.id, { outlineWidth: Number(event.target.value) })} />
          </label>
          <label className="caption-style-range">
            <span>Vertical position <strong>{selectedStyle.positionY}%</strong></span>
            <input type="range" min="5" max="95" step="1" value={selectedStyle.positionY} onChange={(event) => props.onUpdateStyle(selectedStyle.id, { positionY: Number(event.target.value) })} />
          </label>
          <div className="caption-style-colors">
            <label>Text <input type="color" value={selectedStyle.color} onChange={(event) => props.onUpdateStyle(selectedStyle.id, { color: event.target.value })} /></label>
            <label>Background <input type="color" value={selectedStyle.backgroundColor} onChange={(event) => props.onUpdateStyle(selectedStyle.id, { backgroundColor: event.target.value })} /></label>
            <label>Outline <input type="color" value={selectedStyle.outlineColor} onChange={(event) => props.onUpdateStyle(selectedStyle.id, { outlineColor: event.target.value })} /></label>
          </div>
          <div className="caption-alignment-controls" aria-label="Caption alignment">
            {(["left", "center", "right"] as const).map((alignment) => (
              <button type="button" key={alignment} className={selectedStyle.alignment === alignment ? "selected" : ""} onClick={() => props.onUpdateStyle(selectedStyle.id, { alignment })}>
                {alignment === "left" ? "Left" : alignment === "center" ? "Center" : "Right"}
              </button>
            ))}
          </div>
          {selectedStyle.id.startsWith("custom-") && <button type="button" className="caption-delete-button caption-style-delete" onClick={() => props.onDeleteStyle(selectedStyle.id)}>Delete custom style</button>}
        </div></details>}
        <div className="caption-panel-footnote">Your style edits are saved with the project and previewed live.</div>
      </>}
            {props.section === "auto" && <div className="caption-sticky-action">
        {props.error && <div className="caption-error-message">{props.error}</div>}
        <div className="caption-cta-status">
          <span className={selectedModel?.downloaded ? "ready" : ""}>{selectedModel?.downloaded ? `Ready · ${selectedModel.label}` : "Download a model to continue"}</span>
          <small>{props.selectedSourceName ?? "Select a video or audio clip on the timeline"}</small>
        </div>
        <button type="button" className="caption-generate-button" onClick={props.onGenerate} disabled={!props.isDesktop || !props.canTranscribe || !selectedModel?.downloaded || props.isDownloading || props.isTranscribing}>
          {props.isDownloading ? "Downloading model…" : props.isTranscribing ? "Generating captions…" : "Generate captions"}
        </button>
        <div className="caption-panel-footnote">Select multiple split segments with the timeline selection box; Generate captions processes every selected video/audio segment. Audio stays on this device.</div>
      </div>}
      </div>
    </aside>
  );
}
