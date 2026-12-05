// POST /api/report {"what": "TypeError: … at app.js:120:5", "page": "picks"}: an error in the app, sent by the phone
// that hit it, so the administrator sees it in Settings > Activity under Problems. No login is needed (the sign-in
// page can break too) and nothing personal is kept: the message is cleaned of email addresses, IP addresses, long
// tokens and player names (scrub() in lib/pickem.mjs), the same problem on the same day is counted rather than
// stored again, a day holds at most 200, and each one is deleted after 14 days. Netlify limits how often one address
// can send.
import {signInMailer, database, missingDbSettings, reportProblem} from './lib/pickem.mjs';

const reply = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json', 'cache-control': 'no-store'}});

export default async req => {
  if (req.method !== 'POST') return reply({error: 'Use POST.'}, 405);
  if (+(req.headers.get('content-length') || 0) > 4096) return reply({error: 'Too long.'}, 413);
  const {what, page} = await req.json().catch(() => ({}));
  if (typeof what !== 'string' || !what.trim()) return reply({error: 'Nothing to report.'}, 400);
  if (missingDbSettings().length) return reply({ok: false});
  try {
    const q = database(await signInMailer());
    return reply({ok: await reportProblem(q, 'app', what.slice(0, 1000), typeof page === 'string' ? page : '')});
  } catch (e) {
    return reply({ok: false});                             // the report is best effort; the app doesn't wait on it
  }
};

export const config = {path: '/api/report', rateLimit: {windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain']}};
