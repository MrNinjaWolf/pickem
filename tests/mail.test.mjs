// The email job's settings and reminder timing: netlify/functions/lib/pickem.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readSettings, reminderSlots, DEFAULT_SETTINGS, weekLine} from '../netlify/functions/lib/pickem.mjs';
import {parseGame} from '../phone-app/pickem-core.js';
import {nflEvent} from './helpers.mjs';

test('settings: defaults, and bad values are cleaned up', () => {
  const s = readSettings(null);
  assert.equal(s.leads, DEFAULT_SETTINGS.leads);
  assert.deepEqual(s.leadList, [2]);
  const r = readSettings({resultsDelayMin: 99999, leads: '1,48,0.5,24,6,200,abc', fromName: ' "Bad"<x> ', paused: 'yes', note: ' hi '});
  assert.equal(r.resultsDelayMin, 2880);
  assert.deepEqual(r.leadList, [48, 24, 6, 1], 'at most four, longest first, nothing over 72 hours');
  assert.equal(r.fromName, 'Badx');
  assert.equal(r.paused, false, 'only real true/false values count');
  assert.equal(r.note, 'hi');
});

const H = 3600e3, first = Date.parse('2026-11-29T18:00Z');
const week = {games: [{id: '1', date: '2026-11-29T18:00Z'}, {id: '2', date: '2026-11-30T01:20Z'}, {id: '3', date: '2026-12-01T01:15Z'}]};

test('a reminder is due from its lead time until kickoff, and a missed earlier one is not sent late', () => {
  const s = readSettings({leads: '24,2'});
  assert.deepEqual(reminderSlots(week, s, first - 25 * H), []);
  assert.deepEqual(reminderSlots(week, s, first - 23 * H).map(x => x.suffix), ['-24h']);
  assert.deepEqual(reminderSlots(week, s, first - 1 * H).map(x => x.suffix), [''], 'the 2-hour reminder keeps its original name');
  assert.deepEqual(reminderSlots(week, s, first + 1), [], 'nothing after the first kickoff');
});

test('with "every game day", each day gets its own reminder (by Eastern time)', () => {
  const s = readSettings({leads: '2', everyGameDay: true});
  const sunday = reminderSlots(week, s, first - H);                  // an hour before Sunday's 1 PM ET game
  assert.equal(sunday.length, 1);
  assert.equal(sunday[0].suffix, '-2h-d20261129');
  assert.equal(sunday[0].games.length, 2, 'both Sunday games (1 PM and 8:20 PM ET)');
  assert.ok(sunday[0].perDay);
  const monday = reminderSlots(week, s, Date.parse('2026-12-01T01:15Z') - H);   // Monday night
  assert.deepEqual(monday.map(x => x.suffix), ['-2h-d20261130']);
  assert.deepEqual(reminderSlots(week, s, Date.parse('2026-11-30T01:20Z') - H), [], "Sunday night's game isn't a new day: no second Sunday reminder");
});

test('the results notification says your place and who won the week', () => {
  const games = [nflEvent('1', 'KC', 24, 'BUF', 20), nflEvent('2', 'NYG', 10, 'DAL', 30), nflEvent('4', 'MIA', 3, 'NYJ', 13)].map(parseGame);
  const w = {key: '2026-2-12', label: 'Week 12', games};
  const d = {leagues: {family: {profiles: {Jo: true, Al: true, Sam: true, Bo: true}, picks: {'2026-2-12': {
    Jo: {1: 'KC', 2: 'DAL', 4: 'NYJ'}, Al: {1: 'KC', 2: 'DAL', 4: 'MIA'}, Sam: {1: 'BUF', 2: 'NYG', 4: 'MIA'}, Bo: {1: 'BUF', 2: 'NYG', 4: 'MIA'}}}}}};
  assert.equal(weekLine(d, 'family', 'Jo', w), 'You won the week, 3-0!');
  assert.equal(weekLine(d, 'family', 'Al', w), 'You went 2-1, 2nd this week. Jo won with 3.');
  assert.equal(weekLine(d, 'family', 'Sam', w), 'You went 0-3, tied 3rd this week. Jo won with 3.');
  d.leagues.family.picks['2026-2-12'].Al[4] = 'NYJ';
  assert.equal(weekLine(d, 'family', 'Al', w), 'You went 3-0 and shared the week with Jo.');
  assert.equal(weekLine(d, 'family', 'Nobody', w), null);
});
