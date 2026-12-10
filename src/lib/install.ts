// "Install as an app": the prompt is offered a single time, and never once the app is installed.
const OFFERED_KEY = "wt-install-offered";
const INSTALLED_KEY = "wt-installed";

/** The browser's install prompt (Chrome, Edge and Android), which isn't in TypeScript's types. */
export interface InstallEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export type Offer = "native" | "ios";

/** True when the app is already running as an installed app rather than in a browser tab. */
export const isStandalone = (): boolean =>
  matchMedia("(display-mode: standalone)").matches ||
  matchMedia("(display-mode: window-controls-overlay)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** iPhone and iPad browsers can't be asked to install; people must use Share, then Add to Home Screen. */
export const isIos = (): boolean => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/** A browser built into another app (WhatsApp, Gmail, Facebook...), which can't install anything. */
export const isInAppBrowser = (): boolean => {
  const ua = navigator.userAgent;
  return /FBAN|FBAV|Instagram|Line\/|MicroMessenger|Snapchat|; wv\)/.test(ua) || (isIos() && !/Safari/.test(ua));
};

export type Platform = "ios" | "android" | "desktop";
export const platform = (): Platform => (isIos() ? "ios" : /Android/.test(navigator.userAgent) ? "android" : "desktop");

/** True once the app has been installed (or is running as the installed app). */
export const isInstalled = (): boolean => isStandalone() || read(INSTALLED_KEY);

/** Asks for the install help to open: the browser's own prompt when it gave us one, otherwise the steps. */
export const requestInstall = () => window.dispatchEvent(new Event("wt-install-help"));

const read = (key: string): boolean => {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
};
const write = (key: string) => {
  try {
    localStorage.setItem(key, "1");
  } catch {
    /* private browsing: the prompt may come back, which is better than never working */
  }
};

/** Whether to show the prompt now: not installed, not running installed, and not shown before. */
export function mayOffer({ standalone, installed, offered }: { standalone: boolean; installed: boolean; offered: boolean }): boolean {
  return !standalone && !installed && !offered;
}

export const markOffered = () => write(OFFERED_KEY);
export const markInstalled = () => write(INSTALLED_KEY);
export const canOfferNow = (): boolean => mayOffer({ standalone: isStandalone(), installed: read(INSTALLED_KEY), offered: read(OFFERED_KEY) });

// The browser sends its install event once, early, so it is caught here and kept for the prompt.
let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
let watching = false;

export const installEvent = () => deferred;
export const onInstallChange = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export function watchInstall() {
  if (watching || typeof window === "undefined") return;
  watching = true;
  if (isStandalone()) markInstalled();
  window.addEventListener("beforeinstallprompt", (event) => {
    // Hold it back, so the browser's own banner doesn't appear on every visit.
    event.preventDefault();
    deferred = event as InstallEvent;
    listeners.forEach((fn) => fn());
  });
  window.addEventListener("appinstalled", () => {
    markInstalled();
    deferred = null;
    listeners.forEach((fn) => fn());
  });
}

export function registerServiceWorker() {
  if (!("serviceWorker" in navigator) || !import.meta.env.PROD) return;
  addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
