// What can be done with the rows picked by their numbers, in a bar at the foot of the screen.
import { ArrowDown, ArrowUp, CircleCheck, Copy, Trash2, X, type LucideIcon } from "lucide-react";
import type { Section } from "@/lib/sheet";

function BarButton({ icon: Icon, label, danger = false, onClick }: { icon: LucideIcon; label: string; danger?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg hover:bg-raised ${danger ? "text-danger" : "text-ink"}`}
      onClick={onClick}
    >
      <Icon className="h-4 w-4" aria-hidden />
    </button>
  );
}

export function SelectionBar({
  count,
  noun = "row",
  groups,
  allDone,
  onMove,
  onMoveToGroup,
  onDuplicate,
  onToggleDone,
  onDelete,
  onClear,
}: {
  /** How many rows are picked. */
  count: number;
  /** What they are called where they were picked. */
  noun?: "row" | "slide";
  groups: Section[];
  allDone: boolean;
  onMove: (step: -1 | 1) => void;
  onMoveToGroup: (sectionId: string) => void;
  onDuplicate: () => void;
  onToggleDone: () => void;
  onDelete: () => void;
  onClear: () => void;
}) {
  return (
    <>
      {/* Room to scroll the last row out from behind the bar. */}
      <div aria-hidden className="no-print h-16" />
      <div
        role="toolbar"
        aria-label={`Picked ${noun}s`}
        data-keeps-selection
        className="no-print fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] left-1/2 z-40 flex max-w-[calc(100vw-1rem)] -translate-x-1/2 items-center gap-1 rounded-2xl border border-line bg-surface p-1.5 shadow-xl max-md:bottom-[calc(5rem+env(safe-area-inset-bottom))] max-md:w-max max-md:flex-wrap max-md:justify-center"
      >
        <span className="whitespace-nowrap px-2 text-sm font-semibold" aria-live="polite">
          {count} {count === 1 ? noun : `${noun}s`}
        </span>
        <BarButton icon={ArrowUp} label="Move up" onClick={() => onMove(-1)} />
        <BarButton icon={ArrowDown} label="Move down" onClick={() => onMove(1)} />
        <select
          aria-label="Move to group"
          className="h-9 w-36 min-w-0 rounded-lg border border-line bg-surface px-1 text-sm text-ink"
          value=""
          onChange={(event) => onMoveToGroup(event.target.value)}
        >
          <option value="" disabled>
            Move to group…
          </option>
          {groups.map((group) => (
            <option key={group.id} value={group.id}>
              {group.component.replace(/\*\*/g, "")}
            </option>
          ))}
        </select>
        <BarButton icon={Copy} label="Duplicate" onClick={onDuplicate} />
        <BarButton icon={CircleCheck} label={allDone ? "Mark not done" : "Mark done"} onClick={onToggleDone} />
        <BarButton icon={Trash2} label="Delete" danger onClick={onDelete} />
        <span aria-hidden className="h-6 w-px bg-line" />
        <BarButton icon={X} label="Clear selection (Esc)" onClick={onClear} />
      </div>
    </>
  );
}
