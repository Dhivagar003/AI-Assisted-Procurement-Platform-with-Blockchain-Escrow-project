import postgres from "postgres";
import { createServer } from "node:http";
import { setTimeout as wait } from "node:timers/promises";
const env = process.env;
if (
  env.LOCAL_TEST === "1" &&
  !["127.0.0.1", "localhost", "[::1]"].includes(new URL(env.DATABASE_URL).hostname)
)
  throw Error("Local database required");
if (!env.DATABASE_URL) throw Error("Missing DATABASE_URL");
const sql = postgres(env.DATABASE_URL, {
  max: 2,
  ssl: env.LOCAL_TEST === "1" ? false : "verify-full",
  connect_timeout: 10,
  prepare: false,
});
let ok = 0,
  failures = 0,
  active = 0;
createServer((req, res) => {
  const healthy = Date.now() - ok < 90000;
  res.writeHead(healthy ? 200 : 503, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ healthy, lastSuccess: ok, failures, active }));
}).listen(Number(env.HEALTH_PORT || 9055), "127.0.0.1");
async function notify(d) {
  if (typeof d.token === "string" && /^(Exponent|Expo)PushToken\[[\w-]+\]$/.test(d.token)) {
    const r = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(env.EXPO_TOKEN ? { Authorization: "Bearer " + env.EXPO_TOKEN } : {}),
      },
      body: JSON.stringify({
        to: d.token,
        title: "Storeverse",
        body: "Check your latest updates",
        channelId: "orders",
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok || (await r.json()).data?.status !== "ok") throw Error("Push failed");
  } else {
    const url = new URL(d.endpoint);
    if (
      ![
        "https://fcm.googleapis.com",
        "https://updates.push.services.mozilla.com",
        "https://web.push.apple.com",
      ].includes(url.origin) ||
      url.username ||
      url.password
    )
      throw Error("Unsupported endpoint");
    const { default: push } = await import("web-push");
    await push.sendNotification(
      { endpoint: d.endpoint, keys: d.keys },
      JSON.stringify({ title: "Storeverse" }),
      {
        timeout: 8000,
        TTL: 300,
        vapidDetails: {
          subject: env.VAPID_CONTACT,
          publicKey: env.VAPID_PUBLIC,
          privateKey: env.VAPID_PRIVATE,
        },
      },
    );
  }
}
async function send() {
  const [task] =
    await sql`with item as (select id from push_tasks where tries<5 and next_try<=now() order by next_try limit 1 for update skip locked)
 update push_tasks t set tries=t.tries+1,next_try=now()+interval '2 minutes' * (t.tries+1) from item i,push_devices d where t.id=i.id and t.device_id=d.id returning t.id,d.device`;
  if (!task) return false;
  try {
    await notify(task.device);
    await sql`delete from push_tasks where id=${task.id}`;
  } catch {
    failures++;
    console.error(JSON.stringify({ event: "push_error", at: Date.now() }));
  }
  return true;
}
async function loop(fn, ms) {
  while (true) {
    try {
      await fn();
    } catch {
      failures++;
      console.error(JSON.stringify({ event: "worker_error", at: Date.now(), task: fn.name }));
    }
    await wait(ms);
  }
}
void loop(async function dispatch() {
  const [r] = await sql`select public.dispatch_worker() as active`;
  active = r.active;
  ok = Date.now();
}, 15000);
if (env.ENABLE_PUSH === "1")
  void loop(async function push() {
    for (let i = 0; i < 10 && (await send()); i++);
  }, 3000);
