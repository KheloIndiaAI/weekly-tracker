import { useEffect, useState } from "react";
import { Eye, EyeOff, LockKeyhole, UserRound } from "lucide-react";
import { btn, field, Logo, PmuBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { safePath } from "@/lib/safe-path";
import { PMU_IDS, PMUS, type User } from "@/lib/users";

const LAST_ID = "last-login-id";

export function LoginPage({ onSignedIn }: { onSignedIn: (user: User, next: string) => void }) {
  const [loginId, setLoginId] = useState(() => localStorage.getItem(LAST_ID) ?? "");
  const [password, setPassword] = useState("");
  const [reveal, setReveal] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    document.getElementById(loginId ? "password" : "login-id")?.focus();
    // Only on first show.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!loginId.trim()) return setError("Enter your login ID.");
    if (!password) return setError("Enter your password.");
    setSubmitting(true);
    setError("");
    try {
      const { user, home } = await api<{ user: User; home: string }>("/api/login", "POST", { user: loginId, password });
      localStorage.setItem(LAST_ID, user.id);
      const next = new URLSearchParams(window.location.search).get("next");
      onSignedIn(user, next ? safePath(next) : home);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Signing in didn't work. Try again.");
      setSubmitting(false);
    }
  }

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden px-4 py-10">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(55rem 28rem at 0% -10%, color-mix(in srgb, var(--c-accent) 20%, transparent), transparent), radial-gradient(40rem 28rem at 100% 110%, color-mix(in srgb, hsl(24 90% 55%) 16%, transparent), transparent)",
        }}
      />
      <div className="relative w-full max-w-sm">
        <form onSubmit={submit} className="rounded-3xl border border-line bg-surface p-6 shadow-xl sm:p-8">
          <Logo className="h-12 w-12" />
          <h1 className="mt-4 text-2xl font-semibold tracking-tight">Activity Tracker</h1>
          <p className="mt-1 text-sm text-muted">Priority activities, week by week.</p>

          <label htmlFor="login-id" className="mb-1.5 mt-7 block text-sm font-medium">
            Login ID
          </label>
          <div className="relative">
            <UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
            <input
              id="login-id"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={loginId}
              onChange={(event) => setLoginId(event.target.value)}
              className={`${field} min-h-12 pl-9`}
            />
          </div>

          <label htmlFor="password" className="mb-1.5 mt-4 block text-sm font-medium">
            Password
          </label>
          <div className="relative">
            <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
            <input
              id="password"
              type={reveal ? "text" : "password"}
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={`${field} min-h-12 pl-9 pr-11`}
            />
            <button
              type="button"
              className={`${btn.icon} absolute right-1 top-1/2 -translate-y-1/2`}
              aria-label={reveal ? "Hide password" : "Show password"}
              onClick={() => setReveal((v) => !v)}
            >
              {reveal ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          {error && (
            <p role="alert" className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
              {error}
            </p>
          )}
          <button type="submit" disabled={submitting} className={`${btn.primary} mt-6 min-h-12 w-full text-base`}>
            {submitting ? "Signing in…" : "Sign in"}
          </button>
        </form>
        <div className="mt-5 flex items-center justify-center gap-4 text-xs text-muted">
          {PMU_IDS.map((pmu) => (
            <span key={pmu} className="flex items-center gap-1.5">
              <PmuBadge pmu={pmu} size="sm" />
              {PMUS[pmu].name}
            </span>
          ))}
        </div>
      </div>
    </main>
  );
}
