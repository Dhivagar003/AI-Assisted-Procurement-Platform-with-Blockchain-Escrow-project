import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { AppCard } from "@/components/app-card";
import { searchApps } from "@/lib/apps-data";

export const Route = createFileRoute("/search")({
  validateSearch: (s: Record<string, unknown>) => ({ q: typeof s["q"] === "string" ? s["q"] : "" }),
  head: () => ({
    meta: [
      { title: "Search Apps — Storeverse" },
      { name: "description", content: "Search for the business app that fits your trade." },
      { property: "og:title", content: "Search Apps — Storeverse" },
      { property: "og:description", content: "Search for the business app that fits your trade." },
    ],
  }),
  component: SearchPage,
});

function SearchPage() {
  const { q } = Route.useSearch();
  const navigate = useNavigate({ from: "/search" });
  const results = searchApps(q);
  return (
    <div className="min-h-dvh bg-background">
      <SiteHeader />
      <div className="mx-auto max-w-6xl px-6 py-16">
        <h1 className="font-display text-5xl text-foreground">Search</h1>
        <p className="mt-3 text-muted-foreground">Find the app made for your business.</p>
        <div className="mt-8 flex items-center gap-3 rounded-2xl border border-border bg-card px-5 py-4 focus-within:border-primary">
          <Search className="h-5 w-5 text-muted-foreground" />
          <input
            autoFocus
            value={q}
            onChange={(e) => navigate({ search: { q: e.target.value }, replace: true })}
            placeholder="Type a business type…"
            className="flex-1 bg-transparent text-lg text-foreground outline-none placeholder:text-muted-foreground"
          />
        </div>
        <p className="mt-6 text-sm text-muted-foreground">{results.length} result{results.length === 1 ? "" : "s"}</p>
        {results.length ? (
          <div className="mt-4 grid-tiles [--tile-min:16rem]">
            {results.map((r) => <AppCard key={r.slug} {...r} />)}
          </div>
        ) : (
          <div className="card-premium mt-4 p-12 text-center text-muted-foreground">No apps match "{q}". Try "store" or "salon".</div>
        )}
      </div>
    </div>
  );
}
