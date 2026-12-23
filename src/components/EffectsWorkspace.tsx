import LibraryViewToggle, { type LibraryViewMode } from "./LibraryViewToggle";
import {
  CLIP_EFFECT_PRESETS,
  getClipEffectName,
  type ClipEffect,
  type ClipEffectType,
} from "../core/effects";

type Props = {
  viewMode: LibraryViewMode;
  onViewModeChange: (mode: LibraryViewMode) => void;
  selectedClipName: string | null;
  selectedClipCount: number;
  canApply: boolean;
  effects: ClipEffect[];
  onApply: (type: ClipEffectType) => void;
  onUpdate: (effectId: string, intensity: number) => void;
  onRemove: (effectId: string) => void;
};

export default function EffectsWorkspace({
  viewMode,
  onViewModeChange,
  selectedClipName,
  selectedClipCount,
  canApply,
  effects,
  onApply,
  onUpdate,
  onRemove,
}: Props) {
  return (
    <aside className="sidebar effects-sidebar">
      <div className="media-library-heading">
        <div>
          <div className="section-heading">EFFECTS</div>
          <span className="media-library-subtitle">
            {canApply
              ? `Click an effect to apply it to ${selectedClipCount > 1 ? `${selectedClipCount} selected clips` : selectedClipName ?? "the selected clip"}`
              : "Select a video or image clip on the timeline first"}
          </span>
        </div>
        <LibraryViewToggle mode={viewMode} onChange={onViewModeChange} />
      </div>

      <div className="effect-library-section">
        <div className="transition-library-heading">
          <span className="inspector-label">BASIC EFFECTS</span>
          <span className="transition-drag-hint">CLICK TO APPLY</span>
        </div>
        <div className={`effect-preset-list ${viewMode}`}>
          {CLIP_EFFECT_PRESETS.map((preset) => {
            const alreadyApplied = effects.some((effect) => effect.type === preset.type);
            return (
              <button
                type="button"
                key={preset.type}
                className={`effect-preset ${viewMode}${alreadyApplied ? " applied" : ""}`}
                onClick={() => onApply(preset.type)}
                disabled={!canApply || alreadyApplied}
                title={alreadyApplied ? `${preset.name} is already applied to the selected clip` : `Apply ${preset.name}`}
              >
                <span className="effect-preset-preview" aria-hidden="true">{preset.symbol}</span>
                <span className="effect-preset-copy">
                  <strong>{preset.name}</strong>
                  <small>{preset.description}</small>
                </span>
                {alreadyApplied
                  ? <span className="effect-preset-state">Applied</span>
                  : <span className="effect-preset-add" aria-hidden="true">＋</span>}
              </button>
            );
          })}
        </div>
      </div>

      <div className="effects-applied-section">
        <div className="inspector-label">APPLIED TO SELECTED CLIP</div>
        {effects.length ? (
          <div className="effects-applied-list">
            {effects.map((effect) => (
              <div className="effect-control-card" key={effect.id}>
                <div className="effect-control-heading">
                  <strong>{getClipEffectName(effect.type)}</strong>
                  <button
                    type="button"
                    className="effect-remove-button"
                    onClick={() => onRemove(effect.id)}
                    aria-label={`Remove ${getClipEffectName(effect.type)}`}
                    title="Remove effect"
                  >×</button>
                </div>
                <label className="range-control">
                  <span>Intensity <strong>{Math.round(effect.intensity)}%</strong></span>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    value={effect.intensity}
                    onChange={(event) => onUpdate(effect.id, Number(event.target.value))}
                    aria-label={`${getClipEffectName(effect.type)} intensity`}
                  />
                </label>
              </div>
            ))}
          </div>
        ) : (
          <div className="effects-empty-state">
            {canApply
              ? "No effects on this clip yet. Choose an effect above to add it."
              : "Choose a video or image clip to view and edit its effects."}
          </div>
        )}
        <p className="effects-footnote">Effects are saved with the project, previewed on the canvas, and included in video exports.</p>
      </div>
    </aside>
  );
}
