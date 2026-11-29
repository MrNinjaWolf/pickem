// Keeps a copy of the app on the phone so it opens without internet.
// It always tries the network first, so a new version shows up as soon as it's deployed.
const CACHE = 'pickem-v3';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;   // ESPN and Firebase are left alone
  e.respondWith(fetch(req).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req, {ignoreSearch: true}).then(r => r || Response.error())));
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
