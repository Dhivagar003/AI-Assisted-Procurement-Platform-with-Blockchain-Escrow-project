// No caching of authenticated pages, personal data, or payment requests.
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (
    req.mode === "navigate" &&
    req.method === "GET" &&
    new URL(req.url).origin === self.location.origin
  )
    event.respondWith(
      fetch(req).catch(
        () =>
          new Response(
            "Storeverse is offline. Reconnect and check your order status before retrying.",
            {
              status: 503,
              headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
            },
          ),
      ),
    );
});

self.addEventListener('push',event=>event.waitUntil(self.registration.showNotification('Storeverse',{body:'Check your latest updates',icon:'/storeverse-192.png',tag:'storeverse-updates'})));
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil(self.clients.openWindow('/'));
});
