// Idempotency keys for the administrator's once-only buttons: netlify/functions/lib/once.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once, oldKeys, KEY} from '../netlify/functions/lib/once.mjs';

const K = 'k-0123456789abcdef';
/** A database in memory that refuses adding a key that's already there, as the database rules do. */
function fakeDb({rules = true, now = () => Date.now()} = {}) {
  const root = {};
  const q = async (method, path, body) => {
    const k = path.split('/').pop();
    if (!rules) throw new Error(`database ${method} ${path}: HTTP 401`);
    if (method === 'GET') return root[k] ? structuredClone(root[k]) : null;
    if (method === 'PUT') { if (root[k]) throw new Error(`database PUT ${path}: HTTP 401`); root[k] = {...body, t: now()}; return null; }
    if (method === 'PATCH') { root[k] = {...root[k], ...body}; return null; }
    if (method === 'DELETE') { delete root[k]; return null; }
  };
  return {q, root};
}

test('a key does the work once; the same key again gets the first answer, marked repeat', async () => {
  const {q, root} = fakeDb();
  let runs = 0;
  const send = async () => { runs++; return {emails: 12, phones: 3}; };
  assert.deepEqual(await once(q, K, send), {emails: 12, phones: 3});
  assert.equal(root[K].state, 'done');
  assert.deepEqual(await once(q, K, send), {emails: 12, phones: 3, repeat: true});
  assert.equal(runs, 1, 'nobody gets a second email');
  assert.deepEqual(await once(q, 'k-another-tap-0000', send), {emails: 12, phones: 3});
  assert.equal(runs, 2, 'a new tap is a new key');
});

test('two copies arriving together: one does the work, the other is told it is under way', async () => {
  const {q} = fakeDb();
  let runs = 0;
  const slow = () => new Promise(r => setTimeout(() => { runs++; r({ok: 1}); }, 30));
  const [a, b] = await Promise.allSettled([once(q, K, slow), once(q, K, slow)]);
  assert.equal(runs, 1);
  assert.deepEqual(a.value, {ok: 1});
  assert.equal(b.status, 'rejected'); assert.equal(b.reason.status, 409);
});

test('work that fails frees the key, so trying again does it again', async () => {
  const {q, root} = fakeDb();
  await assert.rejects(once(q, K, async () => { throw new Error('Gmail said no'); }), /Gmail/);
  assert.equal(root[K], undefined);
  assert.deepEqual(await once(q, K, async () => ({ok: 2})), {ok: 2});
});

test('a run that died part way is started again after 10 minutes', async () => {
  let t = Date.now();
  const {q, root} = fakeDb({now: () => t});
  root[K] = {t: t - 11 * 60e3, state: 'running'};
  assert.deepEqual(await once(q, K, async () => ({ok: 3})), {ok: 3});
  root[K] = {t: t - 60e3, state: 'running'};
  await assert.rejects(once(q, K, async () => ({ok: 4})), e => e.status === 409);
});

test('no key (an older app) or older rules: it just runs', async () => {
  const {q} = fakeDb();
  let runs = 0;
  await once(q, '', async () => runs++); await once(q, undefined, async () => runs++); await once(q, 'short', async () => runs++);
  const old = fakeDb({rules: false});
  await once(old.q, K, async () => runs++); await once(old.q, K, async () => runs++);
  assert.equal(runs, 5);
  assert.ok(KEY.test(crypto.randomUUID()), "the app's keys fit");
});

test('keys a day old are cleared out', () => {
  const now = Date.now();
  assert.deepEqual(oldKeys({[K]: {t: now - 3600e3}, 'k-old-0000000000000': {t: now - 25 * 3600e3}, 'k-broken-00000000000': null}, now).sort(), ['k-broken-00000000000', 'k-old-0000000000000']);
  assert.deepEqual(oldKeys(null, now), []);
});
