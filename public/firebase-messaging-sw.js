// Service worker unico per le notifiche push di ASM.
//
// Gestiamo noi l'evento "push", come nell'app nido: ogni push mostra SUBITO una
// notifica dentro event.waitUntil(). È fondamentale su iPhone/Safari: se una push
// arriva e il service worker non mostra una notifica in quel modo, iOS la considera
// "silenziosa" e dopo poche volte revoca l'iscrizione → le notifiche si perdono e
// bisognava spegnerle e riaccenderle.
//
// Dal passaggio a Web Push standard (come nido) Firebase non c'è più; il nome del file
// resta per non perdere i dispositivi già registrati. Legge sia il Web Push (payload
// diretto) sia gli ultimi messaggi FCM dei dispositivi non ancora passati (payload.data).

self.addEventListener("push", (event) => {
  let raw = {};
  try { raw = event.data ? event.data.json() : {}; } catch (e) {
    try { raw = { body: event.data ? event.data.text() : "" }; } catch (_) { raw = {}; }
  }
  const p = raw.data || raw.notification || raw;
  const title = p.title || "ASM";
  const link = p.link || p.url || raw.fcmOptions?.link || "/";

  event.waitUntil(
    self.registration.showNotification(title, {
      body: p.body || p.message || "",
      icon: p.icon || "/icon-192.png",
      badge: "/icon-192.png",
      tag: p.notification_id || undefined,
      data: { url: link },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/";
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ("focus" in client) {
          client.focus();
          if ("navigate" in client && url !== "/") client.navigate(url).catch(() => {});
          return;
        }
      }
      if (clients.openWindow) return clients.openWindow(url);
    })
  );
});

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// ════════════════════════════════════════════════════════════════════════════
// OFFLINE (cantiere senza campo)
//  - pagine dell'app: rete prima, se manca la rete l'ultima versione salvata
//  - file JS/CSS con hash (/assets/…): dalla cache (non cambiano mai)
//  - letture dei dati Supabase (GET /rest/v1/…): rete prima, offline l'ultima
//    risposta salvata → si rivedono progetti, task, report già aperti
//  - foto dei report (storage pubblico): dalla cache dopo il primo caricamento
// Le scritture (POST/PATCH/DELETE) non passano mai di qui: quando si è offline
// l'app le mette in coda sul telefono (src/lib/offlineOutbox.js).
// La pagina chiede "precache" all'avvio: scarica tutti i file dell'ultima
// versione (elenco /offline-assets.json creato dalla build) e toglie i vecchi.
// ════════════════════════════════════════════════════════════════════════════
const CACHE_SHELL = "asm-shell-v1";
const CACHE_DATI = "asm-dati-v1";
const CACHE_FOTO = "asm-foto-v1";
const MAX_DATI = 400;

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keep = [CACHE_SHELL, CACHE_DATI, CACHE_FOTO];
    for (const k of await caches.keys()) if (k.startsWith("asm-") && !keep.includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function precache() {
  const res = await fetch("/offline-assets.json", { cache: "no-store" });
  if (!res.ok) return;
  const files = await res.json();
  const cache = await caches.open(CACHE_SHELL);
  const voluti = new Set(files.map((f) => new URL(f, self.location.origin).href));
  // pagina principale sempre aggiornata
  try { const idx = await fetch("/", { cache: "no-store" }); if (idx.ok) await cache.put("/", idx); } catch (_) { /* offline */ }
  for (const url of voluti) {
    if (await cache.match(url)) continue;
    try { const r = await fetch(url); if (r.ok) await cache.put(url, r); } catch (_) { /* riprova al prossimo avvio */ }
  }
  // via i file delle versioni precedenti
  for (const req of await cache.keys()) {
    const u = new URL(req.url);
    if (u.pathname.startsWith("/assets/") && !voluti.has(req.url)) await cache.delete(req);
  }
}

async function svuotaDati() {
  await caches.delete(CACHE_DATI);
}

self.addEventListener("message", (event) => {
  const t = event.data?.type;
  if (t === "precache") event.waitUntil(precache().catch(() => {}));
  if (t === "svuota-dati") event.waitUntil(svuotaDati());
});

async function limitaDati(cache) {
  const keys = await cache.keys();
  if (keys.length <= MAX_DATI) return;
  for (const k of keys.slice(0, keys.length - MAX_DATI)) await cache.delete(k);
}

async function retePoiCache(request, cacheName, chiave) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (res.ok) {
      cache.put(chiave || request, res.clone()).then(() => cacheName === CACHE_DATI && limitaDati(cache)).catch(() => {});
    }
    return res;
  } catch (err) {
    const hit = await cache.match(chiave || request);
    if (hit) return hit;
    throw err;
  }
}

async function cachePoiRete(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok || res.type === "opaque") cache.put(request, res.clone()).catch(() => {});
  return res;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  // Conteggi Supabase (HEAD, es. "progetti attivi"): salvati come risposta vuota con le intestazioni
  if (req.method === "HEAD" && new URL(req.url).pathname.startsWith("/rest/v1/")) {
    const chiave = `${req.url}${req.url.includes("?") ? "&" : "?"}__head=1`;
    event.respondWith(retePoiCache(req, CACHE_DATI, chiave));
    return;
  }
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const stessoSito = url.origin === self.location.origin;

  // Navigazione nell'app (SPA): rete, offline la pagina principale salvata
  if (req.mode === "navigate" && stessoSito) {
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok) { const c = await caches.open(CACHE_SHELL); c.put("/", res.clone()).catch(() => {}); }
        return res;
      } catch (err) {
        const c = await caches.open(CACHE_SHELL);
        return (await c.match("/")) || Response.error();
      }
    })());
    return;
  }

  if (stessoSito) {
    if (url.pathname.startsWith("/assets/")) { event.respondWith(cachePoiRete(req, CACHE_SHELL)); return; }
    if (/\.(png|jpg|jpeg|svg|webp|ico|woff2?|ttf)$/.test(url.pathname)) { event.respondWith(cachePoiRete(req, CACHE_SHELL)); return; }
    return;
  }

  // Supabase: letture dei dati (con la stessa chiave URL; l'header d'accesso non conta)
  if (url.pathname.startsWith("/rest/v1/")) {
    // la chiave include il tipo di risposta chiesto (.single() usa un Accept diverso)
    const acc = req.headers.get("Accept") || "";
    const chiave = `${req.url}${req.url.includes("?") ? "&" : "?"}__acc=${encodeURIComponent(acc)}`;
    event.respondWith(retePoiCache(req, CACHE_DATI, chiave));
    return;
  }
  // Foto dei report e loghi (bucket pubblici)
  if (url.pathname.startsWith("/storage/v1/object/public/")) {
    event.respondWith(cachePoiRete(req, CACHE_FOTO));
    return;
  }
});
