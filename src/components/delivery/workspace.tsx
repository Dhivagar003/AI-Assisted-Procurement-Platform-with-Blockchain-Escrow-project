import { MyWallet } from '@/components/payment/my-wallet';
import { Wallet } from 'lucide-react';
import {DeviceAlerts} from "./alerts";
import {useDispatchTick} from "./auto-dispatch";
import {TripBoard} from "@/components/payment/trip-board";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n";
import { deliveryDemo, vehicleSchema } from "@/lib/delivery/registration";
import { DemoVehicle } from "./demo-vehicle";
import { useDemoLocation } from "./demo-location";
import { useDispatchInbox, DispatchPanel } from "@/components/payment/dispatch-panel";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  LayoutDashboard,
  Inbox,
  Truck,
  History,
  IndianRupee,
  FileCheck,
  MessageSquare,
  Settings,
  CalendarClock,
  Car,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  User,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AiActivityList, AiSettingsPanel } from "@/components/ai/insights";
import { PageTitle } from "@/components/portal/format";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { read } from "@/lib/local/store";
import { useLocal } from "@/lib/delivery/ui-state";
import { emptyProfile, profileKey, type PartnerProfile } from "@/lib/delivery/profile";
import { deliveryQuery, portalQuery } from "@/lib/portal-query";
import { updatePartnerStatus } from "@/lib/delivery-actions";
import { PortalShell, type NavItem, type SearchItem } from "@/components/portal/portal-shell";
import { ProfilePage } from "@/components/portal/pages/profile-page";
import { SettingsPage } from "@/components/portal/pages/settings-page";
import { NotificationsPage } from "@/components/portal/pages/notifications-page";
import { ActivityPage } from "@/components/portal/pages/activity-page";
import { HelpPage } from "@/components/portal/pages/help-page";
import { MessagesPage } from "@/components/portal/pages/messages-page";
import { Onboarding } from "./onboarding";
import { DeliverySections } from "./sections";

export type DeliveryGo = (section: string, extra?: Record<string, string>) => void;
export type PartnerPatch = (
  c: Partial<PartnerProfile> | ((v: PartnerProfile) => Partial<PartnerProfile>),
) => void;

const SECTIONS = [
  ["overview", "Overview", LayoutDashboard],
  ["jobs", "Job requests", Inbox],
  ["active", "Active delivery", Truck],
  ["history", "Trip history", History],
  ["earnings", "Earnings and payouts", IndianRupee],
  ["wallet","My Wallet",Wallet],
  ["shifts", "Shift scheduler", CalendarClock],
  ["documents", "Documents", FileCheck],
  ["vehicle", "Vehicle log", Car],
  ["safety", "Safety centre", ShieldAlert],
  ["ratings", "Trust and ratings", Star],
  ["ai", "AI activity and settings", Sparkles],
  ["security", "Security centre", ShieldCheck],
  ["partner", "Partner details", User],
  ["profile", "My profile", User],
  ["messages", "Messages", MessageSquare],
  ["settings", "Settings", Settings],
] as const;
const demoPages = [
  "overview",
  "jobs",
  "active",
  "history",
  "earnings",
  "wallet",
  "profile",
  "settings",
  "security",
  "messages",
];
const pages = deliveryDemo ? SECTIONS.filter(([key]) => demoPages.includes(key)) : SECTIONS;
const SHORT: Record<string, string> = {
  overview: "Home",
  jobs: "Jobs",
  active: "Active",
  earnings: "Earnings",
};
const EXTRA: Record<string, string> = {
  notifications: "Notifications",
  activity: "Activity log",
  help: "Help centre",
};

export function DeliveryApp({
  userId,
  email,
  section,
  withId,
  go,
}: {
  userId: string;
  email: string;
  section: string;
  withId?: string | undefined;
  go: DeliveryGo;
}) {
  const prof = read().profiles.find((x) => x.id === userId);
  const [p, patch] = useLocal(profileKey(userId), {
    ...emptyProfile,
    name: prof?.display_name ?? "",
    email,
    phone: prof?.phone ?? "",
    ...(deliveryDemo ? { online: prof?.online ?? false, vehicle: prof?.vehicle ?? "" } : {}),
  });
  usePartnerLiveLocation(p, patch);
  if (!deliveryDemo && !p.approved) return <Onboarding p={p} patch={patch} />;
  const profile = deliveryDemo
    ? {
        ...p,
        name: prof?.display_name || p.name,
        phone: prof?.phone || p.phone,
        online: prof?.online ?? false,
      }
    : p;
  return (
    <DeliveryWorkspace
      key={userId}
      p={profile}
      patch={patch}
      section={section}
      withId={withId}
      go={go}
    />
  );
}

/** While location is allowed and the partner is online, share the live position (throttled) so vendors can find them. */
function usePartnerLiveLocation(p: PartnerProfile, patch: PartnerPatch) {
  const latest = useRef(p);
  latest.current = p;
  useEffect(() => {
    if (
      deliveryDemo ||
      p.location !== "on" ||
      !p.online ||
      typeof navigator === "undefined" ||
      !navigator.geolocation
    )
      return;
    let last = 0;
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const now = Date.now();
        if (now - last < 20000) return;
        last = now;
        patch({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        void updatePartnerStatus({
          data: { latitude: pos.coords.latitude, longitude: pos.coords.longitude, online: true },
        });
      },
      () => patch({ location: "denied" }),
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 },
    );
    // keep the "live" mark fresh even when the device is not moving
    const beat = window.setInterval(() => {
      const { lat, lng } = latest.current;
      if (lat != null && lng != null)
        void updatePartnerStatus({ data: { latitude: lat, longitude: lng, online: true } });
    }, 120000);
    return () => {
      navigator.geolocation.clearWatch(id);
      window.clearInterval(beat);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.location, p.online]);
}

/** Delivery Partner AI activity and settings (same layout as Manager and Vendor). */
function DeliveryAi() {
  return (
    <div className="space-y-4">
      <PageTitle
        title="AI activity and settings"
        subtitle="Automated route estimates and dispatch suggestions only advise you. You decide on every job."
      />
      <Tabs defaultValue="activity">
        <TabsList>
          <TabsTrigger value="activity">Activity</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
        </TabsList>
        <TabsContent value="activity" className="mt-4">
          <AiActivityList auditLink="delivery" />
        </TabsContent>
        <TabsContent value="settings" className="mt-4">
          <AiSettingsPanel role="delivery" />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function DeliveryWorkspace({
  p: profile,
  patch,
  section,
  withId,
  go,
}: {
  p: PartnerProfile;
  patch: PartnerPatch;
  section: string;
  withId?: string | undefined;
  go: DeliveryGo;
}) {
  const { data: portal } = useQuery(portalQuery);
  const { data: jobs } = useQuery(deliveryQuery);
  const me = jobs?.me;
  useDispatchTick(profile.online);
  const inbox = useDispatchInbox(me ?? "", profile.online);
  const open =
    inbox.open +
    (jobs?.jobs ?? []).filter(
      (j) =>
        j.status === "open" && j.offers.some((o) => o.partner_id === me && o.status === "pending"),
    ).length;
  const active = (jobs?.jobs ?? []).filter(
    (j) => j.status === "assigned" && j.partner_id === me,
  ).length;
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const assignments = (jobs?.jobs ?? [])
    .filter((j) => j.status === "assigned" && j.partner_id === me)
    .map((j) => j.id)
    .sort()
    .join(",");
  const tracker = useDemoLocation(profile.online, assignments);
  const p = deliveryDemo
    ? {
        ...profile,
        lat: tracker.fix?.lat ?? null,
        lng: tracker.fix?.lng ?? null,
        location: tracker.location,
      }
    : profile;
  const ready = vehicleSchema.safeParse(p).success;
  async function setOnline(online: boolean) {
    if (busy) return;
    if (deliveryDemo && online && !ready) {
      toast(t("rider.profile"));
      go("profile");
      return;
    }
    setBusy(true);
    try {
      await updatePartnerStatus({
        data: { online, ...(deliveryDemo && online ? { vehicle: p.vehicle } : {}) },
      });
      patch({ online });
      toast(t(online ? "rider.online" : "rider.offline"));
    } catch {
      toast.error(t("rider.failed"));
    } finally {
      setBusy(false);
    }
  }
  const nav: NavItem[] = pages.map(([key, label, Icon]) => ({
    key,
    label:key==="wallet"?t("wa.title"):label,
    Icon,
    short: SHORT[key],
    link: { to: "/delivery", search: { section: key } },
    badge:
      key === "jobs"
        ? open
        : key === "active"
          ? active + inbox.active
          : key === "messages"
            ? portal?.unreadMessages
            : undefined,
  }));
  const searchItems: SearchItem[] = (jobs?.jobs ?? []).map((j) => ({
    group: "Jobs",
    label: `${j.code} · ${j.vendor_name}`,
    sub: `${j.pickup_address} → ${j.drop_address}`,
    link: {
      to: "/delivery",
      search: {
        section:
          j.status === "assigned" && j.partner_id === me
            ? "active"
            : j.status === "completed"
              ? "history"
              : "jobs",
      },
    },
  }));
  const known = pages.some((s) => s[0] === section) || EXTRA[section];
  const current = known ? section : "overview";
  const onlineToggle = (
    <label className="mr-1 flex min-h-11 items-center gap-2 px-1 text-sm">
      <span
        className={`hidden sm:inline ${p.online ? "font-semibold text-success" : "text-muted-foreground"}`}
      >
        {p.online ? "Online" : "Offline"}
      </span>
      <Switch
        checked={p.online}
        disabled={busy}
        aria-label="Online status"
        onCheckedChange={(online) => void setOnline(online)}
      />
    </label>
  );

  return (
    <PortalShell
      role="delivery"
      nav={nav}
      current={current}
      crumbs={EXTRA[current] ? [EXTRA[current]!] : []}
      businessLabel={p.vehicle || null}
      headerExtra={onlineToggle}
      searchItems={searchItems}
      primary={["overview", "jobs", "active", "earnings"]}
      shortcuts={{ requests: "jobs", invoices: "earnings" }}
    >
      {deliveryDemo && current === "overview" && (
        <section className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4">
          <div className="min-w-0 flex-1 basis-52">
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">
              {t("rider.demo")}
            </p>
            <h2 className="mt-1 font-semibold">
              {t(p.online ? "rider.available" : "rider.ready")}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {t(ready ? "rider.hint" : "rider.profile")}
            </p>
          </div>
          <Button
            disabled={busy}
            onClick={() => (ready ? void setOnline(!p.online) : go("profile"))}
          >
            {!ready
              ? t("rider.vehicleSection")
              : t(p.online ? "rider.goOffline" : "rider.goOnline")}
          </Button>
        </section>
      )}
      {deliveryDemo && active > 0 && ["overview", "active"].includes(current) && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border p-4">
          <p className="min-w-0 flex-1 basis-52 text-sm">
            {t(tracker.failed ? "rider.gpsError" : "rider.gps")}
          </p>
          {p.online ? (
            <Button onClick={tracker.toggle}>
              {t(tracker.sharing ? "rider.stop" : "rider.share")}
            </Button>
          ) : (
            <Button disabled={busy} onClick={() => void setOnline(true)}>
              {t("rider.goOnline")}
            </Button>
          )}
        </div>
      )}
      {current==="wallet"&&<MyWallet/>}
      {current==="overview"&&<DeviceAlerts/>}
      {["overview","active","history","earnings"].includes(current)&&<TripBoard section={current}/>}
      {["overview", "jobs", "active"].includes(current) && (
        <DispatchPanel inbox={inbox} go={go} section={current} />
      )}
      {((current === "jobs" && open > inbox.open && inbox.open > 0) ||
        (current === "active" && active > 0 && inbox.active > 0)) && (
        <h2 className="mb-3 font-semibold">{t("job.regular")}</h2>
      )}
      {[
        "overview",
        "jobs",
        "active",
        "history",
        "earnings",
        "shifts",
        "documents",
        "vehicle",
        "safety",
        "ratings",
        "security",
        "partner",
      ].includes(current) &&
        !(current === "jobs" && inbox.open > 0 && open === inbox.open) &&
        !(current === "active" && inbox.active > 0 && !active) && (
          <DeliverySections demo={inbox} section={current} p={p} patch={patch} go={go} />
        )}
      {current === "ai" && <DeliveryAi />}
      {current === "profile" && (
        <div className="space-y-4">
          {deliveryDemo && <DemoVehicle key={p.vehicle + p.reg} profile={p} patch={patch} />}
          <ProfilePage role="delivery" />
        </div>
      )}
      {current === "messages" && (
        <MessagesPage withId={withId} onOpen={(id) => go("messages", id ? { with: id } : {})} />
      )}
      {deliveryDemo && current === "settings" && (
        <details className="mb-4 rounded-xl border p-4">
          <summary className="cursor-pointer font-medium">{t("rider.shift")}</summary>
          <DeliverySections section="shifts" p={p} patch={patch} go={go} />
        </details>
      )}
      {current === "settings" && (
        <SettingsPage
          role="delivery"
          defaultViews={SECTIONS.slice(0, 5).map(([value, label]) => ({ value, label }))}
        />
      )}
      {current === "notifications" && <NotificationsPage />}
      {current === "activity" && <ActivityPage />}
      {current === "help" && <HelpPage role="delivery" />}
    </PortalShell>
  );
}
