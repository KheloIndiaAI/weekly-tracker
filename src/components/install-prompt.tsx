import { useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";
import { canOfferNow, installEvent, isIosSafari, markInstalled, markOffered, onInstallChange, type Offer } from "@/lib/install";
import { btn, Logo } from "./ui";

const DELAY_MS = 2500;

/** Offers "Install as an app" one time only, and never to someone who has already installed it. */
export function InstallPrompt() {
  const [offer, setOffer] = useState<Offer | null>(null);

  useEffect(() => {
    let timer = 0;
    const consider = () => {
      if (offer || timer || !canOfferNow()) return;
      const kind: Offer | null = installEvent() ? "native" : isIosSafari() ? "ios" : null;
      if (!kind) return;
      timer = window.setTimeout(() => {
        timer = 0;
        // Checked again here: it may have been installed, or offered by another tab, while waiting.
        if (!canOfferNow()) return;
        markOffered();
        setOffer(kind);
      }, DELAY_MS);
    };
    consider();
    const stop = onInstallChange(() => {
      if (!canOfferNow()) setOffer(null);
      consider();
    });
    return () => {
      stop();
      window.clearTimeout(timer);
    };
  }, [offer]);

  useEffect(() => {
    if (!offer) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOffer(null);
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [offer]);

  if (!offer) return null;

  const install = async () => {
    const event = installEvent();
    setOffer(null);
    if (!event) return;
    try {
      await event.prompt();
      if ((await event.userChoice).outcome === "accepted") markInstalled();
    } catch {
      /* the browser refused to show it; the address bar's install button still works */
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Install Weekly Tracker"
      className="no-print fixed inset-x-3 top-[calc(3.5rem+env(safe-area-inset-top)+0.5rem)] z-40 mx-auto max-w-md rounded-2xl border border-line bg-surface p-4 shadow-lg sm:left-auto sm:right-4"
    >
      <button type="button" className={`${btn.icon} absolute right-1 top-1 h-9 w-9`} aria-label="Close" onClick={() => setOffer(null)}>
        <X className="h-4 w-4" aria-hidden />
      </button>
      <div className="flex items-start gap-3 pr-8">
        <Logo className="h-11 w-11 shrink-0" />
        <div className="min-w-0">
          <p className="font-semibold">Install Weekly Tracker</p>
          {offer === "native" ? (
            <p className="mt-0.5 text-sm text-muted">Open it like an app, straight from your home screen or desktop. It won&apos;t be offered again.</p>
          ) : (
            <p className="mt-0.5 text-sm text-muted">
              Tap <Share className="mx-0.5 inline h-4 w-4 align-text-bottom" aria-label="Share" /> in Safari, then <strong>Add to Home Screen</strong>. It won&apos;t be offered again.
            </p>
          )}
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        {offer === "native" && (
          <button type="button" className={`${btn.primary} min-h-11 flex-1`} onClick={() => void install()}>
            <Download className="h-4 w-4" aria-hidden /> Install
          </button>
        )}
        <button type="button" className={`${offer === "native" ? btn.ghost : btn.primary} min-h-11 ${offer === "native" ? "" : "flex-1"}`} onClick={() => setOffer(null)}>
          {offer === "native" ? "Not now" : "Got it"}
        </button>
      </div>
    </div>
  );
}
