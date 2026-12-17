import type { ClipTransitionType, TimelineClip } from "../core/timeline.ts";

type TransitionMedia = {
  id: string;
  fileName: string;
};

type TransitionPreset = {
  type: ClipTransitionType;
  name: string;
  description: string;
  symbol: string;
  defaultDuration: number;
};

type Props = {
  clips: TimelineClip[];
  media: TransitionMedia[];
  selectedTransitionFromClipId: string | null;
  durationSeconds: number;
  onDurationChange: (value: number) => void;
  onSelect: (fromClipId: string) => void;
  onUpdate: () => void;
  onRemove: (fromClipId: string) => void;
  onPresetDragEnd: () => void;
};

const TRANSITION_DRAG_MIME = "application/x-easyvideocut-transition";

const TRANSITION_PRESETS: TransitionPreset[] = [
  {
    type: "cross-dissolve",
    name: "Dissolve",
    description: "Blend the old shot smoothly into the next one.",
    symbol: "◑",
    defaultDuration: 0.6,
  },
  {
    type: "dip-black",
    name: "Fade Through Black",
    description: "Fade out, pass through black, then fade in.",
    symbol: "◐",
    defaultDuration: 0.6,
  },
];

function transitionName(type: ClipTransitionType) {
  return type === "cross-dissolve" ? "Dissolve" : "Fade Through Black";
}

export default function TransitionsWorkspace({
  clips,
  media,
  selectedTransitionFromClipId,
  durationSeconds,
  onDurationChange,
  onSelect,
  onUpdate,
  onRemove,
  onPresetDragEnd,
}: Props) {
  const appliedTransitions = clips.flatMap((from) => {
    if (!from.transitionOut) return [];
    const to = clips.find((clip) => clip.id === from.transitionOut?.toClipId);
    if (!to) return [];
    return [{
      fromId: from.id,
      fromName: media.find((item) => item.id === from.mediaId)?.fileName ?? "Clip",
      toName: media.find((item) => item.id === to.mediaId)?.fileName ?? "Clip",
      type: from.transitionOut.type,
      duration: from.transitionOut.durationSeconds,
    }];
  });
  const selectedTransition = appliedTransitions.find(
    (transition) => transition.fromId === selectedTransitionFromClipId,
  );

  return (
    <aside className="sidebar transitions-sidebar">
      <div className="media-library-heading">
        <div>
          <div className="section-heading">TRANSITIONS</div>
          <span className="media-library-subtitle">Drag a preset onto a clip join</span>
        </div>
        <span className="media-count">{appliedTransitions.length}</span>
      </div>

      <div className="transition-library-heading">
        <span className="inspector-label">BASIC</span>
        <span className="transition-drag-hint">DRAG TO TIMELINE</span>
      </div>
      <div className="transition-preset-list">
        {TRANSITION_PRESETS.map((preset) => (
          <button
            key={preset.type}
            type="button"
            className="transition-preset"
            draggable
            onDragStart={(event) => {
              onDurationChange(preset.defaultDuration);
              event.dataTransfer.setData(TRANSITION_DRAG_MIME, preset.type);
              event.dataTransfer.effectAllowed = "copy";
              event.currentTarget.classList.add("dragging");
            }}
            onDragEnd={(event) => {
              event.currentTarget.classList.remove("dragging");
              onPresetDragEnd();
            }}
            onClick={() => onDurationChange(preset.defaultDuration)}
            title={`Drag ${preset.name} onto the join between two adjacent visual clips`}
          >
            <span className="transition-preset-preview" aria-hidden="true">{preset.symbol}</span>
            <span className="transition-preset-copy">
              <strong>{preset.name}</strong>
              <small>{preset.description}</small>
            </span>
            <span className="transition-drag-grip" aria-hidden="true">⠿</span>
          </button>
        ))}
      </div>

      <p className="transition-description">
        Drop directly on the small join between two adjacent clips on the same video or image track.
        A transition appears on the timeline; select it to edit its duration.
      </p>

      {selectedTransition && (
        <div className="inspector-section transition-controls">
          <div className="inspector-label">SELECTED TRANSITION</div>
          <strong className="transition-selected-name">{transitionName(selectedTransition.type)}</strong>
          <span className="transition-selected-pair">
            {selectedTransition.fromName} → {selectedTransition.toName}
          </span>
          <label className="range-control">
            <span>Duration <strong>{durationSeconds.toFixed(2)} s</strong></span>
            <input
              type="range"
              min="0.1"
              max="4"
              step="0.05"
              value={durationSeconds}
              onChange={(event) => onDurationChange(Number(event.target.value))}
            />
          </label>
          <div className="transition-edit-actions">
            <button type="button" className="transition-update-button" onClick={onUpdate}>
              Update duration
            </button>
            <button
              type="button"
              className="transition-remove-button"
              onClick={() => onRemove(selectedTransition.fromId)}
            >
              Remove
            </button>
          </div>
        </div>
      )}

      <div className="transition-applied-section">
        <div className="inspector-label">APPLIED TRANSITIONS</div>
        {appliedTransitions.length ? (
          <div className="transition-applied-list">
            {appliedTransitions.map((transition) => (
              <button
                type="button"
                className={transition.fromId === selectedTransitionFromClipId
                  ? "transition-applied-item selected"
                  : "transition-applied-item"}
                key={transition.fromId}
                onClick={() => onSelect(transition.fromId)}
              >
                <span className="transition-applied-copy">
                  <strong>{transitionName(transition.type)}</strong>
                  <span>{transition.fromName} → {transition.toName}</span>
                  <small>{transition.duration.toFixed(2)} seconds</small>
                </span>
                <span className="transition-applied-open">Edit</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="transition-empty">
            No transitions yet. Drag Dissolve onto a clip boundary to add one.
          </div>
        )}
      </div>
    </aside>
  );
}
