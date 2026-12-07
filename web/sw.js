// The offline cache of the standalone site. The page (one file: its scripts are in it): the network's copy when it
// answers within PAGE_WAIT ms, else the cached copy (offline, or a slow connection: the page still opens at once, and
// the fresh copy is kept for the next load). The nets, icons and fonts: cache first (a net is asked for by the hash of
// its content, nets/<file>?v=<hash>, so a net packed again is a new file); those the site no longer serves (a net by
// an older hash too) leave the cache when a new build takes over. Online play
// (/ws) and the accounts (/api) are never cached. VERSION and SERVED are stamped by tools/build.py.
var VERSION = '6f72ea8fd6a5', PAGE = 'sgo-page-' + VERSION, FILES = 'sgo-files-v1', PAGE_WAIT = 2000;
var SERVED = ["/fonts/fonts.css", "/fonts/ibm-plex-mono-400.woff2", "/fonts/ibm-plex-mono-500.woff2", "/fonts/ibm-plex-mono-600.woff2", "/fonts/ibm-plex-sans-400.woff2", "/fonts/ibm-plex-sans-500.woff2", "/fonts/ibm-plex-sans-600.woff2", "/fonts/shippori-mincho-b1-600.woff2", "/fonts/shippori-mincho-b1-800.woff2", "/icons/apple-touch-icon.png", "/icons/favicon-48.png", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/maskable-192.png", "/icons/maskable-512.png", "/nets/g12-11n.q8.txt?v=6dba6c0aa9ce", "/nets/g12-11n.txt?v=adf0e66dfe75", "/nets/g12-19.q8.txt?v=691514c8ce81", "/nets/g12-19.txt?v=e4758917cfde", "/nets/g16-11n.q8.txt?v=50e40b65a1cb", "/nets/g16-11n.txt?v=e0f1a91da830", "/nets/g16-19.q8.txt?v=5776fc5b2cdb", "/nets/g16-19.txt?v=ab3ad4638102", "/nets/g20-11n.q8.txt?v=7e26f1290d00", "/nets/g20-11n.txt?v=8fd7000446f7", "/nets/g20-19.q8.txt?v=78b7d76f8a78", "/nets/g20-19.txt?v=3cf60ff2635c", "/nets/g24-11n.q8.txt?v=19f7c7bd4c03", "/nets/g24-11n.txt?v=49e85b3ca241", "/nets/g24-19.q8.txt?v=b39c0b7c0faa", "/nets/g24-19.txt?v=ccb7e3e7369a", "/nets/g28-11n.q8.txt?v=5c4d43d7d8f9", "/nets/g28-11n.txt?v=68be6515af89", "/nets/g28-19.q8.txt?v=e0b3936f32c9", "/nets/g28-19.txt?v=d1f19d191ce5", "/nets/g31-19.q8.txt?v=3c7dd02fb5d1", "/nets/g31-19.txt?v=63f90630ec9a", "/nets/g32-11n.q8.txt?v=af6af60b56fd", "/nets/g32-11n.txt?v=1b42bf6da71d", "/nets/g36-11n.q8.txt?v=2994d26fd035", "/nets/g36-11n.txt?v=858cc365cdae", "/nets/g4-19.q8.txt?v=0947e6d89e97", "/nets/g4-19.txt?v=c394abc5f678", "/nets/g40-11n.q8.txt?v=678a6d96955c", "/nets/g40-11n.txt?v=2438975114bf", "/nets/g40-13.q8.txt?v=51782f00e820", "/nets/g40-13.txt?v=94158f062b0a", "/nets/g60-11.q8.txt?v=aaa8e11e059d", "/nets/g60-11.txt?v=541dfb608cb3", "/nets/g60-9n.q8.txt?v=d102787dc1d7", "/nets/g60-9n.txt?v=a0dd42534784", "/nets/g8-19.q8.txt?v=c90dbc3be74b", "/nets/g8-19.txt?v=5d70649885e2"]; // the files of nets/ (with ?v=<hash>), fonts/ and icons/ in this build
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
