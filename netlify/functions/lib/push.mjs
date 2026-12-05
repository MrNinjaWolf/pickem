// Phone notifications (Web Push). The push keys ("VAPID") are created on first use and kept in
// the database under /vapid, readable only by the mailer login, so there's nothing to set up.
// Each phone's subscription is saved by the app under /push/<username>/<id>.
import webpush from 'web-push';

const E = k => (process.env[k] || '').trim();

/** The push services phones and browsers use: Google (Chrome, Edge and others on Android), Mozilla (Firefox), Microsoft
 *  (Edge on Windows) and Apple (Safari, and the app added to an iPhone's Home Screen). A saved subscription that points
 *  anywhere else is never sent to, so a made-up one can't make the server call some other site. The database rules
 *  (push/$user/$sub/endpoint) accept the same addresses. */
const PUSH_HOSTS = /^(fcm\.googleapis\.com|[a-z0-9-]+\.google\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com|([a-z0-9-]+\.)*push\.apple\.com)$/;
export function pushAllowed(endpoint) {
  try {
    const u = new URL(String(endpoint));
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && PUSH_HOSTS.test(u.hostname) && String(endpoint).length <= 1024;
  } catch (e) { return false; }
}
const PUSH_TIMEOUT = 8000;                                       // a push service that doesn't answer is skipped this time

/** The push keys, creating them the first time if asked. */
export async function vapidKeys(q, {create = false} = {}) {
  let v = await q('GET', '/vapid').catch(() => null);
  if ((!v || !v.publicKey) && create) {
    try { await q('PUT', '/vapid', webpush.generateVAPIDKeys()); } catch (e) { /* created by another run first */ }
    v = await q('GET', '/vapid').catch(() => null);
  }
  return v && v.publicKey && v.privateKey ? v : null;
}

/** Sends one notification to every phone a player has turned notifications on for. Returns how many got it. */
export async function pushTo(q, keys, user, subs, payload, log = () => {}) {
  webpush.setVapidDetails('mailto:' + (E('GMAIL_USER') || 'admin@pickem.app'), keys.publicKey, keys.privateKey);
  let n = 0;
  for (const [id, sub] of Object.entries(subs || {})) {
    if (!sub || !sub.endpoint || !sub.keys) continue;
    if (!pushAllowed(sub.endpoint)) { log(`skipped a notification address for ${user} that isn't a known push service`); continue; }
    try {
      await webpush.sendNotification({endpoint: sub.endpoint, keys: sub.keys}, JSON.stringify(payload), {TTL: 6 * 3600, timeout: PUSH_TIMEOUT});
      n++;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) {        // the phone turned notifications off: forget it
        await q('DELETE', `/push/${user}/${id}`).catch(() => {});
        log(`removed an expired notification subscription for ${user}`);
      } else log(`could not notify ${user}: ${e.statusCode || ''} ${e.message}`);
    }
  }
  return n;
}
