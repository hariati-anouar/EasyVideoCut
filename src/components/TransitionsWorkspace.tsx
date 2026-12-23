import type { PointerEvent as ReactPointerEvent } from "react";
import LibraryViewToggle, { type LibraryViewMode } from "./LibraryViewToggle";
import type { ClipTransitionType, TimelineClip, TimelineTransition } from "../core/timeline.ts";
type TransitionMedia = { id: string; fileName: string };
type Preset = { type: ClipTransitionType; name: string; description: string; symbol: string; defaultDuration: number };
type Props = {
  clips: TimelineClip[]; transitions: TimelineTransition[]; media: TransitionMedia[];
  selectedTransitionId: string | null; durationSeconds: number; warmth: number;
  onDurationChange: (value: number) => void; onWarmthChange: (value: number) => void; onSelect: (id: string) => void;
  onPreview: (id: string) => void; onUpdate: () => void; onRemove: (id: string) => void;
  onPresetPointerDown: (event: ReactPointerEvent<HTMLButtonElement>, type: ClipTransitionType, durationSeconds: number) => void;
  viewMode: LibraryViewMode;
  onViewModeChange: (mode: LibraryViewMode) => void;
};
const PRESETS: Preset[] = [
  {type:"dip-black",name:"Fade Through Black",description:"Fade the current shot to full black, then reveal the next shot.",symbol:"◐",defaultDuration:1.2},
  {type:"cross-dissolve",name:"Cross Dissolve",description:"Blend the outgoing shot smoothly into the incoming shot.",symbol:"◒",defaultDuration:0.8},
  {type:"light-leak",name:"Light Leak",description:"Sweep a warm film light across the cut to reveal the next shot.",symbol:"✺",defaultDuration:1.2},
  {type:"wipe-left",name:"Wipe Left",description:"Reveal the next shot from left to right.",symbol:"◧",defaultDuration:0.8},
  {type:"wipe-right",name:"Wipe Right",description:"Reveal the next shot from right to left.",symbol:"◨",defaultDuration:0.8},
  {type:"wipe-up",name:"Wipe Up",description:"Reveal the next shot from bottom to top.",symbol:"▤",defaultDuration:0.8},
  {type:"wipe-down",name:"Wipe Down",description:"Reveal the next shot from top to bottom.",symbol:"▥",defaultDuration:0.8},
  {type:"slide-left",name:"Slide Left",description:"Move both shots left as the next shot enters.",symbol:"⇠",defaultDuration:0.7},
  {type:"slide-right",name:"Slide Right",description:"Move both shots right as the next shot enters.",symbol:"⇢",defaultDuration:0.7},
  {type:"slide-up",name:"Slide Up",description:"Move both shots upward as the next shot enters.",symbol:"⇡",defaultDuration:0.7},
  {type:"slide-down",name:"Slide Down",description:"Move both shots downward as the next shot enters.",symbol:"⇣",defaultDuration:0.7},
  {type:"circle-open",name:"Circle Open",description:"Open the next shot outward from the centre.",symbol:"◎",defaultDuration:0.9},
  {type:"zoom-in",name:"Zoom In",description:"Push into the next shot with a smooth zoom.",symbol:"⌕",defaultDuration:0.8},
];
const TRANSITION_NAMES: Record<ClipTransitionType, string> = {
  "dip-black":"Fade Through Black", "cross-dissolve":"Cross Dissolve", "light-leak":"Light Leak",
  "wipe-left":"Wipe Left", "wipe-right":"Wipe Right", "wipe-up":"Wipe Up", "wipe-down":"Wipe Down",
  "slide-left":"Slide Left", "slide-right":"Slide Right", "slide-up":"Slide Up", "slide-down":"Slide Down",
  "circle-open":"Circle Open", "zoom-in":"Zoom In",
};
const nameOf = (type: ClipTransitionType) => TRANSITION_NAMES[type];
export default function TransitionsWorkspace({
  clips,transitions,media,selectedTransitionId,durationSeconds,warmth,onDurationChange,onWarmthChange,onSelect,onPreview,onUpdate,onRemove,onPresetPointerDown,viewMode,onViewModeChange,
}: Props) {
  const items = transitions.map((transition) => {
    const from=clips.find(c=>c.id===transition.fromClipId),to=clips.find(c=>c.id===transition.toClipId);
    return {...transition,fromName:from?media.find(m=>m.id===from.mediaId)?.fileName??"Clip":"Missing clip",
      toName:to?media.find(m=>m.id===to.mediaId)?.fileName??"Clip":"Missing clip"};
  });
  const selected=items.find(item=>item.id===selectedTransitionId);
  return <aside className="sidebar transitions-sidebar">
    <div className="media-library-heading"><div><div className="section-heading">TRANSITIONS</div>
      <span className="media-library-subtitle">Drag a transition onto a video cut</span></div>
      <div className="media-library-header-actions"><span className="media-count">{items.length}</span>
        <LibraryViewToggle mode={viewMode} onChange={onViewModeChange} /></div></div>
    <div className="transition-library-heading"><span className="inspector-label">BASIC</span><span className="transition-drag-hint">DRAG TO TIMELINE</span></div>
    <div className={`transition-preset-list ${viewMode}`}>{PRESETS.map(preset=><button key={preset.type} type="button"
      className={`transition-preset ${viewMode}`} draggable={false}
      onPointerDown={event=>onPresetPointerDown(event,preset.type,preset.defaultDuration)}
      onClick={()=>onDurationChange(preset.defaultDuration)} title={`Drag ${preset.name} to a cut`}>
      <span className="transition-preset-preview" aria-hidden="true">{preset.symbol}</span>
      <span className="transition-preset-copy"><strong>{preset.name}</strong><small>{preset.description}</small></span>
      <span className="transition-drag-grip" aria-hidden="true">⠿</span>
    </button>)}</div>
    <p className="transition-description">Drag a preset onto a video track to apply it at the nearest cut between adjacent clips. Fade Through Black fades to black. Cross Dissolve blends both shots. Wipe and Slide reveal the next shot directionally, while Circle Open and Zoom In add more dynamic movement. Light Leak sends a warm, bright film flare diagonally across the cut. Use Preview to watch a transition, drag its timeline block to another cut, or drag either edge to change its duration. Clips stay in place.</p>
    {selected&&<div className="inspector-section transition-controls">
      <div className="inspector-label">SELECTED TRANSITION</div><strong className="transition-selected-name">{nameOf(selected.type)}</strong>
      <span className="transition-selected-pair">{selected.fromName} → {selected.toName}</span>
      <label className="range-control"><span>Duration <strong>{durationSeconds.toFixed(2)} s</strong></span>
        <input type="range" min="0.1" max="4" step="0.05" value={durationSeconds} onChange={e=>onDurationChange(Number(e.target.value))}/></label>
      {selected.type==="light-leak"&&<label className="range-control"><span>Warmth <strong>{Math.round(warmth)}%</strong></span>
        <input type="range" min="0" max="100" step="1" value={warmth} onChange={e=>onWarmthChange(Number(e.target.value))}/></label>}
      <div className="transition-edit-actions">
        <button type="button" className="transition-preview-button" onClick={()=>onPreview(selected.id)}>Preview</button>
        <button type="button" className="transition-update-button" onClick={onUpdate}>Update settings</button>
        <button type="button" className="transition-remove-button" onClick={()=>onRemove(selected.id)}>Remove</button>
      </div>
    </div>}
    <div className="transition-applied-section"><div className="inspector-label">APPLIED TRANSITIONS</div>
      {items.length?<div className={`transition-applied-list ${viewMode}`}>{items.map(item=><button key={item.id} type="button"
        className={`transition-applied-item ${viewMode}${item.id===selectedTransitionId?" selected":""}`} onClick={()=>onSelect(item.id)}>
        <span className="transition-applied-copy"><strong>{nameOf(item.type)}</strong><span>{item.fromName} → {item.toName}</span>
          <small>{item.durationSeconds.toFixed(2)} seconds</small></span><span className="transition-applied-open">Edit</span>
      </button>)}</div>:<div className="transition-empty">No transitions yet. Drag a transition preset onto a video track to add it at the nearest clip cut.</div>}
    </div>
  </aside>;
}
