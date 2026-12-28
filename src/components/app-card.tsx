import { useState, type MouseEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowUpRight, LogOut, UserCheck } from "lucide-react";
import { rememberPendingApp } from "@/lib/business-type";
import { accountLabel, getUser, homeFor, signOut } from "@/lib/local/auth";
import { roleLabels, type LoginRole } from "@/lib/business-rules";
import type { SessionUser } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";

/**
 * Opening an app goes to that role's sign-in. When someone is already signed in on this window,
 * it asks first instead of silently redirecting: continue as that account, or log out and switch.
 */
export function AppCard({ name, desc, category, slug, role = "manager" }: { name: string; desc: string; category?: string; slug: string; role?: LoginRole }) {
  const navigate = useNavigate();
  const [signedIn, setSignedIn] = useState<SessionUser | null>(null);

  const open = (e: MouseEvent) => {
    rememberPendingApp(slug);
    const u = getUser();
    if (!u) return; // nobody signed in: the link opens the role's sign-in page
    e.preventDefault();
    setSignedIn(u);
  };
  const who = signedIn ? accountLabel(signedIn) : "";

  return (
    <>
      <Link
        to="/login"
        search={{ role }}
        onClick={open}
        aria-label={`Open ${name}`}
        className="card-premium group flex flex-col justify-between p-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div>
          <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-2xl bg-primary font-display text-lg text-primary-foreground shadow-glow">
            {name[0]}
          </div>
          {category && <p className="mb-1 text-xs uppercase tracking-[0.2em] text-muted-foreground">{category}</p>}
          <h3 className="font-display text-xl text-foreground">{name}</h3>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{desc}</p>
        </div>
        <div className="mt-6 flex items-center gap-1 text-sm text-primary opacity-70 transition group-hover:opacity-100">
          Open app <ArrowUpRight className="h-4 w-4 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        </div>
      </Link>
      <Dialog open={!!signedIn} onOpenChange={o => { if (!o) setSignedIn(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogTitle className="flex items-center gap-2"><UserCheck className="h-5 w-5 text-primary" />Open {name}</DialogTitle>
          <DialogDescription>
            You are signed in as <b className="text-foreground">{who}</b> ({signedIn ? roleLabels[signedIn.role] : ""}).
          </DialogDescription>
          <DialogFooter className="gap-2 sm:flex-col sm:space-x-0">
            <Button className="w-full" onClick={() => { const u = signedIn; setSignedIn(null); if (u) void navigate({ to: homeFor(u.role) }); }}>
              Continue as {who}
            </Button>
            <Button className="w-full" variant="outline" onClick={() => { setSignedIn(null); signOut(); void navigate({ to: "/login", search: { role } }); }}>
              <LogOut />Switch account / Log out
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
