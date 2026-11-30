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

// ---------------------------------------------------------------- team logos and colors on the app's dark screens
/** ESPN's version of a team logo made for dark backgrounds, resized by ESPN's image service (a fraction of the
 *  download: the Raiders' logo goes from about 490 KB to 12 KB). Anything that isn't an ESPN team logo is kept. */
export function teamLogo(url, size = 160) {
  const m = /^https:\/\/a\.espncdn\.com\/i\/teamlogos\/([a-z]+)\/500(?:-dark)?\/((?:scoreboard\/)?[\w-]+\.png)$/i.exec(url || '');
  return m ? `https://a.espncdn.com/combiner/i?img=/i/teamlogos/${m[1]}/500-dark/${m[2]}&w=${size}&h=${size}` : (url || '');
}
/** The same logo in ESPN's regular version (made for light backgrounds), for logos shown on a white circle. */
export const lightLogo = url => (url || '').replace('/500-dark/', '/500/');
const bright = hex => { const n = parseInt(hex.slice(1), 16); return 0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255); };
const hexOf = v => /^#?[0-9a-f]{6}$/i.test(v || '') ? '#' + String(v).replace('#', '').toLowerCase() : null;
/** A team's color that shows up on the dark screens: a near-black color gives way to the team's other color
 *  (Pittsburgh's gold, Houston's red), and a dark navy is lightened a little. Hex in, '#rrggbb' out. */
export function teamColor(color, alt, fallback = '#555555') {
  const c = hexOf(color), a = hexOf(alt), ok = x => x && bright(x) >= 45 && bright(x) <= 235;
  if (!c) return ok(a) ? a : fallback;
  const b = bright(c);
  if (b >= 40) return c;
  if (b < 26 && ok(a)) return a;
  const n = parseInt(c.slice(1), 16), mix = v => Math.round(v * .7 + 255 * .3);
  return '#' + [n >> 16, n >> 8 & 255, n & 255].map(v => mix(v).toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------- custom team names (Admin > Team names)
// A league can keep naming profiles (/leagues/<db>/names/<id>: {name, teams: {DET: 'Detroit Tigers'}}) that change
// the full team names shown on the Picks cards; abbreviations, logos, colors, emails and notifications keep the real
// ones. settings/names: {on, def (the league default), force (a profile everyone must see)}; '' means the real names.
export const NFL_DIVISIONS = [['AFC East', ['BUF', 'MIA', 'NE', 'NYJ']], ['AFC North', ['BAL', 'CIN', 'CLE', 'PIT']],
  ['AFC South', ['HOU', 'IND', 'JAX', 'TEN']], ['AFC West', ['DEN', 'KC', 'LV', 'LAC']], ['NFC East', ['DAL', 'NYG', 'PHI', 'WSH']],
  ['NFC North', ['CHI', 'DET', 'GB', 'MIN']], ['NFC South', ['ATL', 'CAR', 'NO', 'TB']], ['NFC West', ['ARI', 'LAR', 'SF', 'SEA']]];
/** Which naming profile a player sees ('' for the real names): none while the feature is off; else the profile the
 *  administrator forces on everyone; else the player's own choice on this phone ('regular' for the real names);
 *  else the league default. A profile that no longer exists is passed over. */
export function namesProfile(cfg, profiles, mine) {
  const c = cfg || {}, has = id => !!(id && profiles && profiles[id]);
  if (!c.on) return '';
  if (has(c.force)) return c.force;
  if (mine === 'regular') return '';
  if (has(mine)) return mine;
  return has(c.def) ? c.def : '';
}

// ---------------------------------------------------------------- games
/** One game from an ESPN scoreboard event. state: pre, in or post (a postponed game counts as pre). */
export function parseGame(ev) {
  const comp = ev.competitions[0];
  const g = {id: String(ev.id), date: ev.date || '', away: {}, home: {}};
  for (const c of comp.competitors) {
    const t = c.team || {}, side = c.homeAway === 'home' ? 'home' : 'away';
    const rec = type => ((c.records || []).find(r => r.type === type) || {}).summary || '';
    g[side] = {id: String(t.id || ''), abbr: t.abbreviation || '', name: t.displayName || '', logo: teamLogo(t.logo),
               color: teamColor(t.color, t.alternateColor), score: parseInt(c.score, 10) || 0,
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
// How the season standings rank players is each league's choice (Admin > Standings, saved in
// /leagues/<db>/settings/rank), so players who joined late aren't punished for the weeks they missed:
//   pct   (the default) Pct since joining: correct picks ÷ the games played since the player's first week. A game
//         you skip counts as a miss, so skipping hard games doesn't help. A player needs `min` weeks to be ranked
//         (early in the season, as many weeks as anyone has).
//   fill  Correct picks, with each week before a player joined counted as that week's average ('avg') or lowest
//         ('low') score among the players who picked that week.
//   drop  Correct picks, leaving out each player's `drop` worst finished weeks (a missed week is 0, so it goes first).
//   total Correct picks for the season. A missed week is 0.
// A player joins in the first week they pick anything, unless the administrator set their week (settings/start:
// {name: week key}). Ties go to +/- (each pick adds the margin its team won by, or subtracts the margin it lost by),
// then Pct; with pct, to +/- per game, then more correct picks. The preseason always ranks by correct picks.
const byName = (a, b) => a.localeCompare(b, undefined, {sensitivity: 'base'});
export const RANK_MODES = ['pct', 'fill', 'drop', 'total'];
export const RANK_DEFAULT = {mode: 'pct', min: 3, fill: 'avg', drop: 2};
/** The ranking a league chose, from its settings (/leagues/<db>/settings), with the defaults for anything missing. */
export function readRanking(settings) {
  const s = settings && typeof settings === 'object' ? settings : {}, r = s.rank && typeof s.rank === 'object' ? s.rank : {};
  const int = (v, d) => Number.isInteger(v) && v >= 1 && v <= 8 ? v : d, start = {};
  for (const [p, k] of Object.entries(s.start && typeof s.start === 'object' ? s.start : {}))
    if (typeof k === 'string' && /^20\d\d-[23]-\d{1,2}$/.test(k)) start[p] = k;
  return {mode: RANK_MODES.includes(r.mode) ? r.mode : RANK_DEFAULT.mode, min: int(r.min, RANK_DEFAULT.min),
    fill: r.fill === 'low' ? 'low' : 'avg', drop: int(r.drop, RANK_DEFAULT.drop), start};
}
export const pctOf = s => s.c + s.l ? s.c / (s.c + s.l) : -1;
export const rankCmp = (a, b) => b.ranked - a.ranked || b.score - a.score || b.tb - a.tb || b.tb2 - a.tb2 || byName(a.p, b.p);
export const sameRank = (a, b) => a.ranked === b.ranked && a.score === b.score && a.tb === b.tb && a.tb2 === b.tb2;
export const fmtPct = s => s.c + s.l ? (s.c / (s.c + s.l)).toFixed(3).replace(/^0/, '') : '—';
export const fmtDiff = s => (s.d > 0 ? '+' : '') + (s.d || 0);
/** A row's ranking number as shown: .641 for pct, a whole number of correct picks otherwise. */
export const fmtScore = (s, mode) => mode === 'pct' ? (s.of ? s.score.toFixed(3).replace(/^0/, '') : '—') : String(s.score);
/** A few words on how a ranking works, for the results emails ("Season standings by ..."). */
export const rankBy = r => ({pct: 'Pct since joining', fill: 'correct picks, with weeks before joining filled in',
  drop: `correct picks, leaving out each player's ${r.drop} worst week${r.drop === 1 ? '' : 's'}`}[r.mode] || 'correct picks');
// ---------------------------------------------------------------- the week's winner
// The most correct picks wins the week. From Week 12 of 2026 on, a tie on correct picks goes to the best +/- for
// the week: each pick adds the margin its team won by or subtracts the margin it lost by, and a game you didn't
// pick counts as a loss by its margin (so skipping a game never helps). Still tied: they share the week. Weeks
// before then keep the shared wins they had.
export const WEEK_TB_FROM = '2026-2-12';
export const weekTiebreak = key => { const y = +key.split('-')[0], f = WEEK_TB_FROM.split('-'); return y > +f[0] || (y === +f[0] && weekOrder(key) >= weekOrder(WEEK_TB_FROM)); };
/** A player's +/- for the week's tiebreaker, over the week's finished games. pick(gameId): their team, or nothing. */
export function weekDiff(list, pick) {
  let d = 0;
  for (const g of list) {
    if (g.state !== 'post') continue;
    const m = Math.abs(g.away.score - g.home.score), p = pick(g.id);
    if (!m) continue;                                  // a tied game counts for nobody
    const t = p === g.away.abbr ? g.away : p === g.home.abbr ? g.home : null;
    d += t ? t.score - (t === g.away ? g.home : g.away).score : -m;
  }
  return d;
}
/**
 * Who has won the week (or is leading it, while games are still being played). list: the week's games; names: the
 * players; pick(name, gameId): a pick or nothing. Returns best (most correct picks), names (the winners), tied (everyone
 * with best), and diff ({name: +/-} for the tied players, when the tiebreaker was used). No winner while best is 0.
 */
export function weekWinners(key, list, names, pick) {
  const right = p => list.filter(g => { const w = winner(g); return w && w !== 'TIE' && pick(p, g.id) === w; }).length;
  const counts = names.map(right), best = Math.max(0, ...counts);
  if (!best) return {best: 0, names: [], tied: [], diff: {}};
  const tied = names.filter((p, i) => counts[i] === best), diff = {};
  if (tied.length < 2 || !weekTiebreak(key)) return {best, names: tied, tied, diff};
  for (const p of tied) diff[p] = weekDiff(list, id => pick(p, id));
  const hi = Math.max(...tied.map(p => diff[p]));
  return {best, names: tied.filter(p => diff[p] === hi), tied, diff};
}

/**
 * Everyone's place for one week (players with at least one decided pick), best first: most correct picks, then (from
 * Week 12 of 2026) +/- for the week, so 1st place is exactly weekWinners()' winners. Rows: {p, c, l, d, place}; tied
 * rows share a place.
 */
export function weekPlaces(key, list, names, pick) {
  const tb = weekTiebreak(key);
  const rows = names.map(p => {
    let c = 0, l = 0;
    for (const g of list) { const w = winner(g), x = pick(p, g.id); if (!w || w === 'TIE' || !x) continue; if (x === w) c++; else l++; }
    return {p, c, l, d: tb ? weekDiff(list, id => pick(p, id)) : 0};
  }).filter(r => r.c + r.l);
  rows.sort((a, b) => b.c - a.c || b.d - a.d || byName(a.p, b.p));
  rows.forEach((r, i) => { r.place = i && rows[i - 1].c === r.c && rows[i - 1].d === r.d ? rows[i - 1].place : i + 1; });
  return rows;
}

// ---------------------------------------------------------------- competition extras (Admin > Competition)
// Each league's administrator switches these on or off (/leagues/<db>/settings/extras); all are on unless switched off.
// settings/inactive ({name: true}) lists players the administrator has set aside: they're hidden from the Scorecard
// and Standings, get no reminders or results, and can't pick (the database rules check it) until they're brought back.
export const EXTRAS = ['crown', 'card', 'gold', 'streaks', 'race', 'awards', 'lone', 'hot', 'defend', 'hall', 'autosave'];
export const extraOn = (settings, k) => ((((settings || {}).extras) || {})[k]) !== false;
export const inactiveIn = settings => new Set(Object.keys(((settings || {}).inactive) || {}).filter(n => settings.inactive[n] === true));

/** The players with the season's best rank (usually one), from standings rows in rank order. */
export const champions = st => { const r = ranks(st); return st.filter((s, i) => r[i] === 1 && s.c + s.l).map(s => s.p); };

/**
 * The week's awards once it's final. upset: the winning pick the smallest share of the league made (under half, by at
 * least one player, with three or more picking that game): {id, team, names, of}. ouch: another game most of the
 * league got wrong: {id, team (the losing team they picked), winner, wrong, of}. Either can be null.
 */
export function weekAwards(list, names, pick) {
  const rows = [];
  for (const g of list) {
    const w = winner(g);
    if (!w || w === 'TIE') continue;
    const who = names.filter(p => pick(p, g.id)), right = who.filter(p => pick(p, g.id) === w);
    if (who.length < 3) continue;
    rows.push({g, w, of: who.length, right, wrong: who.length - right.length, m: Math.abs(g.away.score - g.home.score)});
  }
  const up = rows.filter(r => r.right.length && r.right.length / r.of < 0.5)
    .sort((a, b) => a.right.length / a.of - b.right.length / b.of || a.right.length - b.right.length || b.m - a.m || byDate(a.g, b.g))[0];
  const ouch = rows.filter(r => r !== up && r.wrong / r.of > 0.5)
    .sort((a, b) => b.wrong / b.of - a.wrong / a.of || b.wrong - a.wrong || b.m - a.m || byDate(a.g, b.g))[0];
  return {upset: up ? {id: up.g.id, team: up.w, names: up.right, of: up.of} : null,
    ouch: ouch ? {id: ouch.g.id, team: ouch.w === ouch.g.away.abbr ? ouch.g.home.abbr : ouch.g.away.abbr, winner: ouch.w, wrong: ouch.wrong, of: ouch.of} : null};
}

/** Lone-wolf picks: a team only one player picked, in a game three or more players picked. {gameId: name}. */
export function lonePicks(list, names, pick) {
  const out = {};
  for (const g of list) {
    const who = names.filter(p => pick(p, g.id));
    if (who.length < 3) continue;
    for (const t of [g.away.abbr, g.home.abbr]) { const on = who.filter(p => pick(p, g.id) === t); if (on.length === 1) out[g.id] = on[0]; }
  }
  return out;
}

/**
 * The race for the week while it's being played. names: players with picks this week.
 * now: who would win if the games being played ended with the current score (null when none is being played).
 * Then every way the games still to finish could go (up to 16), with the +/- tiebreaker (from Week 12 of 2026):
 * alive (can still win the week, or share it), out (can't), clinched (wins outright however the games go), and
 * needs ({name: [teams]}: the teams that must win for that player to stay in it, when there are any).
 *
 * When players finish level on correct picks, +/- decides it, and the final margins of the unfinished games aren't
 * known: any margin of 1 point or more is possible. Between two level players X and Y, a game X got right and Y
 * didn't moves X ahead by twice its margin (as much as it takes); one Y got right and X didn't moves Y ahead by at
 * least 2; the rest move them equally. So X can still beat (or equal) Y if there's a game of the first kind, or if
 * X's +/- from the finished games is at least 2 ahead for each game of the second kind; X is sure to beat Y if there's
 * no game of the second kind and X stays ahead with every margin at 1. Before Week 12 of 2026 a tie was shared.
 */
export function weekRace(key, list, names, pick) {
  const playing = list.some(g => g.state === 'in');
  const now = playing ? weekWinners(key, list.map(g => g.state === 'in' ? {...g, state: 'post'} : g), names, pick) : null;
  const left = list.filter(g => g.state !== 'post'), base = names.map(p => list.filter(g => { const w = winner(g); return w && w !== 'TIE' && pick(p, g.id) === w; }).length);
  if (left.length > 16 || !names.length) return {now, alive: [...names], out: [], clinched: null, needs: {}, left: left.length};
  const n = left.length, P = names.length, tb = weekTiebreak(key), alive = Array(P).fill(false), always = Array(P).fill(true);
  const d0 = names.map(p => weekDiff(list, id => pick(p, id)));       // +/- from the finished games
  const side = names.map(p => left.map(g => pick(p, g.id) === g.away.abbr ? 0 : pick(p, g.id) === g.home.abbr ? 1 : -1));   // -1: no pick
  const can = names.map(() => left.map(() => [false, false]));     // [player][game][0: away wins, 1: home wins] -> can still win
  for (let mask = 0; mask < 1 << n; mask++) {
    const won = j => (mask >> j) & 1, tot = base.slice();
    for (let i = 0; i < P; i++) for (let j = 0; j < n; j++) if (side[i][j] === won(j)) tot[i]++;
    const hi = Math.max(...tot), level = [];
    for (let i = 0; i < P; i++) if (tot[i] === hi) level.push(i);
    for (let i = 0; i < P; i++) {
      let win = level.includes(i), sure = win && level.length === 1;
      if (win && level.length > 1 && tb) {                          // level on correct picks: the tiebreaker
        sure = true;
        for (const k of level) {
          if (k === i) continue;
          let a = 0, b = 0;                                          // games only i got right / only k got right
          for (let j = 0; j < n; j++) { const x = side[i][j] === won(j), y = side[k][j] === won(j); if (x && !y) a++; else if (y && !x) b++; }
          const d = d0[i] - d0[k];
          if (!a && d - 2 * b < 0) win = false;
          if (b || d + 2 * a <= 0) sure = false;
        }
      }
      if (win) { alive[i] = true; for (let j = 0; j < n; j++) can[i][j][won(j)] = true; }
      if (!sure) always[i] = false;
    }
  }
  const needs = {};
  names.forEach((p, i) => {
    if (!alive[i]) return;
    const must = left.map((g, j) => can[i][j][0] && !can[i][j][1] ? g.away.abbr : can[i][j][1] && !can[i][j][0] ? g.home.abbr : null).filter(Boolean);
    if (must.length) needs[p] = must;
  });
  const clinched = names.find((p, i) => always[i]) || null;
  return {now, alive: names.filter((p, i) => alive[i]), out: names.filter((p, i) => !alive[i]), clinched, needs, left: n};
}

/**
 * Hot and cold over the last three finished weeks: a player's share of correct picks in the weeks they played (a game
 * they skipped that week counts as a miss), against the whole league's. 10 points better is hot, 10 worse is cold.
 * Players need two of the three weeks. Returns {name: {t: 'hot' | 'cold', pct, league}}; empty before three weeks.
 */
export function hotCold(names, weeks, gamesOf, pickOf) {
  const last = weeks.filter(k => weekIsFinal(gamesOf(k) || [])).slice(-3);
  if (last.length < 3) return {};
  const rows = names.map(p => {
    let c = 0, n = 0, played = 0;
    for (const k of last) {
      const list = (gamesOf(k) || []).filter(g => winner(g) && winner(g) !== 'TIE');
      if (!list.some(g => pickOf(p, k, g.id))) continue;
      played++; n += list.length; c += list.filter(g => pickOf(p, k, g.id) === winner(g)).length;
    }
    return {p, c, n, played};
  }).filter(r => r.played >= 2 && r.n);
  const C = rows.reduce((a, r) => a + r.c, 0), N = rows.reduce((a, r) => a + r.n, 0), out = {};
  if (rows.length < 3 || !N) return out;
  for (const r of rows) {
    const pct = r.c / r.n, league = C / N;
    if (pct - league >= 0.1) out[r.p] = {t: 'hot', pct, league};
    else if (league - pct >= 0.1) out[r.p] = {t: 'cold', pct, league};
  }
  return out;
}

/** Weeks won in a row, from computeStandings' winners (in week order): {best: {name: n}, now: {name: n}} (2 or more). */
export function winStreaks(winners) {
  const run = {}, best = {}, now = {};
  for (const w of winners) {
    for (const p of Object.keys(run)) if (!w.names.includes(p)) delete run[p];
    for (const p of w.names) { run[p] = (run[p] || 0) + 1; best[p] = Math.max(best[p] || 0, run[p]); }
  }
  for (const [p, n] of Object.entries(run)) if (n >= 2) now[p] = n;
  for (const p of Object.keys(best)) if (best[p] < 2) delete best[p];
  return {best, now};
}

/** Rank numbers for rows already in rank order (tied rows share a rank; a row not ranked yet gets null). */
export const ranks = rows => { let r = 0; return rows.map((s, i) => !s.ranked ? null : (i === 0 || !sameRank(s, rows[i - 1]) ? (r = i + 1) : r)); };

/**
 * Standings over some weeks of one season, in rank order.
 * names: the players; weeks: week keys in order; gamesOf(key): that week's games; pickOf(name, key, gameId): a pick
 * or nothing; ranking: from readRanking() (or part of one, e.g. {mode: 'total'}; the rest are the defaults).
 * Each row: p (name), c (correct), l (wrong), d (+/-), won (weeks won), perfect (perfect weeks), best (longest run
 * of correct picks), by (correct picks per week, null for a week with no games), join (the week the player joined,
 * or null), cnt / of / weeks (correct picks, decided games and weeks with results since joining), score (what the
 * ranking counts), ranked (false while a pct player has too few weeks, or has never picked), and per week: wk (the
 * number the ranking used) and tag ('fill': filled in, 'drop': left out, 'out': before joining, not counted).
 * Also returns each final week's winners ({key, names, best, and diff when the +/- tiebreaker decided it}), how many
 * weeks are final, and need (the weeks a pct player needs).
 */
export function computeStandings(names, weeks, gamesOf, pickOf, ranking) {
  const R = {...RANK_DEFAULT, start: {}, ...(ranking || {})};
  const st = names.map(p => ({p, c: 0, l: 0, d: 0, won: 0, by: [], perfect: 0, run: 0, best: 0, dw: [], any: [], tag: []}));
  const winners = [], n = [], final = [];
  let finals = 0;
  weeks.forEach((key, i) => {
    const list = [...(gamesOf(key) || [])].sort(byDate);
    n.push(list.filter(g => g.state === 'post' && winner(g) !== 'TIE').length);       // games with a winner so far
    final.push(weekIsFinal(list));
    const counts = st.map(s => {
      let c = 0, d = 0, any = false;
      for (const g of list) {
        const pick = pickOf(s.p, key, g.id);
        if (!pick) continue;
        any = true;
        if (g.state !== 'post') continue;
        const w = winner(g);
        if (w === 'TIE') continue;
        if (pick === w) { c++; s.c++; s.run++; s.best = Math.max(s.best, s.run); } else { s.l++; s.run = 0; }
        const t = g.away.abbr === pick ? g.away : g.home.abbr === pick ? g.home : null;
        if (t) d += t.score - (t === g.away ? g.home : g.away).score;   // + by how much they won, - by how much they lost
      }
      s.by.push(list.length ? c : null); s.dw.push(d); s.any.push(any); s.d += d;
      return c;
    });
    if (final[i]) {
      finals++;
      const decided = n[i], w = weekWinners(key, list, st.map(s => s.p), (p, id) => pickOf(p, key, id));
      if (w.best > 0) {
        st.forEach((s, j) => { if (w.names.includes(s.p)) s.won++; if (counts[j] === decided && decided) s.perfect++; });
        winners.push({key, names: w.names, best: w.best, ...(w.names.length < w.tied.length ? {diff: w.diff[w.names[0]]} : {})});
      }
    }
  });

  // the week each player joined: the administrator's choice, else their first pick (from: its index, -1 for never)
  const yr = weeks.length ? weeks[0].split('-')[0] : '';
  for (const s of st) {
    const set = R.start[s.p];
    if (set && set.split('-')[0] === yr) { const i = weeks.findIndex(k => weekOrder(k) >= weekOrder(set)); s.from = i < 0 ? weeks.length : i; }
    else s.from = s.any.indexOf(true);
    s.join = s.from >= 0 && s.from < weeks.length ? weeks[s.from] : null;
    const since = weeks.map((_, i) => s.from >= 0 && i >= s.from);
    s.cnt = 0; s.of = 0; s.weeks = 0;
    let dd = 0;
    since.forEach((on, i) => { if (on && n[i]) { s.cnt += s.by[i] || 0; s.of += n[i]; s.weeks++; dd += s.dw[i]; } });
    s.wk = s.by.slice();
    s.score = s.c; s.tb = s.d; s.tb2 = pctOf(s); s.ranked = true;
    if (R.mode === 'pct') {
      s.score = s.of ? s.cnt / s.of : 0; s.tb = s.of ? dd / s.of : 0; s.tb2 = s.cnt;
      weeks.forEach((_, i) => { if (!since[i] && s.by[i] !== null) { s.tag[i] = 'out'; s.wk[i] = null; } });
    }
  }
  const need = Math.min(R.min, Math.max(0, ...st.map(s => s.weeks)));
  if (R.mode === 'pct') for (const s of st) s.ranked = s.of > 0 && s.weeks >= need && s.any.includes(true);
  if (R.mode === 'fill') {
    // each week's stand-in score: the average (rounded) or lowest of the players who had joined and picked that week
    const fills = weeks.map((_, i) => {
      const v = st.filter(q => q.from >= 0 && i >= q.from && q.any[i]).map(q => q.by[i] || 0);
      return v.length ? (R.fill === 'low' ? Math.min(...v) : Math.round(v.reduce((a, b) => a + b, 0) / v.length)) : 0;
    });
    for (const s of st) {
      if (s.from < 0) continue;                                    // never picked: nothing to fill in
      weeks.forEach((_, i) => { if (i < s.from && n[i]) { s.tag[i] = 'fill'; s.wk[i] = fills[i]; } });
      s.score = s.wk.reduce((a, v) => a + (v || 0), 0);
    }
  }
  if (R.mode === 'drop') {
    const done = weeks.map((_, i) => i).filter(i => final[i]), k = Math.min(R.drop, Math.max(0, done.length - 1));
    for (const s of st) {
      for (const i of [...done].sort((a, b) => (s.by[a] || 0) - (s.by[b] || 0) || a - b).slice(0, k)) s.tag[i] = 'drop';
      s.score = s.by.reduce((a, v, i) => a + (s.tag[i] === 'drop' ? 0 : v || 0), 0);
    }
  }
  for (const s of st) { delete s.dw; delete s.any; delete s.run; }
  st.sort(rankCmp);
  return {st, winners, finals, need: R.mode === 'pct' ? need : 0};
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
