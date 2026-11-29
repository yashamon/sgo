// The offline cache of the standalone site. The page: the network's copy when it answers within PAGE_WAIT ms, else the
// cached copy (offline, or a slow connection: the page still opens at once, and the fresh copy is kept for the next
// load). The nets, icons and fonts: cache first (a net's file never changes; a new net gets a new name). Online play (/ws) is
// never cached. VERSION is stamped by tools/build.py.
var VERSION = 'bd654b70a141', PAGE = 'sgo-page-' + VERSION, FILES = 'sgo-files-v1', PAGE_WAIT = 2000;
var SHELL = ['/', '/standalone.js', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(PAGE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k.indexOf('sgo-page-') === 0 && k !== PAGE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname === '/ws' || url.pathname.indexOf('/api/') === 0) return; // accounts and ratings: never from a cache
  if (/^\/(nets|icons|fonts)\//.test(url.pathname)) {
    e.respondWith(caches.open(FILES).then(function (c) {
      return c.match(req).then(function (hit) {
        return hit || fetch(req).then(function (r) { if (r.ok) c.put(req, r.clone()); return r; });
      });
    }));
    return;
  }
  if (url.pathname === '/' || url.pathname === '/index.html') {
    var fresh = fetch(req).then(function (r) {
      if (!r.ok) return r;
      var copy = r.clone(); return caches.open(PAGE).then(function (c) { return c.put('/', copy); }).then(function () { return r; }, function () { return r; });
    });
    e.waitUntil(fresh.then(null, function () {})); // the cache is filled even when the cached copy answered first
    e.respondWith(caches.open(PAGE).then(function (c) { return c.match('/'); }).then(function (hit) {
      if (!hit) return fresh;
      if (self.navigator && navigator.onLine === false) return hit; // offline: no wait
      return new Promise(function (res) {
        var t = setTimeout(function () { res(hit); }, PAGE_WAIT);
        fresh.then(function (r) { clearTimeout(t); res(r.ok ? r : hit); }, function () { clearTimeout(t); res(hit); });
      });
    }));
    return;
  }
  e.respondWith(fetch(req).then(null, function () { return caches.open(PAGE).then(function (c) { return c.match(req); }); }));
});
