// POST /api/admin-backup: the administrator's backups (Settings > Backups). The app lists and downloads the copies
// itself (the database rules let administrators read them); this does what needs the server:
//   {"idToken": "...", "action": "now"}                                       save a copy now
//   {"idToken": "...", "action": "restore", "id": "2026-12-05T09:15:03Z", "league": "family"}
//       puts that league back the way it was in the copy. A copy of everything as it is now is saved first, so a
//       restore can itself be undone (restore that copy).
// Both take "key", the tap's idempotency key (lib/once.mjs): a retry after a lost answer gets the first answer again.
//   {"idToken": "...", "action": "offsite"}                                   the weekly copies kept outside Firebase
//   {"idToken": "...", "action": "offsite-get", "id": "2026-12-05T09:15:03Z"}  one of them, to download
// Copies are saved as the mailer login (the rules let it add a copy, never change one); a restore writes with the
// service account, because it puts back picks the rules would refuse (games that have kicked off).
import {caller, signInMailer, database, logEvent, missingDbSettings} from './lib/pickem.mjs';
import {adminReady, adminDb} from './lib/admin.mjs';
import {makeBackup, restorePatch, ID, offsiteStore, offsiteList, OFFSITE_KEEP} from './lib/backup.mjs';
import {once} from './lib/once.mjs';
import {cfpSeason} from '../../phone-app/cfp-core.js';

const reply = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}});
const when = id => new Date(id).toLocaleString('en-US', {timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) + ' ET';

export default async req => {
  if (req.method !== 'POST') return reply({error: 'Use POST.'}, 405);
  const {idToken, action, id, league, key} = await req.json().catch(() => ({}));
  const me = await caller(idToken);
  if (!me.admin) return reply({error: 'Only the administrator can do this.'}, 403);
  if (action === 'offsite' || action === 'offsite-get') {         // Netlify's own storage: no database needed
    const store = offsiteStore();
    if (!store) return reply({ok: true, ready: false, copies: []});
    try {
      if (action === 'offsite') return reply({ok: true, ready: true, keep: OFFSITE_KEEP, copies: await offsiteList(store, {meta: true})});
      if (!ID.test(String(id || ''))) return reply({error: 'Choose a copy.'}, 400);
      const data = await store.get(String(id), {type: 'json'});
      return data ? reply({ok: true, data}) : reply({error: 'That copy is no longer there.'}, 404);
    } catch (e) { return reply({error: "Couldn't reach Netlify's storage: " + e.message}, 502); }
  }
  if (missingDbSettings().length) return reply({error: 'Netlify is missing ' + missingDbSettings().join(', ') + '.'}, 503);
  const seasons = [cfpSeason() - 1, cfpSeason()];
  let q;
  try { q = database(await signInMailer()); } catch (e) { return reply({error: 'The mailer login could not sign in: ' + e.message}, 503); }
  const saveCopy = async (by, before) => {
    try { return await makeBackup(q, {by, before, seasons}); }
    catch (e) { throw Object.assign(new Error(/HTTP 40[13]/.test(e.message) ? 'The database refused. Install the latest database rules (Settings > Database rules) first.' : 'The copy could not be saved: ' + e.message), {status: 502}); }
  };
  try {
    if (action === 'now') {
      return reply({ok: true, ...await once(q, key, async () => {
        const made = await saveCopy(me.user);
        await logEvent(q, me.user, 'Saved a backup');
        return {backup: made};
      })});
    }
    if (action === 'restore') {
      const lg = String(league || '');
      if (!ID.test(String(id || '')) || !/^[A-Za-z0-9 _-]{1,30}$/.test(lg)) return reply({error: 'Choose a copy and a league.'}, 400);
      if (!adminReady()) return reply({error: 'Restoring needs the FIREBASE_SERVICE_ACCOUNT setting in Netlify.'}, 503);
      const admin = adminDb();
      const copy = await admin('GET', `/backups/${id}`);
      if (!copy || !copy.data) return reply({error: 'That copy is no longer there.'}, 404);
      const patch = restorePatch(copy.data, lg);
      if (!patch) return reply({error: `"${lg}" isn't in that copy (it was made before the league was).`}, 404);
      return reply({ok: true, ...await once(q, key, async () => {
        const before = await saveCopy('restore', {lg, from: id});
        await admin('PATCH', '/', patch);              // one update, so it all goes back or nothing does
        await logEvent(q, me.user, `Restored "${lg}" to the backup from ${when(id)}`);
        return {before: before.id};
      })});
    }
    return reply({error: 'Unknown action.'}, 400);
  } catch (e) {
    return reply({error: e.message}, e.status || 500);
  }
};

export const config = {path: '/api/admin-backup', rateLimit: {windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain']}};
