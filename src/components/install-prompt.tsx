import { useEffect, useState } from "react";
import { Download, EllipsisVertical, Share, X } from "lucide-react";
import {
  canOfferNow,
  installEvent,
  isInAppBrowser,
  isIos,
  markInstalled,
  markOffered,
  onInstallChange,
  platform,
  type Platform,
} from "@/lib/install";
import { btn, Logo } from "./ui";

const DELAY_MS = 2500;

type View = { kind: "offer" } | { kind: "steps"; platform: Platform; inApp: boolean };

/** How to install when the browser can't be asked to. */
function Steps({ platform: kind, inApp }: { platform: Platform; inApp: boolean }) {
  if (inApp) {
    return <p className="mt-0.5 text-sm text-muted">This page is open inside another app. Open the link in {kind === "ios" ? "Safari" : "Chrome"} first, then choose Install app from its menu.</p>;
  }
  if (kind === "ios") {
    return (
      <p className="mt-0.5 text-sm text-muted">
        Tap <Share className="mx-0.5 inline h-4 w-4 align-text-bottom" aria-label="Share" /> (Share) in your browser, then <strong>Add to Home Screen</strong>.
      </p>
    );
  }
  if (kind === "android") {
    return (
      <p className="mt-0.5 text-sm text-muted">
        Tap <EllipsisVertical className="mx-0.5 inline h-4 w-4 align-text-bottom" aria-label="Menu" /> at the top right of Chrome, then <strong>Install app</strong> (or <strong>Add to Home screen</strong>).
      </p>
    );
  }
  return <p className="mt-0.5 text-sm text-muted">Click the install icon at the right end of the address bar, or open the browser menu and choose <strong>Install Activity Tracker</strong>.</p>;
}

/**
 * "Install as an app". Offered one time only on its own, and never to someone who has already installed it.
 * The account menu's "Install app" opens it again on request, with the right steps for the phone's browser.
 */
export function InstallPrompt() {
  const [view, setView] = useState<View | null>(null);

  useEffect(() => {
    let timer = 0;
    const consider = () => {
      if (view || timer || !canOfferNow()) return;
      // iPhones have no install button to offer, so they get the steps. Everything else waits for the browser's own prompt.
      const kind: "offer" | "steps" | null = installEvent() ? "offer" : isIos() ? "steps" : null;
      if (!kind) return;
      timer = window.setTimeout(() => {
        timer = 0;
        // Checked again here: it may have been installed, or offered by another tab, while waiting.
        if (!canOfferNow()) return;
        markOffered();
        setView(kind === "offer" ? { kind } : { kind, platform: "ios", inApp: isInAppBrowser() });
      }, DELAY_MS);
    };
    consider();
    const stop = onInstallChange(() => {
      if (!canOfferNow()) setView((now) => (now?.kind === "offer" ? null : now));
      consider();
    });
    return () => {
      stop();
      window.clearTimeout(timer);
    };
  }, [view]);

  // From the account menu: the browser's prompt if there is one, otherwise the steps.
  useEffect(() => {
    const onRequest = () => {
      if (installEvent()) void install();
      else setView({ kind: "steps", platform: platform(), inApp: isInAppBrowser() });
    };
    addEventListener("wt-install-help", onRequest);
    return () => removeEventListener("wt-install-help", onRequest);
  }, []);

  useEffect(() => {
    if (!view) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setView(null);
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [view]);

  async function install() {
    const event = installEvent();
    setView(null);
    if (!event) return;
    try {
      await event.prompt();
      if ((await event.userChoice).outcome === "accepted") markInstalled();
    } catch {
      /* the browser refused to show it; the menu's steps still work */
    }
  }

  if (!view) return null;
  const offer = view.kind === "offer";

  return (
    <div
      role="dialog"
      aria-label="Install Activity Tracker"
      className="no-print fixed inset-x-3 top-[calc(3.5rem+env(safe-area-inset-top)+0.5rem)] z-40 mx-auto max-w-md rounded-2xl border border-line bg-surface p-4 shadow-lg sm:left-auto sm:right-4"
    >
      <button type="button" className={`${btn.icon} absolute right-1 top-1 h-9 w-9`} aria-label="Close" onClick={() => setView(null)}>
        <X className="h-4 w-4" aria-hidden />
      </button>
      <div className="flex items-start gap-3 pr-8">
        <Logo className="h-11 w-11 shrink-0" />
        <div className="min-w-0">
          <p className="font-semibold">Install Activity Tracker</p>
          {view.kind === "offer" ? (
            <p className="mt-0.5 text-sm text-muted">Open it like an app, straight from your home screen or desktop. It won&apos;t be offered again.</p>
          ) : (
            <Steps platform={view.platform} inApp={view.inApp} />
          )}
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        {offer && (
          <button type="button" className={`${btn.primary} min-h-11 flex-1`} onClick={() => void install()}>
            <Download className="h-4 w-4" aria-hidden /> Install
          </button>
        )}
        <button type="button" className={`${offer ? btn.ghost : btn.primary} min-h-11 ${offer ? "" : "flex-1"}`} onClick={() => setView(null)}>
          {offer ? "Not now" : "Got it"}
        </button>
      </div>
    </div>
  );
}
