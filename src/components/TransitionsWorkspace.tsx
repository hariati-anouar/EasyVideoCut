import type { TimelineClip } from "../core/timeline.ts";

type TransitionMedia = {
  id: string;
  fileName: string;
};

type Props = {
  clips: TimelineClip[];
  media: TransitionMedia[];
  canApply: boolean;
  selectedPairLabel: string | null;
  hasSelectedTransition: boolean;
  durationSeconds: number;
  onDurationChange: (value: number) => void;
  onApply: () => void;
  onRemove: (fromClipId: string) => void;
};

export default function TransitionsWorkspace({
  clips,
  media,
  canApply,
  selectedPairLabel,
  hasSelectedTransition,
  durationSeconds,
  onDurationChange,
  onApply,
  onRemove,
}: Props) {
  const appliedTransitions = clips.flatMap((from) => {
    if (!from.transitionOut) return [];
    const to = clips.find((clip) => clip.id === from.transitionOut?.toClipId);
    if (!to) return [];
    const fromName = media.find((item) => item.id === from.mediaId)?.fileName ?? "Clip";
    const toName = media.find((item) => item.id === to.mediaId)?.fileName ?? "Clip";
    return [{
      fromId: from.id,
      fromName,
      toName,
      duration: from.transitionOut.durationSeconds,
    }];
  });

  return (
    <aside className="sidebar transitions-sidebar">
      <div className="media-library-heading">
        <div>
          <div className="section-heading">TRANSITIONS</div>
          <span className="media-library-subtitle">Between neighboring clips</span>
        </div>
        <span className="media-count">{appliedTransitions.length}</span>
      </div>

      <div className="transition-preset-card">
        <div className="transition-preset-icon" aria-hidden="true">◐</div>
        <div className="transition-preset-copy">
          <strong>Fade Through Black</strong>
          <span>Fade out → black → fade in</span>
        </div>
        <span className="transition-preset-tag">CLIP</span>
      </div>
      <p className="transition-description">
        Darkens the full preview to black at the cut, then fades into the next clip. Clip positions are not changed.
      </p>

      <div className="inspector-section transition-controls">
        <div className="inspector-label">TRANSITION SETTINGS</div>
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
        <div className="transition-selection">
          <span className="inspector-label">SELECTED CLIPS</span>
          <strong>{selectedPairLabel ?? "No valid pair selected"}</strong>
          <small>Select two touching clips on the same visual track. Use Ctrl/⌘-click to select both.</small>
        </div>
        <button
          type="button"
          className="import-button transition-apply-button"
          disabled={!canApply}
          onClick={onApply}
        >
          {hasSelectedTransition ? "Update transition" : "Apply transition"}
        </button>
      </div>

      <div className="transition-applied-section">
        <div className="inspector-label">APPLIED TRANSITIONS</div>
        {appliedTransitions.length ? (
          <div className="transition-applied-list">
            {appliedTransitions.map((transition) => (
              <div className="transition-applied-item" key={transition.fromId}>
                <div className="transition-applied-copy">
                  <strong>{transition.fromName}</strong>
                  <span>to {transition.toName}</span>
                  <small>{transition.duration.toFixed(2)} seconds</small>
                </div>
                <button
                  type="button"
                  className="transition-remove-button"
                  onClick={() => onRemove(transition.fromId)}
                  title="Remove transition"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="transition-empty">
            No transitions yet. Select two adjacent clips and apply a transition.
          </div>
        )}
      </div>
    </aside>
  );
}
