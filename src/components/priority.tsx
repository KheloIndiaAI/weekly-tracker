import { Star } from "lucide-react";

/** The admin's star: adds a task to today's priorities, or takes it off. */
export function StarButton({
  marked,
  task,
  onToggle,
  small = false,
  className = "",
}: {
  marked: boolean;
  task: string;
  onToggle: () => void;
  /** Fits beside a row number. */
  small?: boolean;
  className?: string;
}) {
  const hint = marked ? "Remove from today's priorities" : "Add to today's priorities";
  return (
    <button
      type="button"
      aria-pressed={marked}
      aria-label={`${hint}: ${task}`}
      title={hint}
      // The row or card around the star opens on click and on Enter; the star must not.
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      onKeyDown={(event) => event.stopPropagation()}
      className={`group/star no-print inline-flex shrink-0 items-center justify-center rounded-md transition-colors hover:bg-raised hover:text-warn ${small ? "h-6 w-6" : "h-8 w-8"} ${marked ? "text-warn" : "text-muted"} ${className}`}
    >
      {/* A small lift and turn on hover says the star can be clicked. */}
      <Star
        className={`h-4 w-4 transition-transform duration-200 ease-out motion-safe:group-hover/star:scale-115 motion-safe:group-hover/star:-rotate-12 ${marked ? "fill-current" : ""}`}
        aria-hidden
      />
    </button>
  );
}

/** Shows a PMU that a task is one of today's priorities. Only the admin's star can be clicked. */
export const PriorityMark = () => <Star className="h-4 w-4 shrink-0 fill-current text-warn" role="img" aria-label="Today's priority" />;
