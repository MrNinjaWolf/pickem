// The logic shared by the app and the server: phone-app/pickem-core.js
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {periodsFrom, periodOrder, weekOrder, weekLabel, parseGame, winner, computeStandings, ranks, fmtPct, fmtDiff, revealPicks} from '../phone-app/pickem-core.js';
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
  assert.equal(g.away.color, '#112233');
  assert.equal(g.home.rec, '5-5');
});

/** Standings over one finished week: KC beat BUF 24-20, DAL beat NYG 30-10, SF and SEA tied, NYJ beat MIA 13-3. */
const week = [nflEvent('1', 'KC', 24, 'BUF', 20), nflEvent('2', 'NYG', 10, 'DAL', 30), nflEvent('3', 'SF', 17, 'SEA', 17),
  nflEvent('4', 'MIA', 3, 'NYJ', 13)].map(parseGame);
const standingsFor = picks => computeStandings(Object.keys(picks), ['2026-2-1'], () => week, (p, k, id) => picks[p][id]);

test('standings rank by correct picks first, so skipping games does not help', () => {
  // Sam picks only the easiest game (1-0); Jo picks every decided game and goes 2-1
  const {st} = standingsFor({Sam: {2: 'DAL'}, Jo: {1: 'KC', 2: 'DAL', 4: 'MIA'}, Al: {1: 'KC', 2: 'DAL', 4: 'NYJ'}});
  assert.deepEqual(st.map(s => s.p), ['Al', 'Jo', 'Sam']);
  assert.deepEqual(st.map(s => [s.c, s.l]), [[3, 0], [2, 1], [1, 0]]);
});

test('ties in correct picks go to +/-, then Pct; a tied game counts for nobody', () => {
  // both 1 correct: Jo's win was by 20 (DAL), Sam's by 4 (KC)
  const {st} = standingsFor({Sam: {1: 'KC', 3: 'SF'}, Jo: {2: 'DAL', 3: 'SEA'}});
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
