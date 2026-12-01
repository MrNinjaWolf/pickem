// The at-a-glance summary behind /api/widget (the Scriptable widget for iPhone, see widget/README.md). A pure
// function, so it can be tested: the handler (../widget.mjs) loads the data and passes it in.
//
// Pick privacy: when the league hides picks until kickoff, nothing here reveals another player's pick for a game
// that hasn't started. The week's places, the season standings, the leaders and how many players share your pick
// only count games that have started, and the week race (which looks ahead at everyone's picks) is only included
// once every game has kicked off, as on the Scorecard.
import {computeStandings, ranks, readRanking, fmtScore, rankBy, weekPlaces, weekWinners, weekRace, weekDiff, weekTiebreak,
  winner, byDate, weekOrder, inactiveIn, extraOn, hotCold, winStreaks, isPreKey, weekIsFinal} from '../../../phone-app/pickem-core.js';

const started = (g, t) => g.state !== 'pre' || Date.parse(g.date) <= t;

/** A game as the widget draws it, with your pick and how it's going. */
function gameRow(g, mine, share) {
  const w = winner(g), lead = g.away.score === g.home.score ? null : g.away.score > g.home.score ? g.away.abbr : g.home.abbr;
  const status = !mine ? 'none' : g.state === 'pre' ? 'pending' : g.state === 'post' ? (w === 'TIE' ? 'tie' : w === mine ? 'win' : 'loss')
    : !lead ? 'tied' : lead === mine ? 'winning' : 'losing';
  const team = x => ({abbr: x.abbr, name: x.name, score: x.score, logo: x.logo, color: x.color, rec: x.rec});
  return {id: g.id, date: g.date, state: g.state, detail: g.detail, tv: g.tv, away: team(g.away), home: team(g.home), pick: mine || null, status,
    ...(share ? {share} : {})};
}

/**
 * Everything the widget shows for one player in one league.
 *   league, name      the league and the player's name in it
 *   leagues           the leagues this login can switch to
 *   week              the current week {key, label, pre, games} (null in the offseason)
 *   last              the week before it, or null
 *   seasonKeys        the season's week keys that have picks (any order)
 *   gamesOf(key)      that week's games (already loaded)
 *   picks             the league's picks for the season {week: {name: {gameId: team}}}
 *   profiles          the league's players {name: ...}
 *   settings          the league's settings (/leagues/<db>/settings)
 *   t                 now (ms)
 */
export function widgetStats({league, name, leagues = [], week, last, seasonKeys, gamesOf, picks, profiles, settings, t}) {
  settings = settings || {};
  const hide = !!settings.hidePicks, out = inactiveIn(settings);
  const names = Object.keys(profiles || {}).filter(n => !out.has(n) || n === name);
  const pickOf = (n, k, id) => (((picks || {})[k] || {})[n] || {})[id];
  const res = {v: 1, t, league, name, leagues, week: null, games: [], last: null, season: null, race: null};

  // ---- this week
  if (week) {
    const games = [...week.games].sort(byDate), k = week.key, mine = id => pickOf(name, k, id);
    const open = games.filter(g => g.state === 'pre' && Date.parse(g.date) > t), unpicked = open.filter(g => !mine(g.id));
    const kicks = games.map(g => Date.parse(g.date)).filter(x => !isNaN(x));
    // only games that have started count for the places and leaders, so a hidden pick never shows through
    const seen = games.filter(g => started(g, t)), pick = (n, id) => pickOf(n, k, id);
    const places = weekPlaces(k, seen, names, pick), me = places.find(r => r.p === name);
    const live = games.filter(g => g.state === 'in');
    const now = live.length ? weekWinners(k, seen.map(g => g.state === 'in' ? {...g, state: 'post'} : g), names, pick) : weekWinners(k, seen, names, pick);
    let c = 0, l = 0, pend = 0;
    for (const g of games) {
      const p = mine(g.id), w = winner(g);
      if (!p) continue;
      if (!w) pend++; else if (w !== 'TIE') { if (p === w) c++; else l++; }
    }
    res.week = {key: k, label: week.label, pre: !!week.pre, state: !games.length ? 'none' : weekIsFinal(games) ? 'final' : live.length || seen.length ? 'live' : 'upcoming',
      total: games.length, picked: games.filter(g => mine(g.id)).length, open: open.length, left: unpicked.length,
      nextKick: open.length ? Math.min(...open.map(g => Date.parse(g.date))) : null,
      nextLock: unpicked.length ? Math.min(...unpicked.map(g => Date.parse(g.date))) : null,     // your next unpicked game
      first: kicks.length ? Math.min(...kicks) : null, last: kicks.length ? Math.max(...kicks) : null,
      live: live.length, final: games.filter(g => g.state === 'post').length,
      me: {c, l, pending: pend, d: weekTiebreak(k) ? weekDiff(seen, id => mine(id)) : null, place: me ? me.place : null,
        tied: !!me && places.filter(r => r.place === me.place).length > 1, of: places.length},
      leaders: now.best ? {names: now.names, c: now.best, live: live.length > 0} : null};
    // your games: the ones being played first, then the ones still to come, then the finished ones
    const order = g => g.state === 'in' ? 0 : g.state === 'pre' ? 1 : 2;
    res.games = games.slice().sort((a, b) => order(a) - order(b) || byDate(a, b)).map(g => {
      let share = null;
      if (started(g, t) && mine(g.id)) {
        const who = names.filter(n => n !== name && pick(n, g.id));
        if (who.length) share = {same: who.filter(n => pick(n, g.id) === mine(g.id)).length, of: who.length};
      }
      return gameRow(g, mine(g.id), share);
    });
    // the week race, while games are being played (not while a hidden pick could still show through)
    if (extraOn(settings, 'race') && res.week.state === 'live' && names.length > 1 && (!hide || games.every(g => started(g, t)))) {
      const r = weekRace(k, games, names, pick);
      res.race = {alive: r.alive.includes(name), out: r.out.length, of: names.length, clinched: r.clinched, needs: r.needs[name] || [], left: r.left};
    }
  }

  // ---- last week's result
  if (last && last.games.length && weekIsFinal(last.games)) {
    const pick = (n, id) => pickOf(n, last.key, id), w = weekWinners(last.key, last.games, names, pick);
    const me = weekPlaces(last.key, last.games, names, pick).find(r => r.p === name);
    res.last = {key: last.key, label: last.label, winners: w.names, best: w.best, me: me ? {c: me.c, l: me.l, place: me.place} : null};
  }

  // ---- the season (preseason picks don't count; the preseason has its own rankings in the app)
  const keys = [...new Set(seasonKeys)].filter(k => !isPreKey(k)).sort((a, b) => weekOrder(a) - weekOrder(b));
  if (keys.length) {
    const rk = readRanking(settings), gOf = k => (gamesOf(k) || []).map(g => started(g, t) ? g : {...g, state: 'pre'});
    const table = ks => {
      const {st, winners} = computeStandings(names, ks, gOf, pickOf, rk);
      const rows = st.filter(s => s.ranked && s.c + s.l && !out.has(s.p));
      return {st, rows, rank: ranks(rows), winners};
    };
    const now = table(keys), at = now.rows.findIndex(r => r.p === name), row = now.st.find(r => r.p === name);
    // where you were before the latest finished week, for the arrow
    const finals = keys.filter(k => weekIsFinal(gamesOf(k) || []));
    let move = null;
    if (at >= 0 && finals.length >= 2) {
      const before = table(keys.filter(k => k !== finals.at(-1))), was = before.rows.findIndex(r => r.p === name);
      if (was >= 0) move = before.rank[was] - now.rank[at];
    }
    const streak = extraOn(settings, 'streaks') ? winStreaks(now.winners).now[name] || 0 : 0;
    const hc = extraOn(settings, 'hot') ? hotCold(names.filter(n => !out.has(n)), keys, gOf, pickOf)[name] : null;
    const lead = now.rows[0];
    res.season = {year: keys[0].split('-')[0], mode: rk.mode, by: rankBy(rk), players: now.rows.length,
      rank: at >= 0 ? now.rank[at] : null, tied: at >= 0 && now.rank.filter(r => r === now.rank[at]).length > 1, move,
      score: row ? fmtScore(row, rk.mode) : null, c: row ? row.c : 0, l: row ? row.l : 0, d: row ? row.d : 0,
      won: row ? row.won : 0, perfect: row ? row.perfect : 0, streak, hot: hc ? hc.t : null,
      behind: at > 0 && lead ? (rk.mode === 'pct' ? null : lead.score - now.rows[at].score) : null,
      top: now.rows.slice(0, 5).map((r, i) => ({p: r.p, rank: now.rank[i], score: fmtScore(r, rk.mode), c: r.c, l: r.l, me: r.p === name}))};
  }
  return res;
}
