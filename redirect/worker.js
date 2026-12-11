const NEW_ORIGIN = "https://wt.ir-module.workers.dev";

// Replaces the old app's service worker: it deletes the saved files, removes itself and reloads open pages,
// which then follow the redirect. A service worker script cannot be redirected, so it is answered here.
const CLEANUP_SW = `
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
      .then(() => self.registration.unregister())
      .then(() => self.clients.matchAll({ type: "window" }))
      .then((pages) => pages.forEach((page) => page.navigate(page.url)))
  );
});
`;

export default {
  fetch(request) {
    const { pathname, search } = new URL(request.url);
    if (pathname === "/sw.js") {
      return new Response(CLEANUP_SW, { headers: { "Content-Type": "text/javascript", "Cache-Control": "no-cache" } });
    }
    // The path and query go along, so a bookmark to a sheet or a week still opens it.
    return Response.redirect(NEW_ORIGIN + pathname + search, 302);
  },
};
