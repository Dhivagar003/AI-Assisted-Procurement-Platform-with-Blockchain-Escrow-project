import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Search, BriefcaseBusiness, Store, Bike, ScanSearch, ArrowRight, CheckCircle2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { SiteHeader } from "@/components/site-header";
import { getUser, homeFor, rememberedAccount, switchToRememberedAccount } from "@/lib/local/auth";
import { pickRole } from "@/lib/theme";
import type { LoginRole } from "@/lib/business-rules";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Storeverse — Business apps for every trade" },
      { name: "description", content: "Managers source from nearby vendors, vendors quote and supply, delivery partners deliver — one portal for every trade." },
      { property: "og:title", content: "Storeverse — Business apps for every trade" },
      { property: "og:description", content: "Managers source from nearby vendors, vendors quote and supply, delivery partners deliver — one portal for every trade." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

const steps = [
  ["01", "Pick your role", "Manager, Vendor, Delivery Partner or Ledger auditor — each gets its own workspace."],
  ["02", "Sign in once", "You stay signed in until you log out."],
  ["03", "Work together", "Requests, quotes, invoices and deliveries flow between roles."],
];

const roles = [
  { role: "manager", label: "Manager", desc: "Run your business and source from vendors.", Icon: BriefcaseBusiness },
  { role: "vendor", label: "Vendor", desc: "Supply businesses, quote and manage orders.", Icon: Store },
  { role: "delivery", label: "Delivery Partner", desc: "Pick up and deliver orders near you.", Icon: Bike },
  { role: "auditor", label: "Ledger auditor", desc: "Read-only checks on hashes and blocks. No names or prices.", Icon: ScanSearch },
] as const;

function Index() {
  const [q, setQ] = useState("");
  const [hover, setHover] = useState<LoginRole | null>(null);
  const [locked, setLocked] = useState<LoginRole | null>(null);
  const [signedIn, setSignedIn] = useState<Record<string, string>>({});
  const navigate = useNavigate();

  useEffect(() => {
    // Home starts in the neutral brand colour unless this window is signed in.
    if (!getUser()) pickRole(null);
    setSignedIn(Object.fromEntries(roles.flatMap(r => { const a = rememberedAccount(r.role); return a ? [[r.role, a.email]] : []; })));
  }, []);

  // Touch has no hover: the first tap previews a role (tap again or "Continue" to open it, tap outside to close).
  const [tapped, setTapped] = useState<LoginRole | null>(null);
  const pointer = useRef<string>("mouse");
  const cards = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!tapped) return;
    const outside = (e: PointerEvent) => { if (!cards.current?.contains(e.target as Node)) setTapped(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setTapped(null); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", esc); };
  }, [tapped]);
  const preview = locked ?? tapped ?? hover;
  function onCard(role: LoginRole) {
    const touch = pointer.current === "touch" || pointer.current === "pen";
    if (touch && tapped !== role) { setTapped(role); return; }
    void choose(role);
  }
  async function choose(role: LoginRole) {
    setLocked(role);
    pickRole(role);
    const remembered = rememberedAccount(role);
    if (remembered) { switchToRememberedAccount(remembered.id); await navigate({ to: homeFor(role) }); }
    else await navigate({ to: "/login", search: { role } });
  }

  return (
    <div className={`role-transition min-h-dvh bg-role-wash ${preview ? `preview-${preview}` : "preview-neutral"}`}>
      <SiteHeader />
      <main id="main-content" tabIndex={-1} className="focus:outline-none">
      <section className="mx-auto max-w-4xl px-[var(--page-pad)] pb-[clamp(2.5rem,6vw,4rem)] pt-[clamp(2.5rem,8vw,5rem)] text-center">
        <p className="mb-6 inline-block rounded-full border border-border bg-card/60 px-4 py-1.5 text-xs uppercase tracking-[0.25em] text-muted-foreground">
          Business workspaces for every trade
        </p>
        <h1 className="font-display text-[clamp(2.25rem,1.2rem+5vw,4.5rem)] leading-[1.05] text-foreground">
          The right app for <span className="text-gradient">every trade.</span>
        </h1>
        <p className="mx-auto mt-6 max-w-xl text-[clamp(1rem,0.9rem+0.5vw,1.125rem)] text-muted-foreground">
          From goldsmiths to supermarkets — find the tool built for how your business works.
        </p>
        <form
          onSubmit={(e) => { e.preventDefault(); navigate({ to: "/search", search: { q } }); }}
          role="search" className="mx-auto mt-10 flex max-w-xl items-center gap-2 rounded-full border border-border bg-card p-2 shadow-glow focus-within:ring-2 focus-within:ring-ring"
        >
          <Search aria-hidden className="ml-3 h-5 w-5 shrink-0 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} type="search" enterKeyHint="search" placeholder="Search pharmacy, salon, restaurant…" aria-label="Search business types"
            className="min-w-0 flex-1 bg-transparent px-2 py-2 text-foreground outline-none placeholder:text-muted-foreground" />
          <button type="submit" className="btn-primary shrink-0 px-5 py-2.5 text-sm sm:px-6">Search</button>
        </form>
      </section>

      <section className="mx-auto max-w-5xl px-[var(--page-pad)] pb-[clamp(3rem,8vw,5rem)]">
        <h2 className="mb-5 text-center text-sm font-semibold uppercase tracking-widest text-muted-foreground">Sign in as</h2>
        <div ref={cards} className="grid-tiles [--tile-min:15rem]" onPointerLeave={e => { if (e.pointerType === "mouse" && !locked) setHover(null); }}>
          {roles.map(({ role, label, desc, Icon }) => (
            <button key={role} type="button" onClick={() => onCard(role)} onPointerDown={e => { pointer.current = e.pointerType; }}
              onPointerEnter={e => { if (e.pointerType === "mouse" && !locked) setHover(role); }} onFocus={() => { if (!locked) setHover(role); }} onBlur={() => { if (!locked) setHover(null); }}
              data-previewing={tapped === role} aria-expanded={tapped === role ? true : undefined}
              className={`role-card preview-${role} p-6 text-left`} aria-label={`${label}: ${desc}`}>
              <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-glow"><Icon className="h-6 w-6" /></span>
              <h3 className="mt-4 font-display text-xl text-foreground">{label}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{desc}</p>
              {signedIn[role] ? <p className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary"><CheckCircle2 className="h-4 w-4" />Signed in · Open workspace</p>
                : <p className={`mt-4 inline-flex items-center gap-1 text-sm font-semibold text-primary ${tapped === role ? "rounded-full bg-primary px-4 py-2 text-primary-foreground" : ""}`}>{tapped === role ? "Tap again to continue" : "Continue"}<ArrowRight className="h-4 w-4" /></p>}
            </button>
          ))}
        </div>
      </section>

      <section className="border-t border-border/60">
        <div className="mx-auto grid max-w-6xl gap-10 px-[var(--page-pad)] py-[clamp(3rem,8vw,5rem)] sm:grid-cols-3">
          {steps.map(([n, t, d]) => (
            <div key={n}>
              <span className="font-display text-4xl text-primary">{n}</span>
              <h3 className="mt-3 text-lg font-semibold text-foreground">{t}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{d}</p>
            </div>
          ))}
        </div>
        <div className="pb-20 text-center">
          <Link to="/signup" search={{ role: preview && preview !== "auditor" && preview !== "admin" ? preview : "manager" }} className="btn-primary px-8 py-3">Get started free</Link>
        </div>
      </section>
      </main>
    </div>
  );
}
