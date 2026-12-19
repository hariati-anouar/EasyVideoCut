import type { LibraryViewMode } from "./LibraryViewMode";

type Props = {
  mode: LibraryViewMode;
  onChange: (mode: LibraryViewMode) => void;
};

export type { LibraryViewMode } from "./LibraryViewMode";

export default function LibraryViewToggle({ mode, onChange }: Props) {
  return (
    <div className="library-view-toggle" role="group" aria-label="Library view">
      <button
        type="button"
        className={mode === "grid" ? "active" : ""}
        aria-label="Grid view"
        aria-pressed={mode === "grid"}
        title="Grid view"
        onClick={() => onChange("grid")}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <rect x="2.5" y="2.5" width="6" height="6" rx="1" />
          <rect x="11.5" y="2.5" width="6" height="6" rx="1" />
          <rect x="2.5" y="11.5" width="6" height="6" rx="1" />
          <rect x="11.5" y="11.5" width="6" height="6" rx="1" />
        </svg>
      </button>
      <button
        type="button"
        className={mode === "list" ? "active" : ""}
        aria-label="List view"
        aria-pressed={mode === "list"}
        title="List view"
        onClick={() => onChange("list")}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <rect x="2.5" y="3" width="3" height="3" rx=".5" />
          <path d="M8 4.5h9M2.5 9h3v3h-3zM8 10.5h9M2.5 15h3v3h-3zM8 16.5h9" />
        </svg>
      </button>
    </div>
  );
}
