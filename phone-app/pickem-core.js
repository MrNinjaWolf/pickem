// NFL Pick'Em logic shared by the web app (app.js) and the Netlify functions (netlify/functions/lib/pickem.mjs),
// so the app, the results emails and /api/picks always agree: the weeks of a season, reading ESPN's games,
// who won, the standings and their ranking, and which picks to show while picks are hidden until kickoff.
// Plain functions with no browser or server dependencies, so they can be tested on their own (tests/).

export const ESPN_NFL = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl';

// ---------------------------------------------------------------- the weeks of a season
// From ESPN's own calendar (the 2026 season dropped the Pro Bowl week, so the Super Bowl moved from playoff week 5
// to week 4). The Pro Bowl is never picked. Preseason weeks (pre: true) can be picked, but count only toward the
// preseason rankings, and no emails or notifications go out for them.
const PLAYOFF_NAMES = {'Divisional Round': 'Divisional', 'Conference Championships': 'Conference Championship'};
export function periodsFrom(calendar, yr) {
  const out = [];
  for (const c of calendar || []) {
    const type = +c.value;
    if (type < 1 || type > 3) continue;
    for (const e of c.entries || []) {
      if (/pro bowl/i.test(e.label || '')) continue;
      out.push({label: PLAYOFF_NAMES[e.label] || e.label || 'Week ' + e.value, type, week: +e.value, pre: type === 1, end: Date.parse(e.endDate) || 0});
    }
  }
  if (out.some(p => p.type === 2)) return out;
  return [{label: 'Hall of Fame Weekend', type: 1, week: 1, pre: true}].concat([1, 2, 3].map(n => ({label: 'Preseason Week ' + n, type: 1, week: n + 1, pre: true})),
    Array.from({length: 18}, (_, i) => ({label: 'Week ' + (i + 1), type: 2, week: i + 1})),
    [{label: 'Wild Card', type: 3, week: 1}, {label: 'Divisional', type: 3, week: 2},
     {label: 'Conference Championship', type: 3, week: 3}, {label: 'Super Bowl', type: 3, week: yr >= 2026 ? 4 : 5}]);
}
/** Sort order of a week: preseason, regular season, then playoffs. */
export const periodOrder = p => p.type * 100 + p.week;
/** A week's key ("2026-2-12") in the same order. */
export const weekOrder = key => { const f = key.split('-'); return (+f[1]) * 100 + (+f[2]); };
export const isPreKey = key => key.split('-')[1] === '1';
/** Short name for a week's column: W12, WC, DIV, CONF, SB, HOF, P1. */
export function weekLabel(key) {
  const [, type, week] = key.split('-').map(Number);
  if (type === 2) return 'W' + week;
  if (type === 3) return {1: 'WC', 2: 'DIV', 3: 'CONF', 4: 'SB', 5: 'SB'}[week] || 'P' + week;
  if (type === 1) return week === 1 ? 'HOF' : 'P' + (week - 1);
  return 'T' + type + 'W' + week;
}

// ---------------------------------------------------------------- games
/** One game from an ESPN scoreboard event. state: pre, in or post (a postponed game counts as pre). */
export function parseGame(ev) {
  const comp = ev.competitions[0];
  const g = {id: String(ev.id), date: ev.date || '', away: {}, home: {}};
  for (const c of comp.competitors) {
    const t = c.team || {}, side = c.homeAway === 'home' ? 'home' : 'away';
    const rec = type => ((c.records || []).find(r => r.type === type) || {}).summary || '';
    g[side] = {id: String(t.id || ''), abbr: t.abbreviation || '', name: t.displayName || '', logo: t.logo || '',
               color: '#' + (t.color || '555555'), score: parseInt(c.score, 10) || 0,
               rec: rec('total'), home: rec('home'), road: rec('road')};
  }
  g.tv = comp.broadcast || (((comp.broadcasts || [])[0] || {}).names || [])[0] || '';
  const ty = (ev.status && ev.status.type) || {};
  g.state = ty.state || 'pre';
  g.detail = ty.shortDetail || '';
  if (g.state === 'post' && ty.completed === false) g.state = 'pre';   // postponed games
  return g;
}
/** The winning team's abbreviation, 'TIE', or null before the game is final. */
export const winner = g => g.state !== 'post' ? null : g.away.score > g.home.score ? g.away.abbr : g.home.score > g.away.score ? g.home.abbr : 'TIE';
export const byDate = (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
export const weekIsFinal = list => list.length > 0 && list.every(g => g.state === 'post');

// ---------------------------------------------------------------- standings
// Ranking (season, preseason, the archive and the results emails): 1. most correct picks, 2. +/- (each pick adds the
// margin its team won by, or subtracts the margin it lost by), 3. Pct. A game you don't pick earns nothing. (Ranking
// by Pct first rewarded skipping the hard games.)
const byName = (a, b) => a.localeCompare(b, undefined, {sensitivity: 'base'});
export const pctOf = s => s.c + s.l ? s.c / (s.c + s.l) : -1;
export const rankCmp = (a, b) => b.c - a.c || b.d - a.d || pctOf(b) - pctOf(a) || byName(a.p, b.p);
export const sameRank = (a, b) => a.c === b.c && a.d === b.d && pctOf(a) === pctOf(b);
export const fmtPct = s => s.c + s.l ? (s.c / (s.c + s.l)).toFixed(3).replace(/^0/, '') : '—';
export const fmtDiff = s => (s.d > 0 ? '+' : '') + (s.d || 0);
/** Rank numbers for rows already in rank order (tied rows share a rank). */
export const ranks = rows => { let r = 0; return rows.map((s, i) => (i === 0 || !sameRank(s, rows[i - 1]) ? (r = i + 1) : r)); };

/**
 * Standings over some weeks, in rank order.
 * names: the players; weeks: week keys; gamesOf(key): that week's games; pickOf(name, key, gameId): a pick or nothing.
 * Each row: p (name), c (correct), l (wrong), d (+/-), won (weeks won), perfect (perfect weeks), best (longest run of
 * correct picks), by (correct picks per week, null for a week with no games). Also returns each final week's winners
 * and how many weeks are final.
 */
export function computeStandings(names, weeks, gamesOf, pickOf) {
  const st = names.map(p => ({p, c: 0, l: 0, d: 0, won: 0, by: [], perfect: 0, run: 0, best: 0}));
  const winners = [];
  let finals = 0;
  for (const key of weeks) {
    const list = [...(gamesOf(key) || [])].sort(byDate);
    const counts = st.map(s => {
      let c = 0;
      for (const g of list) {
        const pick = pickOf(s.p, key, g.id);
        if (!pick || g.state !== 'post') continue;
        const w = winner(g);
        if (w === 'TIE') continue;
        if (pick === w) { c++; s.c++; s.run++; s.best = Math.max(s.best, s.run); } else { s.l++; s.run = 0; }
        const t = g.away.abbr === pick ? g.away : g.home.abbr === pick ? g.home : null;
        if (t) s.d += t.score - (t === g.away ? g.home : g.away).score;   // + by how much they won, - by how much they lost
      }
      s.by.push(list.length ? c : null);
      return c;
    });
    if (weekIsFinal(list)) {
      finals++;
      const best = Math.max(0, ...counts), decided = list.filter(g => winner(g) !== 'TIE').length;
      if (best > 0) {
        st.forEach((s, i) => { if (counts[i] === best) s.won++; if (counts[i] === decided && decided) s.perfect++; });
        winners.push({key, names: st.filter((s, i) => counts[i] === best).map(s => s.p), best});
      }
    }
  }
  st.sort(rankCmp);
  return {st, winners, finals};
}

// ---------------------------------------------------------------- picks hidden until kickoff
/**
 * For a database that hides picks until kickoff: the picks one login may see. picks is the database's tree
 * ({week: {name: {gameId: team}}}), kickoffs the saved kickoff times ({week: {gameId: ms}}). The login's own picks
 * always come back; other players' only once that game has kicked off. The rest are listed under hidden
 * ({week: {name: [gameId]}}), game ids only, so the app can show who has picked.
 */
export function revealPicks(picks, kickoffs, user, t) {
  const out = {}, hidden = {}, k = kickoffs || {};
  const started = (w, g) => typeof (k[w] || {})[g] === 'number' && k[w][g] <= t;
  for (const [w, byP] of Object.entries(picks || {})) {
    for (const [p, byG] of Object.entries(byP || {})) {
      const own = p.toLowerCase() === user;
      for (const [g, ab] of Object.entries(byG || {})) {
        if (own || started(w, g)) ((out[w] = out[w] || {})[p] = out[w][p] || {})[g] = ab;
        else ((hidden[w] = hidden[w] || {})[p] = hidden[w][p] || []).push(g);
      }
    }
  }
  return {picks: out, hidden};
}
