// POST /api/admin-send {"idToken": "..."}: the Admin tab's "Send a reminder now".
import {caller, missingSettings, remindNow, signInMailer, database, logEvent} from './lib/pickem.mjs';

const reply = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}});

export default async req => {
  if (req.method !== 'POST') return reply({error: 'Use POST.'}, 405);
  const {idToken} = await req.json().catch(() => ({}));
  const me = await caller(idToken);
  if (!me.admin) return reply({error: 'Only the administrator can do this.'}, 403);
  if (missingSettings().length) return reply({error: 'Netlify is missing: ' + missingSettings().join(', ')}, 503);
  try {
    const r = await remindNow();
    await logEvent(database(await signInMailer()), me.user, `Sent a reminder now (${r.emails} emails, ${r.phones} notifications)`);
    return reply({ok: true, ...r});
  }
  catch (e) { return reply({error: e.message}, 500); }
};

export const config = {path: '/api/admin-send', rateLimit: {windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain']}};
