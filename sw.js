// Science Trail: the service worker. It keeps the site's own files so the course opens with no connection.
//
// Same-origin GET requests only. Pages (index.html and the other .html pages) are asked from the network first,
// so a new publish is picked up, and come from the cache when there is no connection. Every other file comes
// from the cache at once and is fetched again in the background for the next visit. There is no file list here:
// the page sends one when the visitor presses "Use without internet" (js/core.js, saveOffline).
//
// VERSION changes only when this file's own behaviour changes: a publish does not need to touch it.
var VERSION = 'v1';
var CACHE = 'science-trail-' + VERSION;

self.addEventListener('install', function () { self.skipWaiting(); });

self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.map(function (k) { return k.indexOf('science-trail-') === 0 && k !== CACHE ? caches.delete(k) : null; }));
  }).then(function () { return self.clients.claim(); }));
});

function good(res) { return res && res.status === 200 && res.type === 'basic'; }

// The address a response is kept under: no query, no fragment, and a folder is its index.html.
function keyOf(url) {
  var u = new URL(url, self.location.href);
  u.search = '';
  u.hash = '';
  if (u.pathname.charAt(u.pathname.length - 1) === '/') u.pathname += 'index.html';
  return u.href;
}

function keep(key, res) {
  if (!good(res)) return Promise.resolve();
  var copy = res.clone();
  return caches.open(CACHE).then(function (c) { return c.put(key, copy); }).catch(function () { /* no room: carry on */ });
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  var key = keyOf(req.url);
  var page = req.mode === 'navigate' || /\.html$/.test(new URL(key).pathname);
  if (page) {
    event.respondWith(fetch(req).then(function (res) {
      event.waitUntil(keep(key, res));
      return res;
    }).catch(function () {
      return caches.match(key).then(function (hit) { return hit || Response.error(); });
    }));
    return;
  }
  event.respondWith(caches.match(key).then(function (hit) {
    var fresh = fetch(req).then(function (res) { return keep(key, res).then(function () { return res; }); });
    if (hit) { event.waitUntil(fresh.catch(function () { /* no connection: the kept copy serves */ })); return hit; }
    return fresh;
  }));
});

// "Use without internet": fetch and keep every file of the list, and the fonts a style sheet names.
// A file named in msg.optional may be missing without the whole being called a failure.
// Answers the page with { type: 'offline-progress', done, total } and at the end { type: 'offline-done', failed: [...] }.
self.addEventListener('message', function (event) {
  var msg = event.data || {};
  if (msg.type !== 'offline' || !Array.isArray(msg.urls)) return;
  var port = event.source, todo = [], seen = {}, done = 0, failed = [];
  function add(u) { var k = keyOf(u); if (new URL(k).origin === self.location.origin && !seen[k]) { seen[k] = true; todo.push(k); } }
  function tell(o) { try { if (port) port.postMessage(o); } catch (e) { /* the page has gone */ } }
  var spare = {};
  (Array.isArray(msg.optional) ? msg.optional : []).forEach(function (u) { spare[keyOf(u)] = true; });
  msg.urls.forEach(add);
  function next(i) {
    if (i >= todo.length) { tell({ type: 'offline-done', total: todo.length, failed: failed }); return Promise.resolve(); }
    var k = todo[i];
    return fetch(k, { cache: 'reload' }).then(function (res) {
      if (!good(res)) throw new Error('status ' + res.status);
      var text = /\.css$/.test(new URL(k).pathname) ? res.clone().text() : Promise.resolve('');
      return text.then(function (css) {
        css.replace(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g, function (m, ref) { if (!/^data:/.test(ref)) add(new URL(ref, k).href); return m; });
        return keep(k, res);
      });
    }).catch(function () { if (!spare[k]) failed.push(k); }).then(function () {
      done++;
      tell({ type: 'offline-progress', done: done, total: todo.length });
      return next(i + 1);
    });
  }
  event.waitUntil(next(0));
});
