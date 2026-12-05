// Keeps a copy of the app on the phone so it opens without internet, or quickly on a slow connection.
// It tries the network first, so a new version shows up as soon as it's deployed; if the network takes more than a
// couple of seconds, the copy on the phone opens instead (and the new version is kept for next time).
const CACHE = 'pickem-v7';
const WAIT = 2500;                                     // how long a slow network gets before the copy on the phone opens instead
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
// Which pages opened from the phone's copy (the network was slow): the rest of that page's files come from the same
// copy, so a page never mixes an old index.html with a newer app.js.
const fromCopy = new Set();
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;   // ESPN and Firebase are left alone
  const net = fetch(req).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  });
  const copy = () => caches.match(req, {ignoreSearch: true});
  e.waitUntil(net.catch(() => {}));                   // the fresh copy is kept even when the old one answered first
  if (req.mode === 'navigate') {
    e.respondWith(new Promise(resolve => {
      let done = false;
      const answer = (res, old) => { if (done || !res) return; done = true; clearTimeout(t); if (old && e.resultingClientId) fromCopy.add(e.resultingClientId); resolve(res); };
      const t = setTimeout(() => copy().then(r => answer(r, true)), WAIT);
      net.then(r => answer(r, false), () => copy().then(r => answer(r || Response.error(), true)));
    }));
    return;
  }
  if (fromCopy.has(e.clientId)) { e.respondWith(copy().then(r => r || net)); return; }
  e.respondWith(net.catch(() => copy().then(r => r || Response.error())));
});

// Phone notifications sent by the reminder job.
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = {body: e.data ? e.data.text() : ''}; }
  // Reminders carry how many picks you have left, for the number on the Home Screen icon (0 clears it)
  const badge = typeof d.picksLeft === 'number' && self.navigator && self.navigator.setAppBadge
    ? (d.picksLeft ? self.navigator.setAppBadge(d.picksLeft) : self.navigator.clearAppBadge()).catch(() => {}) : null;
  e.waitUntil(Promise.all([badge, self.registration.showNotification(d.title || "Pick'Em", {body: d.body || '', icon: 'icon-512.png', badge: 'icon-180.png', data: {url: d.url || './'}})]));
});
// Tapped: bring Pick'Em forward if it's already open and tell it what to show (e.g. the CFP page), or open it.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(list => {
    const c = list.find(x => x.url.startsWith(self.location.origin));
    if (!c) return self.clients.openWindow(url);
    c.postMessage({type: 'open', url});
    return c.focus();
  }));
});
