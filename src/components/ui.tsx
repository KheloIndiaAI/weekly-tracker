import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check, X } from "lucide-react";
import { PMUS, type PmuId } from "@/lib/users";

const base =
  "inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-60 min-h-10 px-3.5 select-none";
/** The tick that saves what has been typed in a comment box. */
export function SaveTick({ onSave }: { onSave: () => void }) {
  return (
    <button
      type="button"
      className="inline-flex min-h-8 items-center gap-1 rounded-md bg-accent px-2.5 text-xs font-semibold text-on-accent shadow-sm hover:bg-accent-hover"
      title="Save (Ctrl + Enter)"
      // The text box keeps the focus, so leaving it doesn't save and close it before the click lands.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onSave}
    >
      <Check className="h-4 w-4" aria-hidden /> Save
    </button>
  );
}

export const btn = {
  primary: `${base} bg-accent text-on-accent hover:bg-accent-hover shadow-sm`,
  secondary: `${base} border border-line bg-surface text-ink hover:bg-raised`,
  ghost: `${base} text-muted hover:bg-raised hover:text-ink`,
  danger: `${base} text-danger hover:bg-danger-soft`,
  icon: "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-raised hover:text-ink disabled:opacity-40",
};

export const field = "w-full min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink";
export const card = "rounded-2xl border border-line bg-surface";
export const label = "mb-1 block text-xs font-semibold uppercase tracking-wide text-muted";

export function Logo({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 512 512" className={className} aria-hidden>
      <rect width="512" height="512" rx="112" fill="var(--c-accent)" />
      <rect x="112" y="128" width="288" height="256" rx="28" fill="none" stroke="var(--c-on-accent)" strokeWidth="32" />
      <path d="M112 208h288M208 208v176" stroke="var(--c-on-accent)" strokeWidth="32" />
      <path d="M262 300l26 26 52-58" fill="none" stroke="var(--c-on-accent)" strokeWidth="30" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function PmuBadge({ pmu, size = "md" }: { pmu: PmuId; size?: "sm" | "md" | "lg" }) {
  const { hue, short } = PMUS[pmu];
  const dims = size === "sm" ? "h-6 w-6 text-[10px] rounded-md" : size === "lg" ? "h-11 w-11 text-sm rounded-xl" : "h-8 w-8 text-xs rounded-lg";
  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center font-bold text-white ${dims}`}
      style={{ background: `linear-gradient(135deg, hsl(${hue} 70% 46%), hsl(${hue + 25} 70% 38%))` }}
    >
      {short}
    </span>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-line-strong bg-surface px-4 py-10 text-center">
      <p className="font-semibold">{title}</p>
      {children && <div className="mt-2 text-sm text-muted">{children}</div>}
    </div>
  );
}

/** A side panel on wide screens and a bottom sheet on phones. */
export function Sheet({
  title,
  subtitle,
  onClose,
  canClose = () => true,
  actions,
  toolbar,
  footer,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  /** Buttons beside the close button. */
  actions?: ReactNode;
  /** A row of actions under the title, kept in view while the panel scrolls. */
  toolbar?: ReactNode;
  onClose: () => void;
  canClose?: () => boolean;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  const tryClose = () => {
    if (canClose()) onClose();
  };

  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-label={title}
      onCancel={(event) => {
        if (event.target !== ref.current) return;
        event.preventDefault();
        tryClose();
      }}
      onMouseDown={(event) => {
        if (event.target === ref.current) tryClose();
      }}
    >
      <div className="flex min-h-full flex-col">
        <div className="sticky top-0 z-10 border-b border-line bg-surface/95 px-4 pb-3 pt-2 backdrop-blur sm:px-6 sm:pt-4">
          <div aria-hidden className="mx-auto mb-2 h-1 w-10 rounded-full bg-line md:hidden" />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold leading-tight">{title}</h2>
              {subtitle && <div className="mt-0.5 text-sm text-muted">{subtitle}</div>}
            </div>
            {/* Close comes first in the page, so opening the panel never lands the keyboard on another action. */}
            <div className="-mr-2 -mt-1 flex shrink-0 flex-row-reverse items-center gap-1.5">
              <button type="button" className={btn.icon} onClick={tryClose} aria-label="Close">
                <X className="h-5 w-5" />
              </button>
              {actions}
            </div>
          </div>
          {toolbar && <div className="-mx-1 mt-2">{toolbar}</div>}
        </div>
        <div className="flex-1 px-4 py-4 sm:px-6">{children}</div>
        {footer && (
          <div className="sticky bottom-0 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur sm:px-6">{footer}</div>
        )}
      </div>
    </dialog>
  );
}

/** A button that opens a small list of actions. */
export function Menu({
  label,
  icon,
  className = btn.secondary,
  align = "right",
  children,
}: {
  label: ReactNode;
  icon?: ReactNode;
  className?: string;
  align?: "left" | "right";
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  // A menu whose button is near the middle of a phone's screen would hang off one side, so it is slid back on.
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    const { left, right } = element.getBoundingClientRect();
    const shift = left < 8 ? 8 - left : Math.min(0, document.documentElement.clientWidth - 8 - right);
    if (shift) element.style.translate = `${shift}px 0`;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button type="button" className={className} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {icon}
        {label}
      </button>
      {open && (
        <div
          ref={panel}
          role="menu"
          className={`animate-rise absolute z-40 mt-1.5 min-w-56 rounded-xl border border-line bg-surface p-1.5 shadow-xl ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function MenuItem({
  icon,
  children,
  onClick,
  danger,
  disabled,
}: {
  icon: ReactNode;
  children: ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={`flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium transition-colors disabled:opacity-50 ${
        danger ? "text-danger hover:bg-danger-soft" : "text-ink hover:bg-raised"
      }`}
    >
      <span className="text-muted [&>svg]:h-4 [&>svg]:w-4">{icon}</span>
      {children}
    </button>
  );
}

/** Segmented two- or three-way switch. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label: aria,
}: {
  value: T;
  options: { value: T; label: ReactNode; title?: string }[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={aria} className="inline-flex rounded-lg border border-line bg-raised p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          title={option.title}
          onClick={() => onChange(option.value)}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-muted transition-colors aria-checked:bg-surface aria-checked:text-ink aria-checked:shadow-sm"
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
