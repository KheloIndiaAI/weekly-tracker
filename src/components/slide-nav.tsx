// Getting about a deck, in the editor and the slideshow alike: the number that can be typed over, and the bar that
// shows how far along it is.
import { useState } from "react";

/** "3 / 25", where the 3 can be typed over to go straight to a slide. */
export function SlideNumber({ index, total, onGo, className }: { index: number; total: number; onGo: (index: number) => void; className: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const wanted = Number.parseInt(draft ?? "", 10);
    setDraft(null);
    if (Number.isFinite(wanted)) onGo(Math.max(0, Math.min(total - 1, wanted - 1)));
  };
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-medium tabular-nums">
      <input
        inputMode="numeric"
        aria-label="Slide number"
        title="Type a slide number and press Enter"
        className={`w-12 rounded-md border px-1 py-1 text-center ${className}`}
        value={draft ?? String(index + 1)}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setDraft(event.target.value.replace(/\D/g, ""))}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") {
            event.stopPropagation();
            setDraft(null);
          }
        }}
      />
      / {total}
    </span>
  );
}

export function Progress({ index, total, className = "bg-raised" }: { index: number; total: number; className?: string }) {
  return (
    <div role="progressbar" aria-label="Progress through the slides" aria-valuemin={1} aria-valuemax={total} aria-valuenow={index + 1} className={`h-1 overflow-hidden rounded-full ${className}`}>
      <div className="h-full bg-accent transition-[width]" style={{ width: `${((index + 1) / total) * 100}%` }} />
    </div>
  );
}
