import "react-native-url-polyfill/auto";
import React, { useEffect, useState } from "react";
import { View, Text, TextInput, ScrollView, Button, Alert, Linking, Platform } from "react-native";
import { createClient } from "@supabase/supabase-js";
import * as Location from "expo-location";
import * as Tasks from "expo-task-manager";
import * as Store from "expo-secure-store";
import * as Push from "expo-notifications";
const task = "assigned-trip",
  jobKey = "trackingJob";
const client = createClient(
  process.env.EXPO_PUBLIC_SUPABASE_URL,
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  {
    auth: {
      storage: {
        getItem: (k) => Store.getItemAsync(k),
        setItem: (k, v) => Store.setItemAsync(k, v),
        removeItem: (k) => Store.deleteItemAsync(k),
      },
      detectSessionInUrl: false,
      persistSession: true,
      autoRefreshToken: true,
    },
  },
);
async function stop() {
  await Store.deleteItemAsync(jobKey);
  if (await Location.hasStartedLocationUpdatesAsync(task))
    await Location.stopLocationUpdatesAsync(task);
}
Tasks.defineTask(task, async ({ data, error }) => {
  const id = await Store.getItemAsync(jobKey);
  if (!id || error) return stop();
  const fix = data?.locations?.slice(-1)[0];
  if (!fix) return;
  const { data: active, error: err } = await client.rpc("track_assigned", {
    p_job: id,
    lat: fix.coords.latitude,
    lng: fix.coords.longitude,
    observed: new Date(fix.timestamp).toISOString(),
  });
  if (err || !active) await stop();
});
async function start(id) {
  if (
    !(await Location.requestForegroundPermissionsAsync()).granted ||
    !(await Location.requestBackgroundPermissionsAsync()).granted
  )
    throw Error("Location permission required");
  await stop();
  await Store.setItemAsync(jobKey, id);
  try {
    await Location.startLocationUpdatesAsync(task, {
      accuracy: Location.Accuracy.Balanced,
      distanceInterval: 50,
      timeInterval: 30000,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: "Storeverse",
        notificationBody: "Sharing trip location",
      },
    });
  } catch (e) {
    await stop();
    throw e;
  }
}
async function rpc(name, args) {
  const { data, error } = await client.rpc(name, args);
  if (error) throw error;
  return data;
}
async function alerts() {
  if (Platform.OS === "android")
    await Push.setNotificationChannelAsync("orders", {
      name: "Orders",
      importance: Push.AndroidImportance.HIGH,
    });
  if (!(await Push.requestPermissionsAsync()).granted) throw Error("Push permission required");
  const token = (
    await Push.getExpoPushTokenAsync({ projectId: process.env.EXPO_PUBLIC_PROJECT_ID })
  ).data;
  await rpc("push_register", { p_device: { token }, enabled: true });
  await Store.setItemAsync("pushToken", token);
}
export default function App() {
  const [email, E] = useState(""),
    [password, P] = useState(""),
    [id, I] = useState(""),
    [jobs, J] = useState([]),
    [offers, O] = useState([]),
    [sharing, S] = useState(""),
    [busy, B] = useState(false),
    [msg, M] = useState("");
  async function refresh() {
    const {
      data: { session },
    } = await client.auth.getSession();
    const uid = session?.user.id;
    I(uid || "");
    if (!uid) {
      J([]);
      O([]);
      return;
    }
    const [a, b] = await Promise.all([
      client
        .from("delivery_jobs")
        .select("id,code,pickup_address,drop_address,stage")
        .eq("partner_id", uid)
        .eq("status", "assigned"),
      client
        .from("job_offers")
        .select("job_id,distance_km,delivery_jobs(code,items,fee)")
        .eq("partner_id", uid)
        .eq("status", "pending"),
    ]);
    if (a.error || b.error) throw Error("Refresh failed");
    J(a.data);
    O(b.data);
    const tracked = await Store.getItemAsync(jobKey);
    if (tracked && !a.data.some((x) => x.id === tracked)) await stop();
    S((await Store.getItemAsync(jobKey)) || "");
  }
  useEffect(() => {
    const poll = () => refresh().catch(() => M("Reconnect to refresh jobs"));
    poll();
    const timer = setInterval(poll, 15000);
    return () => clearInterval(timer);
  }, []);
  const button = (title, fn) => (
    <Button
      title={title}
      disabled={busy}
      onPress={async () => {
        B(true);
        M("");
        try {
          await fn();
          await refresh();
        } catch (e) {
          M(e.message || "Please retry");
        } finally {
          B(false);
        }
      }}
    />
  );
  return (
    <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 64, gap: 15 }}>
      <Text style={{ fontSize: 27, fontWeight: "bold" }}>Storeverse Rider</Text>
      {!!msg && <Text accessibilityRole="alert">{msg}</Text>}
      {!id ? (
        <>
          <TextInput placeholder="Email" autoCapitalize="none" value={email} onChangeText={E} />
          <TextInput placeholder="Password" secureTextEntry value={password} onChangeText={P} />
          {button("Sign in", async () => {
            const { error } = await client.auth.signInWithPassword({
              email: email.trim(),
              password,
            });
            P("");
            if (error) throw error;
          })}
        </>
      ) : (
        <>
          {button("Go online", () => rpc("update_partner_status", { p: { online: true } }))}
          {button("Go offline", async () => {
            await stop();
            await rpc("update_partner_status", { p: { online: false } });
          })}
          {button("Enable alerts", alerts)}
          <Text>Offers</Text>
          {offers.map((o) => (
            <View key={o.job_id}>
              <Text>
                {o.delivery_jobs?.code} · {o.delivery_jobs?.items?.join(", ")} · ₹
                {o.delivery_jobs?.fee}
              </Text>
              {button("Accept", () =>
                rpc("respond_to_job", { p_job: o.job_id, p_action: "accept" }),
              )}
              {button("Decline", () =>
                rpc("respond_to_job", { p_job: o.job_id, p_action: "decline" }),
              )}
            </View>
          ))}
          <Text>Assigned trips</Text>
          {jobs.map((j) => (
            <View key={j.id}>
              <Text>
                {j.code} · {j.pickup_address} → {j.drop_address}
              </Text>
              {sharing === j.id
                ? button("Stop sharing", stop)
                : button("Share location in background", () => start(j.id))}
              {j.stage <= 1 &&
                button("Return automatic job", () =>
                  Alert.alert("Return this trip before pickup?", j.code, [
                    { text: "Keep" },
                    {
                      text: "Return",
                      onPress: async () => {
                        try {
                          await rpc("return_trip", { p_job: j.id });
                          await stop();
                          await refresh();
                        } catch {
                          M("Return unavailable");
                        }
                      },
                    },
                  ]),
                )}
            </View>
          ))}
          {button("Open website for codes and photos", () =>
            Linking.openURL(process.env.EXPO_PUBLIC_APP_URL + "/delivery?section=active"),
          )}
          {button("Sign out", async () => {
            await stop();
            const token = await Store.getItemAsync("pushToken");
            try {
              if (token) await rpc("push_register", { p_device: { token }, enabled: false });
              await rpc("update_partner_status", { p: { online: false } });
            } finally {
              await Store.deleteItemAsync("pushToken");
              await client.auth.signOut({ scope: "local" });
              I("");
              O([]);
              J([]);
            }
          })}
        </>
      )}
    </ScrollView>
  );
}
