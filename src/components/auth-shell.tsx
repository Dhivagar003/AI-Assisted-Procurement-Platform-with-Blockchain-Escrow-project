import type { ReactNode, InputHTMLAttributes } from "react";
import { SiteHeader } from "./site-header";

export function AuthShell({ title, subtitle, children, badge, art, wide }: { wide?:boolean; title: string; subtitle: string; children: ReactNode; badge?: ReactNode; art?: ReactNode }) {
  return (
    <div className="min-h-dvh bg-role-wash">
      <SiteHeader />
      <main id="main-content" tabIndex={-1} className="flex items-center justify-center px-[var(--page-pad)] pt-[clamp(1.5rem,6vw,4rem)] pb-[calc(clamp(1.5rem,6vw,4rem)+var(--safe-bottom))] focus:outline-none">
        <div className={`relative w-full ${wide?"max-w-xl":"max-w-md"} overflow-hidden rounded-2xl border border-border bg-card p-6 shadow-glow sm:p-8`}>
          {art && <div aria-hidden className="pointer-events-none absolute -right-10 -top-10 flex h-40 w-40 items-center justify-center rounded-full bg-primary/10 text-primary">
            <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-glow">{art}</div>
          </div>}
          {badge && <div className="mb-4">{badge}</div>}
          <h1 className="font-display text-3xl text-foreground">{title}</h1>
          <p className={`mt-2 ${wide?"":"max-w-[70%]"} text-sm text-muted-foreground`}>{subtitle}</p>
          <div className="mt-8">{children}</div>
        </div>
      </main>
    </div>
  );
}

export function Field({ label, error, optional, ...props }: { label: string; error?: string | undefined; optional?: boolean } & InputHTMLAttributes<HTMLInputElement>) {
  const errId = error && props.name ? `${props.name}-error` : undefined;
  return (
    <label className="block">
      <span className="mb-2 block text-xs font-medium uppercase tracking-[0.15em] text-muted-foreground">{label}</span>
      <input enterKeyHint="next" {...props} required={!optional} aria-invalid={error ? true : undefined} aria-describedby={errId} className="input-premium" />
      {error && <span id={errId} data-field-error role="alert" className="mt-1 block text-sm text-destructive">{error}</span>}
    </label>
  );
}
