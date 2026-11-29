// The email job's settings and reminder timing: netlify/functions/lib/pickem.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readSettings, reminderSlots, DEFAULT_SETTINGS} from '../netlify/functions/lib/pickem.mjs';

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
