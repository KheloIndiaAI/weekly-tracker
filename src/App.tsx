import { useCallback, useEffect, useState } from "react";
import { Shell } from "./components/shell";
import { api } from "./lib/api";
import { navigate, usePath } from "./lib/router";
import { canAccess, homePath, isPmuId, PMUS, type User } from "./lib/users";
import { LoginPage } from "./pages/login";
import { AdminArea } from "./pages/admin";
import { DocumentViewPage } from "./pages/document-view";
import { PmuAdminView, PmuTabs } from "./pages/pmu-admin-view";
import { TrackerPage } from "./pages/tracker";

type Session = { status: "loading" } | { status: "out" } | { status: "in"; user: User };

export function App() {
  const path = usePath();
  const [session, setSession] = useState<Session>({ status: "loading" });

  useEffect(() => {
    let live = true;
    api<{ user: User }>("/api/me")
      .then(({ user }) => live && setSession({ status: "in", user }))
      .catch(() => live && setSession({ status: "out" }));
    const onSignedOut = () => setSession({ status: "out" });
    window.addEventListener("signed-out", onSignedOut);
    return () => {
      live = false;
      window.removeEventListener("signed-out", onSignedOut);
    };
  }, []);

  const signedIn = useCallback((user: User, next: string) => {
    setSession({ status: "in", user });
    navigate(next, true);
  }, []);

  const signOut = useCallback(async () => {
    await api("/api/logout", "POST").catch(() => null);
    setSession({ status: "out" });
    navigate("/login", true);
  }, []);

  // Sends people to a page they may open.
  const [, segment = "", second = "", third = ""] = path.split("/");
  const onAdminView = second === "admin-view";
  /** A document opened in its own tab, at /view/:pmu/:documentId. */
  const viewing = segment === "view" && isPmuId(second) && third ? { pmu: second, documentId: third } : null;
  const target =
    session.status === "out"
      ? path === "/login"
        ? null
        : `/login${path !== "/" ? `?next=${encodeURIComponent(path + window.location.search)}` : ""}`
      : session.status === "in"
        ? path === "/" || path === "/login"
          ? homePath(session.user)
          : segment === "overview"
            ? session.user.pmu
              ? homePath(session.user)
              : null
            : (isPmuId(segment) && canAccess(session.user, segment)) || (viewing && canAccess(session.user, viewing.pmu))
              ? null
              : homePath(session.user)
        : null;

  useEffect(() => {
    if (target) navigate(target, true);
  }, [target]);

  useEffect(() => {
    document.title = isPmuId(segment) ? `${PMUS[segment].name} · Activity Tracker` : "Activity Tracker";
  }, [segment]);

  if (session.status === "loading" || target) {
    return (
      <div className="flex min-h-dvh items-center justify-center" aria-busy="true">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-line border-t-accent" />
      </div>
    );
  }
  if (session.status === "out") return <LoginPage onSignedIn={signedIn} />;
  if (viewing) return <DocumentViewPage {...viewing} />;

  return (
    <Shell user={session.user} path={path} onSignOut={signOut}>
      {segment === "overview" ? (
        <AdminArea path={path} />
      ) : isPmuId(segment) && session.user.pmu ? (
        <>
          <PmuTabs pmu={segment} view={onAdminView ? "admin" : "sheet"} />
          {/* The sheet stays mounted behind the other page, so changes still being saved aren't lost by switching. */}
          <div hidden={onAdminView}>
            <TrackerPage key={segment} pmu={segment} user={session.user} />
          </div>
          {onAdminView && <PmuAdminView pmu={segment} />}
        </>
      ) : isPmuId(segment) ? (
        <TrackerPage key={segment} pmu={segment} user={session.user} />
      ) : null}
    </Shell>
  );
}
