// The College Football Playoff bracket: phone-app/cfp-core.js
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bracketFrom, pickedSides, tidyPicks, scoreBracket, leaderboard, points, cfpSeason, projectField, projectedBracket, ORDER, topPoll, slimPoll} from '../phone-app/cfp-core.js';
import {cfpEvent, cfpFirstRound} from './helpers.mjs';

const t = n => String(100 + n);                         // team id for seed n (see helpers.mjs)

test('the bracket is set once all 12 teams are placed, and locks at the first kickoff', () => {
  const br = bracketFrom(cfpFirstRound());
  assert.equal(br.set, true);
  assert.equal(br.lock, Date.parse('2026-12-19T17:00Z'));
  assert.equal(br.seeds[1].id, t(1));
  assert.deepEqual([br.slot.r1.a, br.slot.r1.b], [t(8), t(9)]);
  assert.equal(bracketFrom(cfpFirstRound().slice(0, 3)).set, false);
});

test('a pick carries forward, and changing it clears later picks it breaks', () => {
  const br = bracketFrom(cfpFirstRound());
  const picks = {r1: t(9), q1: t(9), s1: t(9)};
  assert.deepEqual(pickedSides(br, picks).q1, [t(1), t(9)]);
  assert.deepEqual(tidyPicks(br, {...picks, r1: t(8)}), {r1: t(8)});
});

test('scoring: points by round, upset bonus, seed multiplier', () => {
  assert.deepEqual([0, 1, 2, 3].map(r => points('A', r, 5, 12)), [1, 2, 4, 8]);
  assert.deepEqual([0, 1, 2, 3].map(r => points('C', r, 5, 12)), [1, 2, 3, 5]);
  assert.equal(points('D', 0, 12, 5), 1 + 7);      // a 12 seed beating a 5 seed
  assert.equal(points('D', 0, 5, 12), 1);
  assert.equal(points('E', 1, 9, null), 2 * 9);
  assert.equal(points('nope', 2, 1, 2), 4, 'an unknown scheme scores as classic');
});

test('scoring a bracket and the leaderboard as games finish', () => {
  const evs = cfpFirstRound();
  evs[0] = cfpEvent('r1', 0, [[t(8), 8, 10], [t(9), 9, 20, true]], {state: 'post'});        // 9 beats 8
  const br = bracketFrom(evs);
  assert.equal(br.slot.r1.winner, t(9));
  const good = {r1: t(9), q1: t(9)}, bad = {r1: t(8), q1: t(8)};
  const sg = scoreBracket(br, good, 'A'), sb = scoreBracket(br, bad, 'A');
  assert.deepEqual([sg.pts, sg.right, sg.by.q1], [1, 1, 'open']);
  assert.deepEqual([sb.pts, sb.wrong, sb.by.q1], [0, 1, 'dead']);
  assert.ok(sg.max > sb.max);
  const lb = leaderboard(br, {Ann: {p: bad}, Bo: {p: good}, Cy: {p: good}}, 'A');
  assert.deepEqual(lb.map(r => [r.name, r.rank]), [['Bo', 1], ['Cy', 1], ['Ann', 3]]);
});

test('the title-game tiebreaker decides a tie once the final is played', () => {
  const br = {...bracketFrom(cfpFirstRound()), finalTotal: 50};
  const lb = leaderboard(br, {Far: {p: {}, tb: 70}, Near: {p: {}, tb: 48}}, 'A');
  assert.deepEqual(lb.map(r => r.name), ['Near', 'Far']);
  assert.equal(lb[1].rank, 2);
});

test('the college season a date belongs to', () => {
  assert.equal(cfpSeason(Date.parse('2027-01-10T00:00Z')), 2026);
  assert.equal(cfpSeason(Date.parse('2026-09-01T00:00Z')), 2026);
});

test('projected field: five best conference champions get in, seeded by ranking', () => {
  const confs = {}, ranks = [];
  for (let i = 1; i <= 16; i++) {
    const conf = i <= 6 ? 'SEC' : ['B10', 'B12', 'ACC', 'MWC', 'AAC', 'SBC', 'MAC', 'CUSA', 'PAC', 'SEC'][i - 7];
    confs[String(i)] = {key: conf, name: conf};
    ranks.push({current: i, team: {id: String(i), abbreviation: 'T' + i, location: 'Team ' + i}, recordSummary: '10-2'});
  }
  const f = projectField(ranks, confs, null);
  assert.equal(f.field.length, 12);
  assert.deepEqual(f.field.filter(x => x.auto).map(x => x.id), ['1', '7', '8', '9', '10']);
  assert.deepEqual(f.field.map(x => x.seed), [...Array(12)].map((_, i) => i + 1));
  const br = projectedBracket(f.field);
  assert.equal(br.set, true);
  assert.ok(ORDER.every(k => br.slot[k]));
});

test('Top 25: the AP poll until the CFP rankings start, then CFP rankings for the rest of that season', () => {
  const poll = (type, date, week, year = 2026) => ({type, date, shortHeadline: `${year} ${type} Week ${week}`, season: {year},
    ranks: [{current: 1, previous: 2, recordSummary: '12-0', team: {id: '61', location: 'Georgia', name: 'Bulldogs', color: 'ba0c2f', logos: [{href: 'x.png', rel: ['full', 'default']}], links: [1, 2, 3]}}]});
  const ap9 = poll('ap', '2026-10-25T07:00Z', 9), ap14 = poll('ap', '2026-11-29T08:00Z', 14);
  const cfp13 = poll('cfp', '2026-11-24T08:00Z', 13), cfp14 = poll('cfp', '2026-12-01T08:00Z', 14), cfpLast = poll('cfp', '2025-12-07T08:00Z', 15, 2025);
  assert.equal(topPoll([ap9], null, 2026), ap9, 'before the CFP rankings: AP');
  assert.equal(topPoll([cfp13, ap14], null, 2026), cfp13, 'once they are out: CFP');
  assert.equal(topPoll([ap14], cfp13, 2026), cfp13, 'Sunday to Tuesday, when ESPN leaves the CFP ranking out: still the last CFP ranking');
  assert.equal(topPoll([cfp14, ap14], cfp13, 2026), cfp14, 'a newer CFP ranking replaces the kept one');
  assert.equal(topPoll([ap14], cfpLast, 2026), ap14, "last season's CFP ranking doesn't count");
  assert.equal(topPoll([cfpLast, ap9], null, 2026), ap9);
  assert.equal(topPoll([], null, 2026), null);
  const slim = slimPoll(cfp13);
  assert.deepEqual([slim.type, slim.season.year, slim.ranks[0].team.location, slim.ranks[0].team.logos[0].href, slim.ranks[0].team.links], ['cfp', 2026, 'Georgia', 'x.png', undefined]);
  assert.equal(topPoll([ap14], slim, 2026), slim, 'a kept (slimmed) ranking still counts');
});
