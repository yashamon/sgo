// The offline cache of the standalone site. The page (one file: its scripts are in it): the network's copy when it
// answers within PAGE_WAIT ms, else the cached copy (offline, or a slow connection: the page still opens at once, and
// the fresh copy is kept for the next load). The nets, icons and fonts: cache first (a file there is not rewritten: a
// new net gets a new name); those the site no longer serves leave the cache when a new build takes over. Online play
// (/ws) and the accounts (/api) are never cached. VERSION and SERVED are stamped by tools/build.py.
var VERSION = '9b02bf555c1d', PAGE = 'sgo-page-' + VERSION, FILES = 'sgo-files-v1', PAGE_WAIT = 2000;
var SERVED = ["/fonts/fonts.css", "/fonts/ibm-plex-mono-400.woff2", "/fonts/ibm-plex-mono-500.woff2", "/fonts/ibm-plex-mono-600.woff2", "/fonts/ibm-plex-sans-400.woff2", "/fonts/ibm-plex-sans-500.woff2", "/fonts/ibm-plex-sans-600.woff2", "/fonts/shippori-mincho-b1-600.woff2", "/fonts/shippori-mincho-b1-800.woff2", "/icons/apple-touch-icon.png", "/icons/favicon-48.png", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/maskable-192.png", "/icons/maskable-512.png", "/nets/g1.q8.txt", "/nets/g1.txt", "/nets/g12-19.q8.txt", "/nets/g12-19.txt", "/nets/g16-19.q8.txt", "/nets/g16-19.txt", "/nets/g16.q8.txt", "/nets/g16.txt", "/nets/g2.q8.txt", "/nets/g2.txt", "/nets/g20-19.q8.txt", "/nets/g20-19.txt", "/nets/g24-19.q8.txt", "/nets/g24-19.txt", "/nets/g28-19.q8.txt", "/nets/g28-19.txt", "/nets/g31-19.q8.txt", "/nets/g31-19.txt", "/nets/g4-19.q8.txt", "/nets/g4-19.txt", "/nets/g4.q8.txt", "/nets/g4.txt", "/nets/g48.q8.txt", "/nets/g48.txt", "/nets/g8-19.q8.txt", "/nets/g8-19.txt", "/nets/g8.q8.txt", "/nets/g8.txt"]; // the files of nets/, fonts/ and icons/ in this build
var SHELL = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(PAGE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k.indexOf('sgo-page-') === 0 && k !== PAGE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { // the files of an earlier build that this one does not serve (megabytes each, for a net)
    return caches.open(FILES).then(function (c) { return c.keys().then(function (reqs) {
      return Promise.all(reqs.filter(function (r) { return SERVED.indexOf(new URL(r.url).pathname) < 0; }).map(function (r) { return c.delete(r); })); }); });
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
