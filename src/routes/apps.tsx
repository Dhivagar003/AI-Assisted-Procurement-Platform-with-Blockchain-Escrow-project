import { createFileRoute } from "@tanstack/react-router";
import { SiteHeader } from "@/components/site-header";
import { AppCard } from "@/components/app-card";
import { categories } from "@/lib/apps-data";

export const Route = createFileRoute("/apps")({
  head: () => ({
    meta: [
      { title: "All Apps — Storeverse" },
      { name: "description", content: "Browse business apps by industry: smith, health, retail, food and trades." },
      { property: "og:title", content: "All Apps — Storeverse" },
      { property: "og:description", content: "Browse business apps by industry." },
    ],
  }),
  component: AppsPage,
});

function AppsPage() {
  return (
    <div className="min-h-dvh bg-background">
      <SiteHeader />
      <div className="mx-auto max-w-6xl px-6 py-16">
        <h1 className="font-display text-5xl text-foreground">Apps</h1>
        <p className="mt-3 text-muted-foreground">Every app, organised by industry.</p>
        <div className="mt-6 flex flex-wrap gap-2">
          {categories.map((c) => (
            <a key={c.slug} href={`#${c.slug}`} className="rounded-full border border-border px-4 py-1.5 text-sm text-muted-foreground transition hover:border-primary hover:text-foreground">
              {c.title}
            </a>
          ))}
        </div>
        {categories.map((c) => (
          <section key={c.slug} id={c.slug} className="scroll-mt-24 pt-16">
            <div className="mb-6 flex items-end justify-between border-b border-border pb-4">
              <div>
                <h2 className="font-display text-3xl text-foreground">{c.title}</h2>
                <p className="text-sm text-muted-foreground">{c.tagline}</p>
              </div>
              <span className="text-sm text-muted-foreground">{c.apps.length} apps</span>
            </div>
            <div className="grid-tiles [--tile-min:16rem]">
              {c.apps.map((app) => <AppCard key={app.slug} {...app} />)}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
