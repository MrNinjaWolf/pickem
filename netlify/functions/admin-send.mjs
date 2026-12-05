// POST /api/admin-send {"idToken": "...", "key": "..."}: the Admin tab's "Send a reminder now". key: the tap's
// idempotency key (lib/once.mjs), so a retry after a lost answer doesn't send everyone a second reminder.
import {caller, missingSettings, remindNow, signInMailer, database, logEvent} from './lib/pickem.mjs';
import {once} from './lib/once.mjs';

const reply = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}});

export default async req => {
  if (req.method !== 'POST') return reply({error: 'Use POST.'}, 405);
  const {idToken, key} = await req.json().catch(() => ({}));
  const me = await caller(idToken);
  if (!me.admin) return reply({error: 'Only the administrator can do this.'}, 403);
  if (missingSettings().length) return reply({error: 'Netlify is missing: ' + missingSettings().join(', ')}, 503);
  try {
    const q = database(await signInMailer());
    const r = await once(q, key, async () => {
      const sent = await remindNow();
      await logEvent(q, me.user, `Sent a reminder now (${sent.emails} emails, ${sent.phones} notifications)`);
      return sent;
    });
    return reply({ok: true, ...r});
  }
  catch (e) { return reply({error: e.message}, e.status || 500); }
};

export const config = {path: '/api/admin-send', rateLimit: {windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain']}};
