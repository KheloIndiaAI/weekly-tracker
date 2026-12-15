import { useEffect, useState, type ReactNode } from "react";
import { Download, LayoutDashboard, LogOut, Monitor, Moon, ShieldCheck, Sun } from "lucide-react";
import { navigate } from "@/lib/router";
import { readTheme, saveTheme, watchTheme, type Theme } from "@/lib/theme";
import { PMUS, pmusFor, type User } from "@/lib/users";
import { isInstalled, requestInstall } from "@/lib/install";
import { GlobalSearch } from "./global-search";
import { InstallPrompt } from "./install-prompt";
import { NotificationBell } from "./notification-bell";
import { ToastProvider } from "./toast";
import { btn, Logo, Menu, MenuItem, PmuBadge } from "./ui";

const THEME_ICON = { system: Monitor, light: Sun, dark: Moon };
const NEXT_THEME: Record<Theme, Theme> = { system: "light", light: "dark", dark: "system" };

function ThemeButton() {
  const [theme, setTheme] = useState<Theme>("system");
  useEffect(() => {
    const sync = () => setTheme(readTheme());
    sync();
    return watchTheme(sync);
  }, []);
  const Icon = THEME_ICON[theme];
  return (
    <button
      type="button"
      className={btn.icon}
      title={`Theme: ${theme}`}
      aria-label={`Theme: ${theme}. Change theme`}
      onClick={() => saveTheme(NEXT_THEME[theme])}
    >
      <Icon className="h-4.5 w-4.5" aria-hidden />
    </button>
  );
}

function Link({ href, className, children, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a
      href={href}
      className={className}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        navigate(href);
      }}
      {...rest}
    >
      {children}
    </a>
  );
}

export function Shell({
  user,
  path: pathname,
  onSignOut,
  children,
}: {
  user: User;
  path: string;
  onSignOut: () => void;
  children: ReactNode;
}) {
  const links = [
    ...(user.pmu ? [] : [{ href: "/overview", label: "Overview", badge: <LayoutDashboard className="h-4 w-4" aria-hidden /> }]),
    ...pmusFor(user).map((pmu) => ({ href: `/${pmu}`, label: PMUS[pmu].name, badge: <PmuBadge pmu={pmu} size="sm" /> })),
  ];
  const showTabs = links.length > 1;

  return (
    <ToastProvider>
      <InstallPrompt />
      <header className="no-print sticky top-0 z-30 border-b border-line bg-surface/90 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1800px] items-center gap-3 px-3 sm:px-5">
          <Link href={links[0].href} className="flex shrink-0 items-center gap-2.5 whitespace-nowrap font-semibold">
            <Logo className="h-8 w-8" />
            <span className="hidden sm:max-md:inline lg:inline">Activity Tracker</span>
          </Link>

          {showTabs && (
            <nav aria-label="PMUs" className="ml-3 hidden shrink-0 items-center gap-1 md:flex">
              {links.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={pathname === link.href || (link.href === "/overview" && pathname.startsWith("/overview/")) ? "page" : undefined}
                  className="flex min-h-9 items-center gap-2 whitespace-nowrap rounded-lg px-3 text-sm font-medium text-muted transition-colors hover:bg-raised hover:text-ink aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent-ink"
                >
                  {link.badge}
                  {link.label}
                </Link>
              ))}
            </nav>
          )}

          <div className="ml-auto flex min-w-0 items-center justify-end gap-1">
            {!user.pmu && <GlobalSearch />}
            {user.pmu && <NotificationBell pmu={user.pmu} />}
            <ThemeButton />
            <Menu
              className="flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-medium hover:bg-raised"
              icon={
                user.pmu ? (
                  <PmuBadge pmu={user.pmu} size="sm" />
                ) : (
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-ink text-page">
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
                  </span>
                )
              }
              label={<span className="max-w-28 truncate">{user.name}</span>}
            >
              {(close) => (
                <>
                  <p className="px-3 pb-2 pt-1.5 text-xs text-muted">
                    Signed in as <span className="font-semibold text-ink">{user.name}</span>
                    <br />
                    {user.pmu ? `${PMUS[user.pmu].name} PMU` : "All three PMUs"}
                  </p>
                  {!isInstalled() && (
                    <MenuItem
                      icon={<Download />}
                      onClick={() => {
                        close();
                        requestInstall();
                      }}
                    >
                      Install app
                    </MenuItem>
                  )}
                  <MenuItem
                    icon={<LogOut />}
                    onClick={() => {
                      close();
                      onSignOut();
                    }}
                  >
                    Sign out
                  </MenuItem>
                </>
              )}
            </Menu>
          </div>
        </div>
      </header>

      <main
        className={`mx-auto max-w-[1800px] px-3 pt-4 sm:px-5 sm:pt-5 ${
          showTabs ? "pb-[calc(6rem+env(safe-area-inset-bottom))]" : "pb-24"
        } md:pb-10`}
      >
        {children}
      </main>

      {showTabs && (
        <nav
          aria-label="PMUs"
          className="no-print fixed inset-x-0 bottom-0 z-30 grid border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
          style={{ gridTemplateColumns: `repeat(${links.length}, minmax(0, 1fr))` }}
        >
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={pathname === link.href || (link.href === "/overview" && pathname.startsWith("/overview/")) ? "page" : undefined}
              className="group flex min-h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium text-muted aria-[current=page]:text-accent-ink"
            >
              <span className="rounded-full px-3 py-0.5 transition-colors group-aria-[current=page]:bg-accent-soft">
                {link.badge}
              </span>
              {link.label}
            </Link>
          ))}
        </nav>
      )}
    </ToastProvider>
  );
}
