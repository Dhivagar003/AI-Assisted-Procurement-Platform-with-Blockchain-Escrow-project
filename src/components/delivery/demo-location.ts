import { useEffect, useState } from "react";
import { updatePartnerStatus } from "@/lib/delivery-actions";
import { deliveryDemo } from "@/lib/delivery/registration";
import type { PartnerProfile } from "@/lib/delivery/profile";

type Fix = { lat: number; lng: number };
// Consent belongs to the active set of assignments and tab, never to saved settings.
export function useDemoLocation(online: boolean, assignments: string) {
  const [tracking, setTracking] = useState("");
  const [fix, setFix] = useState<Fix | null>(null);
  const [failed, setFailed] = useState(false);
  const sharing = deliveryDemo && online && !!assignments && assignments === tracking;
  useEffect(() => {
    if (!sharing) {
      setTracking("");
      setFix(null);
      return;
    }
    let stopped = false,
      last = 0;
    const fail = () => {
      if (!stopped) {
        setFailed(true);
        setTracking("");
      }
    };
    if (!navigator.geolocation) {
      fail();
      return;
    }
    const id = navigator.geolocation.watchPosition(
      async (pos) => {
        if (stopped || Date.now() - last < 15000 || Date.now() - pos.timestamp > 60000) return;
        last = Date.now();
        const { latitude, longitude } = pos.coords;
        try {
          await updatePartnerStatus({ data: { latitude, longitude } });
          if (!stopped) setFix({ lat: latitude, lng: longitude });
        } catch {
          fail();
        }
      },
      fail,
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
    );
    return () => {
      stopped = true;
      navigator.geolocation.clearWatch(id);
    };
  }, [sharing, assignments]);
  const location: PartnerProfile["location"] = sharing
    ? fix
      ? "on"
      : "asking"
    : failed
      ? "denied"
      : "idle";
  return {
    location,
    sharing,
    fix: sharing ? fix : null,
    failed,
    toggle: () => {
      setFailed(false);
      setTracking(sharing ? "" : assignments);
    },
  };
}
