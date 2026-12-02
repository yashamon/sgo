// The offline cache of the standalone site. The page (one file: its scripts are in it): the network's copy when it
// answers within PAGE_WAIT ms, else the cached copy (offline, or a slow connection: the page still opens at once, and
// the fresh copy is kept for the next load). The nets, icons and fonts: cache first (a net is asked for by the hash of
// its content, nets/<file>?v=<hash>, so a net packed again is a new file); those the site no longer serves (a net by
// an older hash too) leave the cache when a new build takes over. Online play
// (/ws) and the accounts (/api) are never cached. VERSION and SERVED are stamped by tools/build.py.
var VERSION = '/*VERSION*/', PAGE = 'sgo-page-' + VERSION, FILES = 'sgo-files-v1', PAGE_WAIT = 2000;
var SERVED = /*FILES*/; // the files of nets/ (with ?v=<hash>), fonts/ and icons/ in this build
var SHELL = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(PAGE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k.indexOf('sgo-page-') === 0 && k !== PAGE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { // the files of an earlier build that this one does not serve (megabytes each, for a net)
    return caches.open(FILES).then(function (c) { return c.keys().then(function (reqs) {
      return Promise.all(reqs.filter(function (r) { var u = new URL(r.url); return SERVED.indexOf(u.pathname + u.search) < 0; }).map(function (r) { return c.delete(r); })); }); });
  }).then(null, function () {}).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname === '/ws' || url.pathname.indexOf('/api/') === 0) return; // accounts and ratings: never from a cache
  if (/^\/(nets|icons|fonts)\//.test(url.pathname)) {
    e.respondWith(caches.open(FILES).then(function (c) {
      return c.match(req).then(function (hit) {
        // (kept past the answer: a net is megabytes, and a worker with nothing to wait for may be stopped; a full store is not an error of the page)
        return hit || fetch(req).then(function (r) { if (r.ok) e.waitUntil(c.put(req, r.clone()).then(null, function () {})); return r; });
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
