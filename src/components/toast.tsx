import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";

interface ToastState {
  id: number;
  message: string;
  tone: "info" | "error";
  undo?: () => void;
}

interface ToastApi {
  show: (message: string, undo?: () => void) => void;
  fail: (err: unknown) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error("useToast must be used inside ToastProvider");
  return api;
}

export const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong. Try again.");

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const count = useRef(0);

  const show = useCallback((message: string, undo?: () => void) => {
    setToast({ id: ++count.current, message, tone: "info", undo });
  }, []);
  const fail = useCallback((err: unknown) => {
    setToast({ id: ++count.current, message: messageOf(err), tone: "error" });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.undo || toast.tone === "error" ? 10_000 : 4_000);
    return () => clearTimeout(timer);
  }, [toast]);

  const api = useMemo(() => ({ show, fail }), [show, fail]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        role="status"
        className="no-print pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[60] flex justify-center px-4 md:bottom-6"
      >
        {toast && (
          <div
            key={toast.id}
            className={`animate-rise pointer-events-auto flex max-w-md items-center gap-2 rounded-xl py-1.5 pl-4 pr-1.5 text-sm shadow-lg ${
              toast.tone === "error" ? "bg-danger-soft text-danger" : "bg-ink text-page"
            }`}
          >
            <span className="min-w-0 break-words py-1.5">{toast.message}</span>
            {toast.undo && (
              <button
                type="button"
                className="min-h-9 rounded-lg px-3 font-semibold underline underline-offset-4"
                onClick={() => {
                  toast.undo?.();
                  setToast(null);
                }}
              >
                Undo
              </button>
            )}
            <button type="button" aria-label="Dismiss" className="p-2" onClick={() => setToast(null)}>
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}
