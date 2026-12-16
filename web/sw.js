// The offline cache of the standalone site. The page (one file: its scripts are in it): the network's copy when it
// answers within PAGE_WAIT ms, else the cached copy (offline, or a slow connection: the page still opens at once, and
// the fresh copy is kept for the next load). The nets, icons and fonts: cache first (a net is asked for by the hash of
// its content, nets/<file>?v=<hash>, so a net packed again is a new file); those the site no longer serves (a net by
// an older hash too) leave the cache when a new build takes over. Online play
// (/ws) and the accounts (/api) are never cached. VERSION and SERVED are stamped by tools/build.py.
var VERSION = 'f1a15380216f', PAGE = 'sgo-page-' + VERSION, FILES = 'sgo-files-v1', PAGE_WAIT = 2000;
var SERVED = ["/fonts/fonts.css", "/fonts/ibm-plex-mono-400.woff2", "/fonts/ibm-plex-mono-500.woff2", "/fonts/ibm-plex-mono-600.woff2", "/fonts/ibm-plex-sans-400.woff2", "/fonts/ibm-plex-sans-500.woff2", "/fonts/ibm-plex-sans-600.woff2", "/fonts/shippori-mincho-b1-600.woff2", "/fonts/shippori-mincho-b1-800.woff2", "/icons/apple-touch-icon.png", "/icons/favicon-48.png", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/maskable-192.png", "/icons/maskable-512.png", "/nets/g12-11p.q8.txt?v=4013d9af196a", "/nets/g12-11x.q8.txt?v=3a62a85d076d", "/nets/g12-13.q8.txt?v=fd8847e14453", "/nets/g12-19.q8.txt?v=691514c8ce81", "/nets/g12-19.txt?v=e4758917cfde", "/nets/g12-9n.q8.txt?v=aeb1a460bd93", "/nets/g12-9x.q8.txt?v=f47fb863360c", "/nets/g16-11p.q8.txt?v=ae3051926913", "/nets/g16-11x.q8.txt?v=2e01c2b32758", "/nets/g16-13.q8.txt?v=18c8612e9a5f", "/nets/g16-19.q8.txt?v=5776fc5b2cdb", "/nets/g16-19.txt?v=ab3ad4638102", "/nets/g16-9n.q8.txt?v=44a8198ce0b3", "/nets/g16-9x.q8.txt?v=db7e499d115d", "/nets/g20-11p.q8.txt?v=432fdc161cc6", "/nets/g20-11x.q8.txt?v=c50569529a81", "/nets/g20-13.q8.txt?v=ab5404482d32", "/nets/g20-19.q8.txt?v=78b7d76f8a78", "/nets/g20-19.txt?v=3cf60ff2635c", "/nets/g20-9n.q8.txt?v=4ff8c0f4a17d", "/nets/g20-9x.q8.txt?v=731e81c240d7", "/nets/g24-11p.q8.txt?v=1b9a1f486999", "/nets/g24-11x.q8.txt?v=381d51b62248", "/nets/g24-13.q8.txt?v=c13bff660eb0", "/nets/g24-19.q8.txt?v=b39c0b7c0faa", "/nets/g24-19.txt?v=ccb7e3e7369a", "/nets/g24-9n.q8.txt?v=d0d9e0d0c478", "/nets/g24-9x.q8.txt?v=248c85971877", "/nets/g28-11p.q8.txt?v=f53811c46dcd", "/nets/g28-11x.q8.txt?v=409ee448a135", "/nets/g28-13.q8.txt?v=f6d7a704addd", "/nets/g28-19.q8.txt?v=e0b3936f32c9", "/nets/g28-19.txt?v=d1f19d191ce5", "/nets/g28-9n.q8.txt?v=8ad2cb7ee1fd", "/nets/g28-9x.q8.txt?v=f61b70c47ca5", "/nets/g31-19.q8.txt?v=3c7dd02fb5d1", "/nets/g31-19.txt?v=63f90630ec9a", "/nets/g32-11p.q8.txt?v=02cf78218cad", "/nets/g32-11x.q8.txt?v=2ff1f35fcf6a", "/nets/g32-13.q8.txt?v=be4f0940d129", "/nets/g32-9n.q8.txt?v=c559f2bdcbee", "/nets/g32-9x.q8.txt?v=9fc1b3e2385f", "/nets/g36-11p.q8.txt?v=401b1ef675e3", "/nets/g36-11x.q8.txt?v=de4de4c29a98", "/nets/g36-13.q8.txt?v=8932f9dd7802", "/nets/g36-9n.q8.txt?v=edad8c07796a", "/nets/g36-9x.q8.txt?v=a3b8920a2087", "/nets/g4-11p.q8.txt?v=df67bc433f68", "/nets/g4-11x.q8.txt?v=170a569cff43", "/nets/g4-13.q8.txt?v=f4ffd5fce60d", "/nets/g4-19.q8.txt?v=0947e6d89e97", "/nets/g4-19.txt?v=c394abc5f678", "/nets/g4-9n.q8.txt?v=3a88f3143527", "/nets/g4-9x.q8.txt?v=c26ee2787c93", "/nets/g40-11p.q8.txt?v=654ef4b858b5", "/nets/g40-11p.txt?v=7784e1715de1", "/nets/g40-11x.q8.txt?v=ae5dfe242f28", "/nets/g40-11x.txt?v=dfbdf93b2c9d", "/nets/g40-13.q8.txt?v=51782f00e820", "/nets/g40-13.txt?v=94158f062b0a", "/nets/g40-9n.q8.txt?v=1ef9689e76e0", "/nets/g40-9x.q8.txt?v=db6257e254d2", "/nets/g44-9n.q8.txt?v=eae3f782963a", "/nets/g44-9x.q8.txt?v=49e2e801a843", "/nets/g48-9n.q8.txt?v=44aaf5b37a37", "/nets/g48-9x.q8.txt?v=b381b853b074", "/nets/g52-9n.q8.txt?v=f6b744378af8", "/nets/g52-9x.q8.txt?v=a31c86638c77", "/nets/g56-9n.q8.txt?v=438d981e09bb", "/nets/g56-9x.q8.txt?v=4fae693340a7", "/nets/g60-9n.q8.txt?v=d102787dc1d7", "/nets/g60-9n.txt?v=a0dd42534784", "/nets/g60-9x.q8.txt?v=ab50c951943b", "/nets/g60-9x.txt?v=f96ad2385405", "/nets/g8-11p.q8.txt?v=bbac2af32a7b", "/nets/g8-11x.q8.txt?v=86a44fe544af", "/nets/g8-13.q8.txt?v=9e61a7641ea0", "/nets/g8-19.q8.txt?v=c90dbc3be74b", "/nets/g8-19.txt?v=5d70649885e2", "/nets/g8-9n.q8.txt?v=f4de767afb85", "/nets/g8-9x.q8.txt?v=8f5ef97b7141"]; // the files of nets/ (with ?v=<hash>), fonts/ and icons/ in this build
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
