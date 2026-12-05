// POST /api/admin-remove-login {"idToken": "...", "user": "bob", "league": "family"}: deletes a login that plays in no
// other league, with everything kept for it outside the league: its email address, phone notification subscriptions,
// notification choices, password reset links and access tags, then the login itself (Firebase Authentication), so it
// can't sign in again. The app calls it when the administrator removes a player from their last league (Remove
// player > "Also delete the login"); the league's own data (the player, their picks) is deleted by the app.
// Refused for a login that's still in another league, for an administrator, for the mailer, and for yourself.
import {ADMIN, MAILER, caller, signInMailer, database, logEvent, missingSettings} from './lib/pickem.mjs';
import {adminReady, adminDb, lookupUser, markedAdmin, deleteUser} from './lib/admin.mjs';
import {removeAll} from './lib/batch.mjs';

const reply = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}});

export default async req => {
  if (req.method !== 'POST') return reply({error: 'Use POST.'}, 405);
  const {idToken, user, league} = await req.json().catch(() => ({}));
  const me = await caller(idToken);
  if (!me.admin) return reply({error: 'Only the administrator can delete logins.'}, 403);
  const u = String(user || '').toLowerCase(), lg = String(league || '');
  if (!/^[a-z0-9_-]{1,40}$/.test(u) || !/^[A-Za-z0-9 _-]{1,30}$/.test(lg)) return reply({error: 'That is not a username and league.'}, 400);
  if (u === me.user || u === MAILER || u === ADMIN) return reply({error: `The login "${u}" can't be deleted here.`}, 400);
  if (!adminReady()) return reply({error: 'Netlify is missing the FIREBASE_SERVICE_ACCOUNT setting.', code: 'NOT_SET_UP'}, 503);
  try {
    const db = adminDb();
    const [tags, resets, found] = await Promise.all([db('GET', `/access/${u}/leagues`), db('GET', '/resets'), lookupUser(u)]);
    const others = Object.keys(tags || {}).filter(k => k !== lg && tags[k] === true);
    if (others.length) return reply({error: `"${u}" still plays in ${others.join(', ')}. Remove them there first.`, code: 'OTHER_LEAGUES'}, 409);
    if (found && markedAdmin(found)) return reply({error: `"${u}" is an administrator, so the login is kept.`}, 400);
    const links = Object.entries(resets || {}).filter(([, r]) => r && r.user === u).map(([h]) => `resets/${h}`);
    await removeAll(db, [`access/${u}`, `emails/${u}`, `push/${u}`, `prefs/${u}`, `resetlog/${u}`, ...links]);
    if (found) await deleteUser(found.localId);
    if (!missingSettings().length) await logEvent(database(await signInMailer()), me.user, `Deleted the login "${u}" and its email address and notification settings`);
    return reply({ok: true, login: !!found});
  } catch (e) {
    return reply({error: 'Could not delete the login: ' + e.message}, 500);
  }
};

export const config = {path: '/api/admin-remove-login', rateLimit: {windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain']}};
