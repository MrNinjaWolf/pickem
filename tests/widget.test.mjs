// The iPhone widget's summary (netlify/functions/lib/widget.mjs).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {widgetStats} from '../netlify/functions/lib/widget.mjs';
import {parseGame} from '../phone-app/pickem-core.js';
import {nflEvent} from './helpers.mjs';

const T = Date.parse('2026-11-30T20:00Z');                       // Sunday afternoon of Week 13
const g = (...a) => parseGame(nflEvent(...a));
// Weeks 11 and 12 are final; Week 13 has a final game, a live one and two still to come
const W11 = [g('a1', 'KC', 24, 'BUF', 20, 'post', '2026-11-15T18:00Z'), g('a2', 'DAL', 10, 'NYG', 13, 'post', '2026-11-15T18:00Z')];
const W12 = [g('b1', 'SF', 30, 'SEA', 10, 'post', '2026-11-22T18:00Z'), g('b2', 'GB', 17, 'CHI', 21, 'post', '2026-11-22T18:00Z')];
const W13 = [g('c1', 'DET', 27, 'MIN', 20, 'post', '2026-11-30T15:00Z'), g('c2', 'PHI', 14, 'WSH', 7, 'in', '2026-11-30T18:00Z'),
  g('c3', 'LAR', 0, 'ARI', 0, 'pre', '2026-11-30T21:00Z'), g('c4', 'BAL', 0, 'PIT', 0, 'pre', '2026-12-01T01:00Z')];
const games = {'2026-2-11': W11, '2026-2-12': W12, '2026-2-13': W13};
const picks = {
  '2026-2-11': {Alex: {a1: 'KC', a2: 'NYG'}, Blair: {a1: 'BUF', a2: 'NYG'}, Casey: {a1: 'KC', a2: 'DAL'}},
  '2026-2-12': {Alex: {b1: 'SF', b2: 'GB'}, Blair: {b1: 'SF', b2: 'CHI'}, Casey: {b1: 'SEA', b2: 'CHI'}},
  '2026-2-13': {Alex: {c1: 'DET', c2: 'PHI', c3: 'LAR'}, Blair: {c1: 'MIN', c2: 'PHI', c3: 'ARI', c4: 'PIT'}, Casey: {c1: 'DET', c2: 'WSH'}}};
const base = (over = {}) => widgetStats({league: 'family', name: 'Alex', leagues: ['family'],
  week: {key: '2026-2-13', label: 'Week 13', games: W13}, last: {key: '2026-2-12', label: 'Week 12', games: W12},
  seasonKeys: Object.keys(picks), gamesOf: k => games[k], picks, profiles: {Alex: true, Blair: true, Casey: true},
  settings: {rank: {mode: 'total'}}, t: T, ...over});

test('this week: picks left, next lock, your record and place, and the leaders', () => {
  const r = base();
  assert.equal(r.week.label, 'Week 13');
  assert.equal(r.week.state, 'live');
  assert.deepEqual([r.week.total, r.week.picked, r.week.open, r.week.left], [4, 3, 2, 1]);
  assert.equal(r.week.nextLock, Date.parse('2026-12-01T01:00Z'));   // BAL-PIT, the only game Alex hasn't picked
  assert.equal(r.week.nextKick, Date.parse('2026-11-30T21:00Z'));
  assert.deepEqual(r.week.me, {c: 1, l: 0, pending: 2, d: 7, place: 1, tied: true, of: 3});
  assert.deepEqual(r.week.leaders, {names: ['Alex'], c: 2, live: true});   // if it ended now: DET and PHI for Alex, one each for the others
});

test('your games come live first, then upcoming, then final, with how each pick is doing', () => {
  const r = base();
  assert.deepEqual(r.games.map(x => [x.id, x.status]), [['c2', 'winning'], ['c3', 'pending'], ['c4', 'none'], ['c1', 'win']]);
  assert.deepEqual(r.games[0].share, {same: 1, of: 2});              // Blair also has PHI, Casey has WSH
  assert.equal(r.games[1].share, undefined);                          // not kicked off: nobody else's pick is counted
});

test('last week and the season: rank, record, weeks won and the top of the table', () => {
  const r = base();
  assert.deepEqual(r.last, {key: '2026-2-12', label: 'Week 12', winners: ['Blair'], best: 2, me: {c: 1, l: 1, place: 2}});
  assert.equal(r.season.rank, 1);
  assert.equal(r.season.c, 4);                                        // 2 + 1 + DET (the live game doesn't count yet)
  assert.deepEqual(r.season.top.map(x => [x.p, x.rank]), [['Alex', 1], ['Blair', 2], ['Casey', 3]]);   // Blair and Casey have 3 each: +/- decides
  assert.equal(r.season.won, 1);                                      // Week 11
  assert.equal(r.season.behind, null);                                // nobody ahead of the leader
});

test('with pick privacy on, nothing reveals a pick for a game that has not kicked off', () => {
  const r = base({settings: {hidePicks: true, rank: {mode: 'total'}}});
  assert.equal(r.race, null);                                         // the race looks at picks for games still to come
  // Blair's ARI and PIT picks (not kicked off) must not show through anywhere: only the games' own teams appear
  const json = JSON.stringify(r), blair = JSON.stringify(r.season.top.find(x => x.p === 'Blair'));
  assert.ok(!/PIT|ARI/.test(blair));
  assert.equal(r.week.me.of, 3);
  assert.ok(!json.includes('"needs"'));
  assert.equal(r.games.find(x => x.id === 'c3').share, undefined);
  assert.equal(base().race.alive, true);                              // with privacy off, the race is there
});

test('players set aside are left out, and the offseason has no week', () => {
  const r = base({settings: {rank: {mode: 'total'}, inactive: {Casey: true}}, week: null, last: null});
  assert.equal(r.week, null);
  assert.deepEqual(r.season.top.map(x => x.p), ['Alex', 'Blair']);
});

test('the week table: everyone\'s record, +/-, and what they would have if the live games ended now', () => {
  const r = base();
  assert.deepEqual(r.week.table.map(x => [x.p, x.c, x.l, x.now, x.place]), [['Alex', 1, 0, 2, 1], ['Casey', 1, 0, 1, 1], ['Blair', 0, 1, 1, 3]]);
  assert.equal(r.week.table[0].me, true);
});

test('the season table has everyone, with movement since the latest finished week', () => {
  const r = base({name: 'Blair'});
  assert.deepEqual(r.season.table.map(x => [x.p, x.rank, x.val, x.move]), [['Alex', 1, 4, 0], ['Blair', 2, 3, 1], ['Casey', 3, 3, -1]]);
});

test('the chase: who is just above and below you, and the games where your picks differ', () => {
  const open = base({name: 'Blair'}).chase;
  assert.deepEqual([open.above.p, open.above.gap, open.below.p, open.below.gap], ['Alex', 1, 'Casey', 0]);
  assert.deepEqual(open.splits.map(x => [x.id, x.vs]), [['c2', ['Casey']], ['c3', ['Alex']]]);
  // with pick privacy on, Alex's pick for LAR-ARI (not kicked off) stays hidden
  const hidden = base({name: 'Blair', settings: {hidePicks: true, rank: {mode: 'total'}}}).chase;
  assert.deepEqual(hidden.splits.map(x => x.id), ['c2']);
});
