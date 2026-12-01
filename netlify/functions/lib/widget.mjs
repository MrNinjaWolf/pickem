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
  const res = {v: 1, t, league, name, leagues, week: null, games: [], last: null, season: null, race: null, chase: null};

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
    // everyone's week: correct picks, +/-, and what they'd have if the games being played ended now. Only games that
    // have kicked off count, and picked is a count (the Scorecard shows who has picked even with pick privacy on).
    const ifNow = seen.map(g => g.state === 'in' ? {...g, state: 'post'} : g), tb = weekTiebreak(k);
    const placeOf = new Map(places.map(r => [r.p, r.place]));
    res.week.table = names.filter(n => !out.has(n) || games.some(g => pick(n, g.id))).map(n => {
      let wc = 0, wl = 0, np = 0, pn = 0;
      for (const g of seen) {
        const p = pick(n, g.id), w = winner(g);
        if (!p) continue;
        if (g.state === 'in') { pn++; const x = ifNow.find(y => y.id === g.id); if (winner(x) === p) np++; }
        else if (w && w !== 'TIE') { if (p === w) wc++; else wl++; }
      }
      return {p: n, c: wc, l: wl, d: tb ? weekDiff(seen, id => pick(n, id)) : null, now: wc + np, pending: pn,
        picked: games.filter(g => pick(n, g.id)).length, place: placeOf.get(n) || null, me: n === name};
    }).sort((x, y) => (x.place || 999) - (y.place || 999) || y.now - x.now || y.picked - x.picked || x.p.localeCompare(y.p));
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
    const before = finals.length >= 2 ? table(keys.filter(k => k !== finals.at(-1))) : null;
    const moveOf = p => { if (!before) return null; const i = now.rows.findIndex(r => r.p === p), j = before.rows.findIndex(r => r.p === p);
      return i >= 0 && j >= 0 ? before.rank[j] - now.rank[i] : null; };
    const streaks = extraOn(settings, 'streaks') ? winStreaks(now.winners).now : {};
    const hcAll = extraOn(settings, 'hot') ? hotCold(names.filter(n => !out.has(n)), keys, gOf, pickOf) : {};
    const streak = streaks[name] || 0, hc = hcAll[name];
    const lead = now.rows[0];
    res.season = {year: keys[0].split('-')[0], mode: rk.mode, by: rankBy(rk), players: now.rows.length,
      rank: at >= 0 ? now.rank[at] : null, tied: at >= 0 && now.rank.filter(r => r === now.rank[at]).length > 1, move: at >= 0 ? moveOf(name) : null,
      score: row ? fmtScore(row, rk.mode) : null, c: row ? row.c : 0, l: row ? row.l : 0, d: row ? row.d : 0,
      won: row ? row.won : 0, perfect: row ? row.perfect : 0, streak, hot: hc ? hc.t : null,
      behind: at > 0 && lead ? (rk.mode === 'pct' ? null : lead.score - now.rows[at].score) : null,
      top: now.rows.slice(0, 5).map((r, i) => ({p: r.p, rank: now.rank[i], score: fmtScore(r, rk.mode), c: r.c, l: r.l, me: r.p === name})),
      // the whole table, for the Standings page (val: the number the ranking uses, so gaps can be worked out)
      table: now.rows.map((r, i) => ({p: r.p, rank: now.rank[i], score: fmtScore(r, rk.mode), val: r.score, c: r.c, l: r.l, d: r.d, won: r.won,
        move: moveOf(r.p), streak: streaks[r.p] || 0, hot: (hcAll[r.p] || {}).t || null, me: r.p === name}))};

    // the chase: the players just above and below you, and this week's games where your picks differ, so you know
    // who to root for. Their picks only count once a game has kicked off (any time, with pick privacy off).
    if (at >= 0 && week) {
      const k = week.key, rival = r => r && {p: r.p, rank: now.rank[now.rows.indexOf(r)], score: fmtScore(r, rk.mode), gap: +(r.score - now.rows[at].score).toFixed(4)};
      const above = at > 0 ? now.rows[at - 1] : null, below = now.rows[at + 1] || null, mineK = id => pickOf(name, k, id);
      const splits = [...week.games].sort(byDate).filter(g => g.state !== 'post' && (started(g, t) || !hide) && mineK(g.id)).map(g => {
        const diff = [above, below].filter(Boolean).filter(r => pickOf(r.p, k, g.id) && pickOf(r.p, k, g.id) !== mineK(g.id)).map(r => r.p);
        return diff.length ? {id: g.id, state: g.state, detail: g.detail, date: g.date, away: g.away.abbr, home: g.home.abbr,
          as: g.away.score, hs: g.home.score, pick: mineK(g.id), vs: diff} : null;
      }).filter(Boolean);
      res.chase = {mode: rk.mode, me: {rank: now.rank[at], score: fmtScore(now.rows[at], rk.mode)}, above: rival(above), below: rival(below), splits};
    }
  }
  return res;
}
