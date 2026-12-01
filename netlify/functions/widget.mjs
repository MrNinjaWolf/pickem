// POST /api/widget {"idToken": "...", "league": "family"}: one player's at-a-glance numbers for the iPhone widget
// (Scriptable, see widget/README.md): this week's picks left and next lock, your record and place, your games with
// live scores, last week's winner, and your season standing. league is optional: without it (or with one the login
// can't see), the first league the login plays in. Read as the mailer login, like /api/picks; the summary never
// shows another player's pick for a game that hasn't kicked off (lib/widget.mjs).
import {caller, signInMailer, database, missingDbSettings, nearbyWeeks, weekGames} from './lib/pickem.mjs';
import {widgetStats} from './lib/widget.mjs';

const reply = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json', 'cache-control': 'no-store'}});
const enc = encodeURIComponent;

export default async req => {
  if (req.method !== 'POST') return reply({error: 'Use POST.'}, 405);
  if (missingDbSettings().length) return reply({error: 'Netlify is missing: ' + missingDbSettings().join(', ')}, 503);
  const {idToken, league} = await req.json().catch(() => ({}));
  const me = await caller(idToken), user = me.user;
  if (!user) return reply({error: 'Please log in again.'}, 401);
  try {
    const q = database(await signInMailer());
    const [tags, weeks] = await Promise.all([q('GET', `/access/${enc(user)}/leagues`), nearbyWeeks().catch(() => [])]);
    const mine = Object.keys(tags || {}).filter(lg => tags[lg] === true).sort((a, b) => a.localeCompare(b));
    if (!mine.length) return reply({error: "Your login isn't in a league yet."}, 403);
    // the league asked for, else the first one this login plays in
    const players = await Promise.all(mine.map(lg => q('GET', `/leagues/${enc(lg)}/profiles`, undefined, {shallow: true}).catch(() => null)));
    const nameIn = i => Object.keys(players[i] || {}).find(n => n.toLowerCase() === user);
    const playing = mine.filter((lg, i) => nameIn(i));
    if (!playing.length) return reply({error: "You're not on a league's player list yet."}, 403);
    const lg = playing.includes(String(league || '')) ? String(league) : playing[0], name = nameIn(mine.indexOf(lg));

    const cur = weeks.find(w => w.cur) || null, i = weeks.indexOf(cur), last = i > 0 ? weeks[i - 1] : null;
    const base = `/leagues/${enc(lg)}`;
    const [settings, profiles, seasonPicks] = await Promise.all([q('GET', base + '/settings'), q('GET', base + '/profiles', undefined, {shallow: true}),
      seasonPicksFor(q, base, cur)]);
    const {season, picks} = seasonPicks;
    const seasonKeys = Object.keys(picks).filter(k => /^\d{4}-[23]-\d{1,2}$/.test(k) && k.startsWith(season + '-'));
    if (cur && !cur.pre && !seasonKeys.includes(cur.key)) seasonKeys.push(cur.key);
    const games = new Map(weeks.map(w => [w.key, w.games]));
    await Promise.all(seasonKeys.filter(k => !games.has(k)).map(async k => games.set(k, await weekGames(k).catch(() => []))));
    return reply(widgetStats({league: lg, name, leagues: playing, week: cur, last, seasonKeys, gamesOf: k => games.get(k),
      picks, profiles, settings, t: Date.now()}));
  } catch (e) {
    console.log('widget: ' + e.message);
    return reply({error: "Couldn't load your numbers right now."}, 500);
  }
};

/** The league's picks for the current season (in the offseason, the latest season with picks). */
async function seasonPicksFor(q, base, cur) {
  let season = cur ? cur.key.split('-')[0] : '';
  if (!season) {
    const keys = Object.keys((await q('GET', base + '/picks', undefined, {shallow: true})) || {}).filter(k => /^\d{4}-/.test(k)).sort();
    season = keys.length ? keys.at(-1).split('-')[0] : String(new Date().getFullYear());
  }
  const picks = (await q('GET', base + '/picks', undefined, {orderBy: '"$key"', startAt: `"${season}-"`, endAt: `"${season}-~"`})) || {};
  return {season, picks};
}

export const config = {path: '/api/widget', rateLimit: {windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain']}};
