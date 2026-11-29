// POST /api/picks {"idToken": "...", "league": "family"}: every pick in a database, for a database where the
// administrator hides picks until kickoff (Admin > Pick privacy). The database rules then stop players reading
// each other's picks, so the app gets them here instead: read as the mailer login, with other players' picks
// for games that haven't kicked off left out. Those games are listed under "hidden" (ids only, no teams), so
// the Scorecard can still show who has picked.
import {ADMIN, DOMAIN, whoIs, signInMailer, database, missingDbSettings, fillKickoffs} from './lib/pickem.mjs';

const reply = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json', 'cache-control': 'no-store'}});
const enc = encodeURIComponent;

export default async req => {
  if (req.method !== 'POST') return reply({error: 'Use POST.'}, 405);
  if (missingDbSettings().length) return reply({error: 'Netlify is missing: ' + missingDbSettings().join(', ')}, 503);
  const {idToken, league} = await req.json().catch(() => ({}));
  const lg = String(league || '');
  if (!/^[A-Za-z0-9 _-]{1,30}$/.test(lg)) return reply({error: 'Unknown database.'}, 400);
  let who = '';
  try { who = idToken ? await whoIs(idToken) : ''; } catch (e) { /* invalid or expired */ }
  if (!who.endsWith(DOMAIN)) return reply({error: 'Please log in again.'}, 401);
  const user = who.slice(0, -DOMAIN.length);
  try {
    const q = database(await signInMailer());
    const [tag, picks, kick] = await Promise.all([q('GET', `/access/${enc(user)}/leagues/${enc(lg)}`),
      q('GET', `/leagues/${enc(lg)}/picks`), q('GET', '/kickoffs')]);
    if (tag !== true && user !== ADMIN) return reply({error: "You don't have access to that database."}, 403);
    const k = kick || {};
    await fillKickoffs(q, k, picks, m => console.log('picks:', m));
    const t = Date.now(), out = {}, hidden = {};
    const started = (w, g) => typeof (k[w] || {})[g] === 'number' && k[w][g] <= t;
    for (const [w, byP] of Object.entries(picks || {})) {
      for (const [p, byG] of Object.entries(byP || {})) {
        const own = p.toLowerCase() === user;              // your own picks always come back
        for (const [g, ab] of Object.entries(byG || {})) {
          if (own || started(w, g)) ((out[w] = out[w] || {})[p] = out[w][p] || {})[g] = ab;
          else ((hidden[w] = hidden[w] || {})[p] = hidden[w][p] || []).push(g);
        }
      }
    }
    return reply({picks: out, hidden});
  } catch (e) {
    console.log('picks: ' + e.message);
    return reply({error: "Couldn't load the picks right now."}, 500);
  }
};

export const config = {path: '/api/picks'};
