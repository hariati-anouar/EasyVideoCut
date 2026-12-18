import type { PointerEvent as ReactPointerEvent } from "react";
import type { ClipTransitionType, TimelineClip, TimelineTransition } from "../core/timeline.ts";
type TransitionMedia = { id: string; fileName: string };
type Preset = { type: ClipTransitionType; name: string; description: string; symbol: string; defaultDuration: number };
type Props = {
  clips: TimelineClip[]; transitions: TimelineTransition[]; media: TransitionMedia[];
  selectedTransitionId: string | null; durationSeconds: number;
  onDurationChange: (value: number) => void; onSelect: (id: string) => void;
  onPreview: (id: string) => void; onUpdate: () => void; onRemove: (id: string) => void;
  onPresetPointerDown: (event: ReactPointerEvent<HTMLButtonElement>, type: ClipTransitionType, durationSeconds: number) => void;
};
const PRESETS: Preset[] = [
  {type:"dip-black",name:"Fade Through Black",description:"Fade the current shot to full black, then reveal the next shot.",symbol:"◐",defaultDuration:1.2},
  {type:"cross-dissolve",name:"Cross Dissolve",description:"Blend the outgoing shot smoothly into the incoming shot.",symbol:"◒",defaultDuration:0.8},
];
const nameOf = (type: ClipTransitionType) => type === "dip-black" ? "Fade Through Black" : "Cross Dissolve";
export default function TransitionsWorkspace({
  clips,transitions,media,selectedTransitionId,durationSeconds,onDurationChange,onSelect,onPreview,onUpdate,onRemove,onPresetPointerDown,
}: Props) {
  const items = transitions.map((transition) => {
    const from=clips.find(c=>c.id===transition.fromClipId),to=clips.find(c=>c.id===transition.toClipId);
    return {...transition,fromName:from?media.find(m=>m.id===from.mediaId)?.fileName??"Clip":"Missing clip",
      toName:to?media.find(m=>m.id===to.mediaId)?.fileName??"Clip":"Missing clip"};
  });
  const selected=items.find(item=>item.id===selectedTransitionId);
  return <aside className="sidebar transitions-sidebar">
    <div className="media-library-heading"><div><div className="section-heading">TRANSITIONS</div>
      <span className="media-library-subtitle">Drag a transition onto a video cut</span></div><span className="media-count">{items.length}</span></div>
    <div className="transition-library-heading"><span className="inspector-label">BASIC</span><span className="transition-drag-hint">DRAG TO TIMELINE</span></div>
    <div className="transition-preset-list">{PRESETS.map(preset=><button key={preset.type} type="button"
      className="transition-preset" draggable={false}
      onPointerDown={event=>onPresetPointerDown(event,preset.type,preset.defaultDuration)}
      onClick={()=>onDurationChange(preset.defaultDuration)} title={`Drag ${preset.name} to a cut`}>
      <span className="transition-preset-preview" aria-hidden="true">{preset.symbol}</span>
      <span className="transition-preset-copy"><strong>{preset.name}</strong><small>{preset.description}</small></span>
      <span className="transition-drag-grip" aria-hidden="true">⠿</span>
    </button>)}</div>
    <p className="transition-description">Drag a preset onto a video track to apply it at the nearest cut between adjacent clips. Fade Through Black fades the current shot to black, then reveals the next shot. Cross Dissolve blends both shots together so the next one gradually replaces the current one. Use Preview to watch a transition, drag its timeline block to another cut, or drag either edge to change its duration. Clips stay in place.</p>
    {selected&&<div className="inspector-section transition-controls">
      <div className="inspector-label">SELECTED TRANSITION</div><strong className="transition-selected-name">{nameOf(selected.type)}</strong>
      <span className="transition-selected-pair">{selected.fromName} → {selected.toName}</span>
      <label className="range-control"><span>Duration <strong>{durationSeconds.toFixed(2)} s</strong></span>
        <input type="range" min="0.1" max="4" step="0.05" value={durationSeconds} onChange={e=>onDurationChange(Number(e.target.value))}/></label>
      <div className="transition-edit-actions">
        <button type="button" className="transition-preview-button" onClick={()=>onPreview(selected.id)}>Preview</button>
        <button type="button" className="transition-update-button" onClick={onUpdate}>Update duration</button>
        <button type="button" className="transition-remove-button" onClick={()=>onRemove(selected.id)}>Remove</button>
      </div>
    </div>}
    <div className="transition-applied-section"><div className="inspector-label">APPLIED TRANSITIONS</div>
      {items.length?<div className="transition-applied-list">{items.map(item=><button key={item.id} type="button"
        className={item.id===selectedTransitionId?"transition-applied-item selected":"transition-applied-item"} onClick={()=>onSelect(item.id)}>
        <span className="transition-applied-copy"><strong>{nameOf(item.type)}</strong><span>{item.fromName} → {item.toName}</span>
          <small>{item.durationSeconds.toFixed(2)} seconds</small></span><span className="transition-applied-open">Edit</span>
      </button>)}</div>:<div className="transition-empty">No transitions yet. Drag a transition preset onto a video track to add it at the nearest clip cut.</div>}
    </div>
  </aside>;
}
