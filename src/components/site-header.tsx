import { Link } from "@tanstack/react-router";
import { useAccount } from "./session-provider";
import { homeFor } from "@/lib/local/auth";
import { SkipLink } from "./portal/shell-parts";

const nav = [
  { to: "/apps", label: "Apps" },
  { to: "/search", label: "Search" },
] as const;

export function SiteHeader() {
  const user = useAccount();
  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 pt-[var(--safe-top)] backdrop-blur-xl">
      <SkipLink />
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-[var(--page-pad)]">
        <Link to="/" className="inline-flex min-h-11 shrink-0 items-center font-display text-xl tracking-tight text-foreground">
          Store<span className="text-primary">verse</span>
        </Link>
        <nav aria-label="Site" className="flex min-w-0 items-center gap-0.5 sm:gap-1">
          {nav.map((n) => (
            <Link
              key={n.to}
              to={n.to}
              className="inline-flex min-h-11 items-center rounded-full px-3 py-2 text-sm text-muted-foreground transition hover:text-foreground sm:px-4"
              activeProps={{ className: "inline-flex min-h-11 items-center rounded-full px-3 py-2 text-sm bg-secondary text-foreground sm:px-4" }}
            >
              {n.label}
            </Link>
          ))}
          {user ? <Link to={homeFor(user.role)} className="btn-primary ml-1 min-h-11 whitespace-nowrap px-4 py-2 text-sm sm:ml-2 sm:px-5"><span className="hidden sm:inline">Open&nbsp;</span>Workspace</Link>
            : <Link to="/login" search={{ role: 'manager' }} className="btn-primary ml-1 min-h-11 px-4 py-2 text-sm sm:ml-2 sm:px-5">Login</Link>}
        </nav>
      </div>
    </header>
  );
}
