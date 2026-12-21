"use strict";
/* BJJ Coach service worker v1.3.1 — offline-first (stale-while-revalidate), same-origin GET only.
   Bump VERSION and APP together with the app file (tests/check_versions.mjs enforces it). */
const VERSION = "1.3.1", APP = "bjj_coach_v1.3.1.html", CACHE = "bjjcoach-" + VERSION;
const ASSETS = ["./", "index.html", APP, "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith("bjjcoach-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin) return; // never touch cross-origin or non-GET
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(r, { ignoreSearch: true });
    // Always refresh in the background so the next visit gets the newest files.
    const net = fetch(r).then(res => { if (res && res.status === 200 && res.type === "basic") cache.put(r, res.clone()).catch(() => {}); /* 206/partial responses cannot be cached */ return res; }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    return (await net) || (r.mode === "navigate" ? await cache.match(APP) : null) || Response.error();
  })());
});
