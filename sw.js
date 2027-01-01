/* International Rules 3D - offline cache. The version changes whenever any file changes. */
var CACHE = 'ir3d-8cd4a63837';
var FILES = ["./", "audio.js", "camera.js", "config.js", "environment.js", "hud.js", "icon-180.png", "icon-512.png", "index.html", "main.js", "manifest.json", "pitch.js", "players.js", "sim.js", "stadium.js", "style.css", "three.min.js"];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('ir3d-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(function (hit) {
    return hit || fetch(e.request);
  }));
});
