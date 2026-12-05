// Backups and restoring a league: netlify/functions/lib/backup.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {backupId, ID, snapshot, summarize, makeBackup, expired, dailyBackup, restorePatch, KEEP_MIN, offsiteBackup, offsiteList, OFFSITE_KEEP} from '../netlify/functions/lib/backup.mjs';

const DAY = 86400e3, NOW = Date.parse('2026-12-05T09:05:00Z');

/** A database in memory, called like lib/pickem.mjs database(): q(method, path, body). The server's timestamp is NOW. */
function fakeDb(root) {
  const calls = [];
  const parts = p => p.split('/').filter(Boolean).map(decodeURIComponent);
  const stamp = v => v && typeof v === 'object' ? (v['.sv'] === 'timestamp' ? NOW : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, stamp(x)]))) : v;
  const q = async (method, path, body) => {
    calls.push(`${method} ${path}`);
    const ks = parts(path);
    let o = root;
    if (method === 'GET') { for (const k of ks) o = o == null ? undefined : o[k]; return o === undefined ? null : structuredClone(o); }
    const put = (keys, v) => {                       // v null: delete, like the database
      let at = root;
      for (const k of keys.slice(0, -1)) at = at[k] && typeof at[k] === 'object' ? at[k] : (at[k] = {});
      if (v === null || v === undefined) delete at[keys[keys.length - 1]]; else at[keys[keys.length - 1]] = stamp(structuredClone(v));
    };
    if (method === 'PATCH') for (const [k, v] of Object.entries(body)) put([...ks, ...parts(k)], v);   // each key may be a path
    else put(ks, method === 'DELETE' ? null : body);
    return null;
  };
  return {q, calls, root};
}
const league = (players, picks) => ({profiles: Object.fromEntries(players.map(p => [p, true])), picks, settings: {hidePicks: false}});
const sample = () => ({
  access: {alex: {leagues: {family: true}}},
  leagues: {family: league(['Alex', 'Sam'], {'2026-2-13': {Alex: {1: 'KC', 2: 'BUF'}, Sam: {1: 'DEN'}}}), work: league(['Pat'], {})},
  emails: {alex: 'alex@example.com'},
  settings: {notify: {paused: false}, cfp: {on: true}},
  cfp: {2026: {lock: 5, brackets: {family: {Sam: {p: {r1: '108'}}}}}},
  push: {alex: {x: {endpoint: 'secret'}}}, resets: {abc: {u: 'alex'}}, vapid: {privateKey: 'secret'}});

test('a copy id is the time it was made, and ids sort oldest first', () => {
  assert.equal(backupId(NOW), '2026-12-05T09:05:00Z');
  assert.ok(ID.test(backupId(NOW)));
  assert.ok(backupId(NOW - DAY) < backupId(NOW));
  assert.ok(!ID.test('../leagues'));
});

test('a copy holds the leagues, access, emails, settings and brackets, and none of the secrets', async () => {
  const {q} = fakeDb(sample());
  const data = await snapshot(q, [2025, 2026]);
  assert.deepEqual(Object.keys(data).sort(), ['access', 'cfp', 'emails', 'leagues', 'settings']);
  assert.deepEqual(data.cfp, {2026: {lock: 5, brackets: {family: {Sam: {p: {r1: '108'}}}}}}, 'a season with nothing in it is left out');
  assert.ok(!JSON.stringify(data).includes('secret'));
  assert.deepEqual(summarize(data), {family: {players: 2, picks: 3}, work: {players: 1, picks: 0}});
});

test('a part that can\'t be read stops the copy rather than leaving it out', async () => {
  const {q} = fakeDb(sample());
  const failing = (m, p, b) => p === '/emails' ? Promise.reject(new Error('HTTP 401')) : q(m, p, b);
  await assert.rejects(snapshot(failing, [2026]), /401/);
});

test('saving a copy writes it and its summary, stamped with the database\'s time', async () => {
  const db = fakeDb(sample());
  const made = await makeBackup(db.q, {by: 'dakota', seasons: [2026], now: NOW});
  assert.equal(made.id, '2026-12-05T09:05:00Z');
  assert.equal(db.root.backups[made.id].t, NOW);
  assert.deepEqual(db.root.backups[made.id].data.leagues.family.picks['2026-2-13'].Sam, {1: 'DEN'});
  assert.deepEqual(db.root.backupIndex[made.id], {t: NOW, by: 'dakota', size: made.size, leagues: {family: {players: 2, picks: 3}, work: {players: 1, picks: 0}}});
});

test('copies older than 30 days go, but the newest few always stay', () => {
  const index = {};
  for (let d = 0; d < 40; d++) index[backupId(NOW - d * DAY)] = {t: NOW - d * DAY, by: 'auto'};
  const gone = expired(index, NOW);
  assert.equal(gone.length, 40 - 31);
  assert.ok(gone.every(id => id < backupId(NOW - 30 * DAY)));
  const old = Object.fromEntries(Object.entries(index).slice(-7));   // only old copies (the job stopped for a while)
  assert.equal(Object.keys(old).length - expired(old, NOW + 60 * DAY).length, KEEP_MIN);
});

test('the daily copy: once a day, checked once an hour, deleting expired copies', async () => {
  const db = fakeDb(sample());
  assert.equal(await dailyBackup(db.q, {now: NOW + 20 * 60e3}), null, 'only looks in the first 15 minutes of the hour');
  assert.equal(db.calls.length, 0);
  const first = await dailyBackup(db.q, {seasons: [2026], now: NOW});
  assert.ok(first && first.by === 'auto');
  db.root.backupIndex[first.id].t = NOW;
  assert.equal(await dailyBackup(db.q, {now: NOW + 3600e3}), null, 'not again an hour later');
  db.root.backupIndex['2026-10-01T09:00:00Z'] = {t: NOW - 65 * DAY, by: 'auto'};
  db.root.backups['2026-10-01T09:00:00Z'] = {t: NOW - 65 * DAY, data: {}};
  for (let i = 1; i <= KEEP_MIN; i++) db.root.backupIndex[backupId(NOW - i * 3600e3)] = {t: NOW - i * 3600e3, by: 'dakota'};
  await dailyBackup(db.q, {now: NOW + 2 * 3600e3});
  assert.ok(!db.root.backups['2026-10-01T09:00:00Z'] && !db.root.backupIndex['2026-10-01T09:00:00Z']);
  const later = await dailyBackup(db.q, {seasons: [2026], now: NOW + DAY});
  assert.ok(later, 'the next day, another copy');
  const manualOnly = fakeDb({...sample(), backupIndex: {[backupId(NOW - 3600e3)]: {t: NOW - 3600e3, by: 'dakota'}}});
  assert.ok(await dailyBackup(manualOnly.q, {now: NOW}), 'a copy someone asked for doesn\'t replace the daily one');
});

test('restoring puts the whole league and its brackets back, in one update', async () => {
  const db = fakeDb(sample());
  const {id} = await makeBackup(db.q, {seasons: [2025, 2026], now: NOW});
  const copy = db.root.backups[id].data;
  // then things go wrong: picks wiped, a player removed, a bracket deleted
  db.root.leagues.family.picks = {};
  delete db.root.leagues.family.profiles.Sam;
  db.root.cfp[2026].brackets = {};
  const patch = restorePatch(copy, 'family');
  assert.deepEqual(Object.keys(patch).sort(), ['cfp/2026/brackets/family', 'leagues/family']);
  for (const [path, v] of Object.entries(patch)) await db.q(v === null ? 'DELETE' : 'PUT', '/' + path, v ?? undefined);
  assert.deepEqual(db.root.leagues.family, sample().leagues.family);
  assert.deepEqual(db.root.cfp[2026].brackets.family, {Sam: {p: {r1: '108'}}});
  assert.deepEqual(db.root.leagues.work, sample().leagues.work, 'other leagues are left alone');
  assert.equal(restorePatch(copy, 'newer'), null, 'a league that wasn\'t in the copy can\'t be restored from it');
  const noBrackets = restorePatch({...copy, cfp: {2026: {lock: 5, brackets: {}}}}, 'family');
  assert.equal(noBrackets['cfp/2026/brackets/family'], null, 'brackets made since the copy are cleared, as they were');
});

/** Netlify Blobs in memory: list, setJSON with metadata, getMetadata, get, delete. */
function fakeStore(keys = []) {
  const m = new Map(keys.map(k => [k, {data: {}, metadata: {t: Date.parse(k), size: 1}}]));
  return {m, list: async () => ({blobs: [...m.keys()].map(key => ({key, etag: 'e'}))}), setJSON: async (k, data, {metadata} = {}) => { m.set(k, {data, metadata}); },
    getMetadata: async k => m.has(k) ? {metadata: m.get(k).metadata} : null, get: async k => m.has(k) ? m.get(k).data : null, delete: async k => { m.delete(k); }};
}

test('offsite copies: one a week outside Firebase, the newest four kept, none past 30 days', async () => {
  const {q} = fakeDb(sample()), week = 7 * DAY;
  const store = fakeStore();
  const first = await offsiteBackup(q, store, {now: NOW});
  assert.equal(first.id, backupId(NOW));
  assert.deepEqual(Object.keys(store.m.get(first.id).data).sort(), ['access', 'cfp', 'emails', 'kickoffs', 'leagues', 'settings']);
  assert.deepEqual(store.m.get(first.id).metadata.leagues.family, {players: 2, picks: 3});
  assert.equal(await offsiteBackup(q, store, {now: NOW + 3 * DAY}), null, 'not again within the week');
  assert.equal(await offsiteBackup(q, store, {now: NOW + week + 30 * 60e3}), null, 'only in the first quarter of an hour');
  for (let i = 1; i <= 5; i++) assert.ok(await offsiteBackup(q, store, {now: NOW + i * week}), 'week ' + i);
  const ids = (await offsiteList(store)).map(c => c.id);
  assert.equal(ids.length, OFFSITE_KEEP);
  assert.equal(ids[0], backupId(NOW + 5 * week));
  const old = fakeStore(['2026-10-01T09:00:00Z']);
  await offsiteBackup(q, old, {now: NOW});                      // a copy from 65 days ago goes, even with few copies
  assert.deepEqual((await offsiteList(old)).map(c => c.id), [backupId(NOW)]);
  const listed = await offsiteList(store, {meta: true});
  assert.equal(listed[0].leagues.family.players, 2);
  assert.ok(listed[0].size > 10);
});
