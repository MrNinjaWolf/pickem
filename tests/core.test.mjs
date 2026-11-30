// The logic shared by the app and the server: phone-app/pickem-core.js
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {periodsFrom, periodOrder, weekOrder, weekLabel, parseGame, winner, computeStandings, ranks, fmtPct, fmtDiff, fmtScore, rankBy, readRanking,
  revealPicks, teamLogo, teamColor, weekWinners, weekDiff, weekTiebreak, namesProfile, NFL_DIVISIONS, weekPlaces, weekAwards, lonePicks, weekRace, hotCold,
  winStreaks, champions, extraOn, inactiveIn, EXTRAS} from '../phone-app/pickem-core.js';
import {nflEvent} from './helpers.mjs';

test('the weeks come from ESPN\'s calendar, without the Pro Bowl', () => {
  const cal = [
    {value: '1', entries: [{label: 'Hall of Fame Weekend', value: '1'}, {label: 'Preseason Week 1', value: '2'}]},
    {value: '2', entries: [{label: 'Week 1', value: '1', endDate: '2026-09-15T07:59Z'}, {label: 'Week 2', value: '2'}]},
    {value: '3', entries: [{label: 'Wild Card', value: '1'}, {label: 'Divisional Round', value: '2'}, {label: 'Conference Championships', value: '3'},
      {label: 'Pro Bowl', value: '4'}, {label: 'Super Bowl', value: '5'}]},
    {value: '4', entries: [{label: 'Off Season', value: '1'}]}];
  const ps = periodsFrom(cal, 2025);
  assert.deepEqual(ps.map(p => p.label), ['Hall of Fame Weekend', 'Preseason Week 1', 'Week 1', 'Week 2', 'Wild Card', 'Divisional', 'Conference Championship', 'Super Bowl']);
  assert.equal(ps.find(p => p.label === 'Super Bowl').week, 5);
  assert.ok(ps[0].pre && !ps[2].pre);
  assert.equal(ps[2].end, Date.parse('2026-09-15T07:59Z'));
});

test('without a calendar there is a standard season, with the Super Bowl in playoff week 4 from 2026', () => {
  const ps = periodsFrom(null, 2026);
  assert.equal(ps.filter(p => p.type === 2).length, 18);
  assert.equal(ps.at(-1).label, 'Super Bowl');
  assert.equal(ps.at(-1).week, 4);
  assert.equal(periodsFrom(null, 2025).at(-1).week, 5);
  const sorted = [...ps].sort((a, b) => periodOrder(a) - periodOrder(b));
  assert.deepEqual(sorted, ps);
});

test('week keys sort and get short names', () => {
  assert.deepEqual(['2026-3-1', '2026-2-10', '2026-2-2', '2026-1-1'].sort((a, b) => weekOrder(a) - weekOrder(b)), ['2026-1-1', '2026-2-2', '2026-2-10', '2026-3-1']);
  assert.deepEqual(['2026-2-12', '2026-3-1', '2026-3-4', '2026-1-1', '2026-1-3'].map(weekLabel), ['W12', 'WC', 'SB', 'HOF', 'P2']);
});

test('reading ESPN games: winners, ties, and postponed games', () => {
  assert.equal(winner(parseGame(nflEvent('1', 'KC', 24, 'BUF', 20))), 'KC');
  assert.equal(winner(parseGame(nflEvent('2', 'KC', 20, 'BUF', 20))), 'TIE');
  assert.equal(winner(parseGame(nflEvent('3', 'KC', 7, 'BUF', 3, 'in'))), null);
  const postponed = parseGame(nflEvent('4', 'KC', 0, 'BUF', 0, 'post', undefined, false));
  assert.equal(postponed.state, 'pre');
  const g = parseGame(nflEvent('5', 'KC', 1, 'BUF', 2));
  assert.equal(g.away.color, teamColor('112233'), 'a dark team color is made readable');
  assert.equal(g.home.rec, '5-5');
});

test('team logos come in their dark-background versions, resized by ESPN', () => {
  assert.equal(teamLogo('https://a.espncdn.com/i/teamlogos/nfl/500/scoreboard/cin.png'),
    'https://a.espncdn.com/combiner/i?img=/i/teamlogos/nfl/500-dark/scoreboard/cin.png&w=160&h=160');
  assert.equal(teamLogo('https://a.espncdn.com/i/teamlogos/ncaa/500/154.png', 64),
    'https://a.espncdn.com/combiner/i?img=/i/teamlogos/ncaa/500-dark/154.png&w=64&h=64');
  assert.equal(teamLogo('https://example.com/x.png'), 'https://example.com/x.png');
  assert.equal(teamLogo(''), '');
});

test('team colors that show up on dark screens', () => {
  assert.equal(teamColor('fb4f14', '000000'), '#fb4f14', 'a bright color is kept');
  assert.equal(teamColor('000000', 'ffb612'), '#ffb612', 'near-black gives way to the other color');
  assert.equal(teamColor('03202f', 'c41230'), '#c41230');
  assert.equal(teamColor('002a5c', 'b0b7bc'), '#4d6a8d', 'a dark navy is lightened, keeping its hue');
  assert.equal(teamColor('000000', 'ffffff'), '#4d4d4d', 'white is no good as a color either: black is lightened');
  assert.equal(teamColor(undefined, undefined), '#555555');
});

/** Standings over one finished week: KC beat BUF 24-20, DAL beat NYG 30-10, SF and SEA tied, NYJ beat MIA 13-3. */
const week = [nflEvent('1', 'KC', 24, 'BUF', 20), nflEvent('2', 'NYG', 10, 'DAL', 30), nflEvent('3', 'SF', 17, 'SEA', 17),
  nflEvent('4', 'MIA', 3, 'NYJ', 13)].map(parseGame);
const standingsFor = (picks, ranking) => computeStandings(Object.keys(picks), ['2026-2-1'], () => week, (p, k, id) => picks[p][id], ranking);

test('skipping games does not help, ranked by correct picks or by Pct', () => {
  // Sam picks only the easiest game (1-0); Jo picks every decided game and goes 2-1
  const picks = {Sam: {2: 'DAL'}, Jo: {1: 'KC', 2: 'DAL', 4: 'MIA'}, Al: {1: 'KC', 2: 'DAL', 4: 'NYJ'}};
  for (const mode of ['total', 'pct']) {
    const {st} = standingsFor(picks, {mode});
    assert.deepEqual(st.map(s => s.p), ['Al', 'Jo', 'Sam'], mode);
    assert.deepEqual(st.map(s => [s.c, s.l]), [[3, 0], [2, 1], [1, 0]]);
  }
  const {st} = standingsFor(picks);                                 // Pct since joining is the default
  assert.deepEqual(st.map(s => fmtScore(s, 'pct')), ['1.000', '.667', '.333'], 'a skipped game counts as a miss');
});

test('ties in correct picks go to +/-, then Pct; a tied game counts for nobody', () => {
  // both 1 correct: Jo's win was by 20 (DAL), Sam's by 4 (KC)
  const {st} = standingsFor({Sam: {1: 'KC', 3: 'SF'}, Jo: {2: 'DAL', 3: 'SEA'}}, {mode: 'total'});
  assert.deepEqual(st.map(s => s.p), ['Jo', 'Sam']);
  assert.deepEqual(st.map(s => s.d), [20, 4]);
  assert.equal(st[0].l, 0, 'the tie is neither right nor wrong');
});

test('weeks won, perfect weeks and shared ranks', () => {
  const {st, winners, finals} = standingsFor({A: {1: 'KC', 2: 'DAL', 4: 'NYJ'}, B: {1: 'KC', 2: 'DAL', 4: 'NYJ'}, C: {1: 'BUF'}});
  assert.equal(finals, 1);
  assert.deepEqual(winners, [{key: '2026-2-1', names: ['A', 'B'], best: 3}]);
  assert.deepEqual(st.map(s => [s.p, s.won, s.perfect]), [['A', 1, 1], ['B', 1, 1], ['C', 0, 0]]);
  assert.deepEqual(ranks(st), [1, 1, 3]);
  assert.equal(fmtPct(st[0]), '1.000');
  assert.equal(fmtPct({c: 0, l: 0}), '—');
  assert.equal(fmtDiff({d: 24}), '+24');
  assert.equal(fmtDiff({d: -3}), '-3');
});

test('a week still being played counts its finished games but no week winner', () => {
  const live = [week[0], {...week[1], state: 'in'}];
  const {st, winners, finals} = computeStandings(['A'], ['2026-2-1'], () => live, (p, k, id) => ({1: 'KC', 2: 'DAL'})[id]);
  assert.equal(st[0].c, 1);
  assert.equal(finals, 0);
  assert.deepEqual(winners, []);
});

// ---- a late joiner: four finished weeks, each with KC beating BUF 24-20 and DAL beating NYG 30-10.
// Alex, Sam and Kim play from Week 1 (Kim skips a game in Week 1 and forgets Week 3); Jordan joins in Week 3.
const W4 = ['2026-2-1', '2026-2-2', '2026-2-3', '2026-2-4'];
const late = {
  Alex: [['KC', 'DAL'], ['KC', 'NYG'], ['BUF', 'NYG'], ['KC', 'DAL']],      // 2, 1, 0, 2 right
  Sam: [['KC', 'DAL'], ['KC', 'DAL'], ['KC', 'NYG'], ['BUF', 'DAL']],       // 2, 2, 1, 1
  Kim: [['KC', null], ['KC', 'DAL'], [null, null], ['KC', 'DAL']],          // 1, 2, -, 2
  Jordan: [[null, null], [null, null], ['KC', 'DAL'], ['KC', 'DAL']]};      // -, -, 2, 2
const lateGames = key => { const w = +key.split('-')[2]; return [nflEvent(w + '1', 'KC', 24, 'BUF', 20), nflEvent(w + '2', 'NYG', 10, 'DAL', 30)].map(parseGame); };
const latePick = (p, key, id) => (late[p][+key.split('-')[2] - 1] || [])[+id.slice(-1) - 1] || undefined;
const lateFor = (ranking, weeks = W4) => computeStandings(Object.keys(late), weeks, lateGames, latePick, ranking);

test('Pct since joining: weeks before a player joined don\'t count, skipped games and forgotten weeks do', () => {
  const {st, need} = lateFor({mode: 'pct', min: 2});
  assert.equal(need, 2);
  assert.deepEqual(st.map(s => [s.p, s.cnt, s.of, fmtScore(s, 'pct')]),
    [['Jordan', 4, 4, '1.000'], ['Sam', 6, 8, '.750'], ['Kim', 5, 8, '.625'], ['Alex', 5, 8, '.625']]);
  assert.ok(st[2].tb > st[3].tb, 'Kim and Alex tie on Pct; Kim\'s picks won by more');
  const jordan = st[0];
  assert.equal(jordan.join, '2026-2-3');
  assert.deepEqual(jordan.tag.slice(0, 2), ['out', 'out']);
  assert.deepEqual(jordan.wk, [null, null, 2, 2]);
  assert.deepEqual(st.find(s => s.p === 'Kim').wk, [1, 2, 0, 2], 'the forgotten week counts as 0 of 2');
  assert.deepEqual(ranks(st), [1, 2, 3, 4]);
});

test('Pct since joining: a player needs enough weeks to be ranked, and the administrator can set the week they joined', () => {
  let {st, need} = lateFor({mode: 'pct', min: 3});
  assert.equal(need, 3);
  assert.equal(st.at(-1).p, 'Jordan');
  assert.equal(st.at(-1).ranked, false);
  assert.deepEqual(ranks(st), [1, 2, 3, null]);
  ({st} = lateFor({mode: 'pct', min: 3, start: {Jordan: '2026-2-2'}}));          // Jordan was in the league from Week 2
  const j = st.find(s => s.p === 'Jordan');
  assert.deepEqual([j.join, j.cnt, j.of, j.weeks, j.ranked], ['2026-2-2', 4, 6, 3, true]);
  ({st} = lateFor({mode: 'pct', start: {Jordan: '2025-2-2'}}));                  // another season's choice doesn't apply
  assert.equal(st.find(s => s.p === 'Jordan').join, '2026-2-3');
  ({need} = lateFor({mode: 'pct', min: 3}, W4.slice(0, 1)));                     // early in the season: as many weeks as anyone has
  assert.equal(need, 1);
});

test('Fill in the weeks before joining, with the league\'s average or lowest score', () => {
  let {st} = lateFor({mode: 'fill', fill: 'avg'});
  let j = st.find(s => s.p === 'Jordan');
  assert.deepEqual([j.wk, j.tag.slice(0, 2), j.score, j.c], [[2, 2, 2, 2], ['fill', 'fill'], 8, 4]);   // averages 1.7 and 1.7, rounded
  assert.deepEqual(st.map(s => [s.p, s.score]), [['Jordan', 8], ['Sam', 6], ['Kim', 5], ['Alex', 5]]);
  assert.equal(st.find(s => s.p === 'Kim').tag[2], undefined, 'a week forgotten after joining is not filled in');
  ({st} = lateFor({mode: 'fill', fill: 'low'}));
  j = st.find(s => s.p === 'Jordan');
  assert.deepEqual([j.wk, j.score], [[1, 1, 2, 2], 6]);
});

test('Drop worst weeks: each player\'s worst finished weeks are left out, missed weeks first', () => {
  let {st} = lateFor({mode: 'drop', drop: 1});
  assert.deepEqual(st.map(s => [s.p, s.score]), [['Kim', 5], ['Sam', 5], ['Alex', 5], ['Jordan', 4]]);
  assert.deepEqual(st.find(s => s.p === 'Jordan').tag, ['drop']);
  ({st} = lateFor({mode: 'drop', drop: 2}));
  assert.deepEqual(st.map(s => [s.p, s.score]), [['Kim', 4], ['Jordan', 4], ['Sam', 4], ['Alex', 4]]);
  ({st} = lateFor({mode: 'drop', drop: 3}, W4.slice(0, 2)));                     // never every week: at most all but one
  assert.ok(st.every(s => s.tag.filter(Boolean).length === 1));
});

test('Total correct picks: missed weeks are 0', () => {
  const {st} = lateFor({mode: 'total'});
  assert.deepEqual(st.map(s => [s.p, s.score]), [['Sam', 6], ['Kim', 5], ['Alex', 5], ['Jordan', 4]]);
  assert.ok(st.every(s => s.ranked && !s.tag.some(Boolean)));
});

test('reading the league\'s ranking setting', () => {
  assert.deepEqual(readRanking(undefined), {mode: 'pct', min: 3, fill: 'avg', drop: 2, start: {}});
  assert.deepEqual(readRanking({hidePicks: true, rank: {mode: 'drop', drop: 4, min: 0, fill: 'x'}, start: {Jordan: '2026-2-5', Bad: 'week 5', Pre: '2026-1-2'}}),
    {mode: 'drop', min: 3, fill: 'avg', drop: 4, start: {Jordan: '2026-2-5'}});
  assert.equal(readRanking({rank: {mode: 'nope'}}).mode, 'pct');
  assert.equal(rankBy({mode: 'drop', drop: 1}), "correct picks, leaving out each player's 1 worst week");
  assert.equal(rankBy(readRanking()), 'Pct since joining');
});

// ---- the week's winner: most correct picks, then (from Week 12 of 2026) +/- for the week
test('a tie on correct picks goes to +/- for the week, from Week 12 of 2026', () => {
  // the week: KC beat BUF by 4, DAL beat NYG by 20, SF and SEA tied, NYJ beat MIA by 10
  const p = {A: {1: 'KC', 2: 'DAL', 4: 'MIA'},          // 2 right: +4 +20 -10 = +14
    B: {1: 'KC', 2: 'NYG', 4: 'NYJ'},                     // 2 right: +4 -20 +10 = -6
    C: {2: 'DAL', 4: 'NYJ'}};                             // 2 right, skipped KC-BUF (a loss by its 4): +20 +10 -4 = +26
  const pick = (n, id) => p[n][id];
  const w = weekWinners('2026-2-12', week, Object.keys(p), pick);
  assert.deepEqual([w.best, w.names, w.tied, w.diff], [2, ['C'], ['A', 'B', 'C'], {A: 14, B: -6, C: 26}]);
  const before = weekWinners('2026-2-11', week, Object.keys(p), pick);     // earlier weeks keep their shared wins
  assert.deepEqual([before.names, before.diff], [['A', 'B', 'C'], {}]);
  assert.ok(weekTiebreak('2026-3-1') && weekTiebreak('2027-1-1') && !weekTiebreak('2026-2-11') && !weekTiebreak('2025-3-4'));
});

test('skipping a game never helps the tiebreaker, and a tie on +/- too is shared', () => {
  const p = {X: {1: 'KC', 2: 'DAL'},                      // skipped MIA-NYJ: +4 +20, minus its 10 = +14
    Y: {1: 'KC', 2: 'DAL', 4: 'MIA'}};                    // picked MIA, who lost by 10: +14 as well
  const pick = (n, id) => p[n][id];
  assert.equal(weekDiff(week, id => p.X[id]), 14);
  assert.equal(weekDiff(week, id => p.Y[id]), 14);
  assert.deepEqual(weekWinners('2026-2-12', week, ['X', 'Y'], pick).names, ['X', 'Y']);
  assert.deepEqual(weekWinners('2026-2-12', week, ['X'], () => undefined), {best: 0, names: [], tied: [], diff: {}}, 'no correct picks: no winner');
});

test('weeks won and the trophy case use the tiebreaker', () => {
  const p = {A: {1: 'KC', 2: 'DAL', 4: 'MIA'}, B: {1: 'KC', 2: 'NYG', 4: 'NYJ'}, C: {2: 'DAL', 4: 'NYJ'}};
  const {st, winners} = computeStandings(Object.keys(p), ['2026-2-12'], () => week, (n, k, id) => p[n][id], {mode: 'total'});
  assert.deepEqual(winners, [{key: '2026-2-12', names: ['C'], best: 2, diff: 26}]);
  assert.deepEqual(st.map(s => [s.p, s.won]).sort(), [['A', 0], ['B', 0], ['C', 1]]);
  const old = computeStandings(Object.keys(p), ['2026-2-11'], () => week, (n, k, id) => p[n][id], {mode: 'total'});
  assert.deepEqual(old.winners, [{key: '2026-2-11', names: ['A', 'B', 'C'], best: 2}]);
});

test('which naming profile a player sees', () => {
  const P = {fun: {name: 'Funny'}, old: {name: 'Old school'}};
  assert.equal(namesProfile({on: false, def: 'fun'}, P, 'old'), '', 'off: the real names');
  assert.equal(namesProfile({on: true, def: 'fun'}, P, null), 'fun', 'nothing chosen: the league default');
  assert.equal(namesProfile({on: true, def: 'fun'}, P, 'old'), 'old', 'your own choice');
  assert.equal(namesProfile({on: true, def: 'fun'}, P, 'regular'), '', 'you chose the real names');
  assert.equal(namesProfile({on: true, def: 'fun', force: 'old'}, P, 'regular'), 'old', 'forced on everyone');
  assert.equal(namesProfile({on: true, def: 'fun', force: 'gone'}, P, 'regular'), '', 'a deleted forced profile is passed over');
  assert.equal(namesProfile({on: true, def: 'fun'}, P, 'gone'), 'fun', 'a deleted choice goes back to the default');
  assert.equal(namesProfile({on: true, def: 'gone'}, P, null), '', 'a deleted default: the real names');
  assert.equal(NFL_DIVISIONS.flatMap(d => d[1]).length, 32);
  assert.equal(new Set(NFL_DIVISIONS.flatMap(d => d[1])).size, 32);
});

test('hidden picks: your own always show, others only after kickoff', () => {
  const t = Date.parse('2026-11-29T19:00Z');
  const picks = {'2026-2-12': {Alex: {1: 'KC', 2: 'DAL'}, Sam: {1: 'BUF', 2: 'NYG'}}};
  const kick = {'2026-2-12': {1: Date.parse('2026-11-29T18:00Z'), 2: Date.parse('2026-11-29T21:25Z')}};
  const r = revealPicks(picks, kick, 'alex', t);
  assert.deepEqual(r.picks, {'2026-2-12': {Alex: {1: 'KC', 2: 'DAL'}, Sam: {1: 'BUF'}}});
  assert.deepEqual(r.hidden, {'2026-2-12': {Sam: ['2']}});
  // a game with no saved kickoff time stays hidden
  assert.deepEqual(revealPicks({'2026-2-13': {Sam: {9: 'KC'}}}, {}, 'alex', t), {picks: {}, hidden: {'2026-2-13': {Sam: ['9']}}});
});

// ---- competition extras
test('each player\'s place for the week matches the week winner, with the tiebreaker', () => {
  const p = {A: {1: 'KC', 2: 'DAL', 4: 'MIA'}, B: {1: 'KC', 2: 'NYG', 4: 'NYJ'}, C: {2: 'DAL', 4: 'NYJ'}, D: {1: 'BUF'}, E: {}};
  const pick = (n, id) => p[n][id];
  const rows = weekPlaces('2026-2-12', week, Object.keys(p), pick);
  assert.deepEqual(rows.map(r => [r.p, r.c, r.l, r.place]), [['C', 2, 0, 1], ['A', 2, 1, 2], ['B', 2, 1, 3], ['D', 0, 1, 4]]);
  assert.deepEqual(rows.filter(r => r.place === 1).map(r => r.p), weekWinners('2026-2-12', week, Object.keys(p), pick).names);
  const old = weekPlaces('2026-2-11', week, Object.keys(p), pick);           // before the tiebreaker: a shared 1st
  assert.deepEqual(old.map(r => r.place), [1, 1, 1, 4]);
});

test('weekly awards: the upset few got right, and another game most got wrong', () => {
  // NYG-DAL: only Lee picked DAL (won); MIA-NYJ: three of four picked MIA, who lost; KC-BUF: everyone picked KC
  const p = {Lee: {1: 'KC', 2: 'DAL', 4: 'NYJ'}, Max: {1: 'KC', 2: 'NYG', 4: 'MIA'}, Ola: {1: 'KC', 2: 'NYG', 4: 'MIA'}, Pat: {1: 'KC', 2: 'NYG', 4: 'MIA'}};
  const a = weekAwards(week, Object.keys(p), (n, id) => p[n][id]);
  assert.deepEqual(a.upset, {id: '2', team: 'DAL', names: ['Lee'], of: 4});
  assert.deepEqual(a.ouch, {id: '4', team: 'MIA', winner: 'NYJ', wrong: 3, of: 4});
  // a game everyone got wrong is the Ouch; with fewer than three picking a game, no awards
  const q = {A: {1: 'BUF'}, B: {1: 'BUF'}, C: {1: 'BUF'}};
  assert.deepEqual(weekAwards(week, Object.keys(q), (n, id) => q[n][id]), {upset: null, ouch: {id: '1', team: 'BUF', winner: 'KC', wrong: 3, of: 3}});
  assert.deepEqual(weekAwards(week, ['A', 'B'], (n, id) => q[n][id]), {upset: null, ouch: null});
});

test('lone-wolf picks: the only player on a team, when three or more picked the game', () => {
  const p = {A: {1: 'KC', 2: 'DAL'}, B: {1: 'KC', 2: 'NYG'}, C: {1: 'BUF', 2: 'NYG'}, D: {2: 'NYG'}};
  assert.deepEqual(lonePicks(week, Object.keys(p), (n, id) => p[n][id]), {1: 'C', 2: 'A'});
  assert.deepEqual(lonePicks(week, ['A', 'B'], (n, id) => p[n][id]), {});
});

test('the week race: if games end now, who can still win, who is out, and what they need', () => {
  const live = [nflEvent('1', 'KC', 24, 'BUF', 20), nflEvent('2', 'NYG', 10, 'DAL', 3, 'in'), nflEvent('5', 'GB', 0, 'CHI', 0, 'pre'), nflEvent('6', 'LV', 0, 'DEN', 0, 'pre')].map(parseGame);
  // A has 1 (KC); B and C have 0. Left: NYG-DAL (NYG leading), GB-CHI, LV-DEN
  const p = {A: {1: 'KC', 2: 'DAL', 5: 'GB', 6: 'LV'}, B: {1: 'BUF', 2: 'NYG', 5: 'CHI', 6: 'DEN'}, C: {1: 'BUF', 2: 'DAL', 5: 'GB', 6: 'LV'}};
  const r = weekRace('2026-2-13', live, Object.keys(p), (n, id) => p[n][id]);
  assert.deepEqual([r.now.tied, r.now.names], [['A', 'B'], ['B']], 'if NYG holds on: A and B have 1 each, and B wins on +/- (+3 to -3)');
  assert.deepEqual([r.alive, r.out, r.clinched, r.left], [['A', 'B'], ['C'], null, 3]);
  assert.deepEqual(r.needs, {}, 'B needs two of the three, so no single game is a must-win');
  // one game left with A and B level: each needs their team, and C is out
  const one = [nflEvent('1', 'KC', 24, 'BUF', 20), nflEvent('2', 'NYG', 10, 'DAL', 3), nflEvent('5', 'GB', 0, 'CHI', 0, 'pre')].map(parseGame);
  const r1 = weekRace('2026-2-13', one, Object.keys(p), (n, id) => p[n][id]);
  assert.deepEqual([r1.alive, r1.out, r1.needs], [['A', 'B'], ['C'], {A: ['GB'], B: ['CHI']}]);
  // one game left: A clinches when B can't catch up
  const late = [nflEvent('1', 'KC', 24, 'BUF', 20), nflEvent('2', 'NYG', 3, 'DAL', 10), nflEvent('5', 'GB', 0, 'CHI', 0, 'pre')].map(parseGame);
  const r2 = weekRace('2026-2-13', late, Object.keys(p), (n, id) => p[n][id]);
  assert.deepEqual([r2.now, r2.alive, r2.clinched], [null, ['A'], 'A']);
});

test('the week race counts the +/- tiebreaker: a tie already lost is out', () => {
  // the finished games: KC beat BUF by 4, DAL beat NYG by 20, SF and SEA tied, NYJ beat MIA by 10; two games left
  const games = [...week, ...[nflEvent('5', 'GB', 0, 'CHI', 0, 'pre'), nflEvent('6', 'LV', 0, 'DEN', 0, 'pre')].map(parseGame)];
  const race = (p, key = '2026-2-13') => weekRace(key, games, Object.keys(p), (n, id) => p[n][id]);
  // level on 2 correct, the same picks in both games left: Alex's +14 beats Sam's -6 whatever happens
  const same = {Alex: {1: 'KC', 2: 'DAL', 4: 'MIA', 5: 'GB', 6: 'LV'}, Sam: {1: 'KC', 2: 'NYG', 4: 'NYJ', 5: 'GB', 6: 'LV'}};
  const r = race(same);
  assert.deepEqual([r.alive, r.out, r.clinched], [['Alex'], ['Sam'], 'Alex']);
  const old = race(same, '2026-2-11');                     // before the tiebreaker, a tie was shared
  assert.deepEqual([old.alive, old.out, old.clinched], [['Alex', 'Sam'], [], null]);
  // Sam is a game behind but picked CHI: a CHI win levels them, and a big enough CHI margin wins Sam the tiebreaker;
  // Alex (+8 ahead from the finished games) can still win that tie if CHI only wins by a little
  const behind = {Alex: {1: 'KC', 2: 'DAL', 4: 'MIA', 5: 'GB', 6: 'LV'}, Sam: {1: 'BUF', 2: 'DAL', 4: 'MIA', 5: 'CHI', 6: 'LV'}};
  const r2 = race(behind);
  assert.deepEqual([r2.alive, r2.clinched, r2.needs], [['Alex', 'Sam'], null, {Sam: ['CHI']}]);
  // the same, but Alex is 12 behind on +/-: a CHI win means Sam wins the tie, so Alex needs GB too
  const close = {Alex: {1: 'KC', 2: 'NYG', 4: 'NYJ', 5: 'GB', 6: 'LV'}, Sam: {1: 'BUF', 2: 'DAL', 4: 'MIA', 5: 'CHI', 6: 'LV'}};
  assert.deepEqual(race(close).needs, {Alex: ['GB'], Sam: ['CHI']});
});

test('hot and cold over the last three finished weeks', () => {
  const wk = k => week;                                   // three decided games a week: KC, DAL, NYJ
  const p = {Hot: {1: 'KC', 2: 'DAL', 4: 'NYJ'}, Mid1: {1: 'KC', 2: 'NYG', 4: 'NYJ'}, Mid2: {1: 'KC', 2: 'DAL', 4: 'MIA'}, Cold: {1: 'BUF', 2: 'NYG', 4: 'NYJ'}};
  const pick = (n, k, id) => p[n][id], weeks = ['2026-2-1', '2026-2-2', '2026-2-3'];
  const h = hotCold(Object.keys(p), weeks, wk, pick);
  assert.deepEqual(Object.fromEntries(Object.entries(h).map(([n, v]) => [n, v.t])), {Hot: 'hot', Cold: 'cold'});
  assert.deepEqual(hotCold(Object.keys(p), weeks.slice(0, 2), wk, pick), {}, 'not before three finished weeks');
});

test('weeks won in a row', () => {
  const w = [{names: ['A']}, {names: ['A', 'B']}, {names: ['A']}, {names: ['B']}, {names: ['B']}];
  assert.deepEqual(winStreaks(w), {best: {A: 3, B: 2}, now: {B: 2}});
  assert.deepEqual(winStreaks([]), {best: {}, now: {}});
});

test('the season champion, the extras switches and inactive players', () => {
  const {st} = computeStandings(['A', 'B', 'C'], ['2026-2-1'], () => week, (n, k, id) => ({A: {1: 'KC', 2: 'DAL'}, B: {1: 'KC'}, C: {}})[n][id], {mode: 'total'});
  assert.deepEqual(champions(st), ['A']);
  assert.ok(extraOn({}, 'crown') && extraOn({extras: {crown: true}}, 'crown') && !extraOn({extras: {crown: false}}, 'crown'));
  assert.ok(EXTRAS.includes('autosave'));
  assert.deepEqual([...inactiveIn({inactive: {Bo: true, Cy: false}})], ['Bo']);
  assert.deepEqual([...inactiveIn(null)], []);
});
