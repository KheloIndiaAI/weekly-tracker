/** Allows only a path on this site, so a crafted login link can't send people elsewhere or run a script. */
export function safePath(next: string | null): string {
  if (!next || !next.startsWith("/")) return "/";
  try {
    const url = new URL(next, "https://app.invalid");
    // "/.//host" resolves to the path "//host", which a browser then reads as another site.
    const local = url.origin === "https://app.invalid" && !url.pathname.startsWith("//");
    return local ? url.pathname + url.search + url.hash : "/";
  } catch {
    return "/";
  }
}
