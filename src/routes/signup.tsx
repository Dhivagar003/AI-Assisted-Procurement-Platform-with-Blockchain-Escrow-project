import { deliverySignup, deliveryDemo } from "@/lib/delivery/registration";
import { useT } from "@/lib/i18n";
import { RegistrationFields } from "@/components/delivery/registration-fields";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { AuthShell, Field } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { homeFor, signUp } from "@/lib/local/auth";
import { pickRole } from "@/lib/theme";
import { signupRoles, toSignupRole, roleLabels, type SignupRole } from "@/lib/business-rules";
import { signUpSchema, validate } from "@/lib/validation";
import { pageHead } from "@/lib/page-head";
export const Route = createFileRoute("/signup")({
  validateSearch: (s: Record<string, unknown>) => ({ role: toSignupRole(s["role"]) }),
  head: () =>
    pageHead(
      "Create your business account",
      "Register your unique username and business profile with Storeverse.",
    ),
  component: Signup,
});
function Signup() {
  const search = Route.useSearch();
  const [role, setRole] = useState<SignupRole>(search.role);
  const simple = role === "delivery" && deliveryDemo;
  const { t } = useT();
  const [fe, setFe] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState("");
  const navigate = useNavigate();
  useEffect(() => {
    pickRole(role);
  }, [role]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError("");
    const v = validate(simple ? deliverySignup : signUpSchema, Object.fromEntries(f));
    if (!v.ok) {
      setFe(v.errors);
      return;
    }
    setFe({});
    setBusy(true);
    try {
      const r = await signUp({ ...v.data, role });
      if (r.user) {
        await navigate({ to: homeFor(r.user.role) });
        return;
      }
      setSentTo(r.email);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Account could not be created.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <AuthShell
      badge={<span className="role-badge">{roleLabels[role]}</span>}
      wide={simple}
      title={simple ? t("rider.title") : "Create your account"}
      subtitle={simple ? t("rider.subtitle") : "One account, one role, your own workspace."}
    >
      {sentTo ? (
        <div role="status" className="space-y-3 text-sm">
          <p className="font-semibold">Check your email</p>
          <p className="text-muted-foreground">
            We sent a confirmation link to <b className="text-foreground">{sentTo}</b>. Open it to
            finish creating your account, then sign in.
          </p>
          <Button asChild variant="outline" className="w-full">
            <Link to="/login" search={{ role }}>
              Go to sign in
            </Link>
          </Button>
        </div>
      ) : (
        <form key={role} method="post" onSubmit={submit} noValidate className="space-y-4">
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Account type</legend>
            <div className="grid grid-cols-3 gap-2">
              {signupRoles.map((r) => (
                <Button
                  key={r}
                  type="button"
                  variant={role === r ? "secondary" : "outline"}
                  className="min-w-0 whitespace-normal px-1 leading-tight"
                  disabled={busy}
                  onClick={() => {
                    setRole(r);
                    setFe({});
                    setError("");
                  }}
                  aria-pressed={role === r}
                >
                  {roleLabels[r]}
                </Button>
              ))}
            </div>
          </fieldset>
          {simple ? (
            <RegistrationFields errors={fe} />
          ) : (
            <>
              <Field
                label="Full name"
                name="display_name"
                error={fe["display_name"]}
                autoComplete="name"
                maxLength={100}
                placeholder="Your full name"
              />
              <Field
                label="Unique username"
                name="username"
                error={fe["username"]}
                autoComplete="username"
                pattern="[a-zA-Z0-9_]{3,30}"
                minLength={3}
                maxLength={30}
                placeholder="your_business"
              />
              <Field
                label="Business name"
                name="business_name"
                optional
                error={fe["business_name"]}
                autoComplete="organization"
                maxLength={150}
                placeholder="Your shop or company"
              />
              <Field
                label="Email"
                name="email"
                error={fe["email"]}
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="you@business.com"
              />
              <Field
                label="Password"
                name="password"
                error={fe["password"]}
                type="password"
                autoComplete="new-password"
                enterKeyHint="go"
                minLength={8}
                placeholder="At least 8 characters"
              />
            </>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button disabled={busy} size="lg" className="w-full">
            {busy ? "Creating account…" : "Create account"}
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            Already registered?{" "}
            <Link to="/login" search={{ role }} className="text-primary">
              Sign in
            </Link>
          </p>
        </form>
      )}
    </AuthShell>
  );
}
