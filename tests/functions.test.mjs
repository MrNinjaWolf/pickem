// The server functions' own checks (netlify/functions/*.mjs), with a stand-in for Google's sign-in service, the
// database and ESPN running on this machine. The database rules are tested separately (tests/rules); these check
// that each function refuses whoever it should before it touches anything: a visitor with no login, a made-up token,
// a player calling an administrator's function, a player asking for a league they aren't in.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import {nflEvent} from './helpers.mjs';

// ---------------------------------------------------------------- the stand-in services
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (user, claims = {}) => `${b64({alg: 'none'})}.${b64({email: user + '@pickem.app', ...claims})}.sig`;
const T = {alex: token('alex'), eve: token('eve'), admin: token('dakota', {admin: true}), pat: token('pat', {admin: true}), mailer: token('mailer')};
const logins = new Map(Object.entries(T).map(([k, v]) => [v, k === 'admin' ? 'dakota' : k]));
const accounts = {alex: {localId: 'id-alex'}, eve: {localId: 'id-eve'}, kim: {localId: 'id-kim'}, dakota: {localId: 'id-dakota', customAttributes: '{"admin":true}'},
  pat: {localId: 'id-pat', customAttributes: '{"admin":true}'}, mailer: {localId: 'id-mailer'}};
let db, authCalls, dbWrites, espnMode = 'offseason';            // ESPN: 'offseason', 'season' (week 13 of 2026) or 'hang'
const KICK = Date.now() + 86400e3;
const fresh = () => ({
  access: {alex: {leagues: {family: true}}, eve: {leagues: {work: true}}, kim: {leagues: {family: true}}, pat: {leagues: {family: true}}, sam: {leagues: {family: true, work: true}}},
  leagues: {family: {profiles: {Alex: true, Kim: true}, picks: {'2026-2-13': {Alex: {1: 'KC'}, Kim: {1: 'BUF'}}}}, work: {profiles: {Eve: true}, picks: {'2026-2-13': {Eve: {1: 'DEN'}}}}},
  emails: {alex: 'alex@example.com', kim: 'kim@example.com'}, push: {kim: {abc: {endpoint: 'https://fcm.googleapis.com/x'}}}, prefs: {kim: {gamePush: false}},
  resetlog: {kim: 1}, resets: {h1: {user: 'kim', exp: 1}, h2: {user: 'alex', exp: 1}}});

const read = (o, ks) => { for (const k of ks) o = o == null ? undefined : o[k]; return o === undefined ? null : o; };
function write(ks, v) {
  if (!ks.length) { db = v; return; }
  let o = db;
  for (const k of ks.slice(0, -1)) o = o[k] && typeof o[k] === 'object' ? o[k] : (o[k] = {});
  if (v === null || v === undefined) delete o[ks.at(-1)]; else o[ks.at(-1)] = v;
}
const body = req => new Promise(r => { let s = ''; req.on('data', c => { s += c; }); req.on('end', () => { try { r(JSON.parse(s || 'null')); } catch (e) { r(null); } }); });
let server, BASE;

before(async () => {
  server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'), b = await body(req), send = (code, o) => { res.writeHead(code, {'content-type': 'application/json'}); res.end(JSON.stringify(o)); };
    if (url.pathname === '/v1/accounts:lookup') {
      const u = logins.get(b && b.idToken);
      return u ? send(200, {users: [{email: u + '@pickem.app'}]}) : send(400, {error: {message: 'INVALID_ID_TOKEN'}});
    }
    if (url.pathname === '/v1/accounts:signInWithPassword') return send(200, {idToken: T.mailer, expiresIn: '3600'});
    const admin = url.pathname.match(/^\/v1\/projects\/[^/]+\/(accounts(?::\w+)?)$/);
    if (admin) {
      authCalls.push({what: admin[1], ...b});
      if (admin[1] === 'accounts:lookup') {
        const u = String((b.email || [])[0] || '').replace('@pickem.app', '');
        return send(200, accounts[u] ? {users: [{email: u + '@pickem.app', ...accounts[u]}]} : {});
      }
      return send(200, {});
    }
    if (url.pathname.startsWith('/espn/')) {
      if (espnMode === 'hang') return;                                              // never answers
      return send(200, espnMode === 'season' ? {season: {year: 2026, type: 2}, week: {number: 13}, events: [nflEvent('401', 'KC', 0, 'BUF', 0, 'pre', new Date(KICK).toISOString())]}
        : {events: [], season: {year: 2026, type: 4}});
    }
    if (url.pathname.startsWith('/db/') && url.pathname.endsWith('.json')) {
      const ks = url.pathname.slice(4, -5).split('/').filter(Boolean).map(decodeURIComponent);
      if (req.method === 'GET') {
        const v = read(db, ks);
        return send(200, url.searchParams.get('shallow') && v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).map(k => [k, true])) : v);
      }
      dbWrites.push(`${req.method} /${ks.join('/')}`);
      if (req.method === 'DELETE') write(ks, null);
      else if (req.method === 'PATCH') for (const [k, v] of Object.entries(b || {})) write([...ks, ...k.split('/').filter(Boolean)], v);
      else if (req.method === 'POST') write([...ks, 'p' + dbWrites.length], b);
      else write(ks, b);
      return send(200, b);
    }
    send(404, {error: 'not here'});
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  BASE = `http://127.0.0.1:${server.address().port}`;
  Object.assign(process.env, {PICKEM_AUTH_BASE: BASE, PICKEM_DB_URL: BASE + '/db', ESPN_BASE: BASE + '/espn', ESPN_CFB_BASE: BASE + '/espn/cfb', PICKEM_API_KEY: 'k', PICKEM_MAILER_PASSWORD: 'p',
    PICKEM_ADMIN_TEST_TOKEN: 'service-account', PICKEM_ADMIN: 'dakota', FIREBASE_PROJECT_ID: 'demo-pickem', GMAIL_USER: 'pickem@example.com', GMAIL_APP_PASSWORD: 'x',
    SMTP_HOST: '127.0.0.1', SMTP_PORT: '9'});
});
after(() => { if (server) { server.closeAllConnections(); server.close(); } });

const reset = () => { db = fresh(); authCalls = []; dbWrites = []; };
const fn = async name => (await import(`../netlify/functions/${name}.mjs`)).default;
const call = async (name, payload, method = 'POST') => {
  const res = await (await fn(name))(new Request('http://x/api/' + name, {method, ...(method === 'POST' ? {body: JSON.stringify(payload), headers: {'content-type': 'application/json'}} : {})}));
  return {status: res.status, json: await res.json().catch(() => null)};
};

const ADMIN_ONLY = {
  'admin-backup': {action: 'now'}, 'admin-create-login': {user: 'zed', password: 'secret123'}, 'admin-password': {user: 'alex', password: 'secret123'},
  'admin-rename': {league: 'family', from: 'Alex', to: 'Al'}, 'admin-rules': {install: true}, 'admin-send': {}, 'admin-remove-login': {user: 'kim', league: 'family'},
  'test-email': {}};

// ---------------------------------------------------------------- the tests
test('every administrator function refuses a visitor, a made-up token and a player, and changes nothing', async () => {
  for (const [name, payload] of Object.entries(ADMIN_ONLY)) {
    for (const idToken of [undefined, 'not-a-token', token('alex', {admin: true}).replace('sig', 'forged') + 'x', T.alex]) {
      reset();
      const r = await call(name, {...payload, idToken});
      assert.equal(r.status, 403, `${name} with ${idToken === T.alex ? "a player's token" : idToken ? 'a bad token' : 'no token'}`);
      assert.deepEqual(dbWrites, [], `${name} wrote to the database`);
      assert.deepEqual(authCalls.filter(c => c.what !== 'accounts:lookup'), [], `${name} changed a login`);
    }
  }
});

test('a token that says "admin" counts only once Firebase has accepted it', async () => {
  reset();
  const forged = `${b64({alg: 'none'})}.${b64({email: 'alex@pickem.app', admin: true})}.made-up`;    // never issued
  assert.equal((await call('admin-rules', {idToken: forged})).status, 403);
  assert.equal((await call('admin-backup', {idToken: forged, action: 'offsite'})).status, 403);
});

test('only POST is answered', async () => {
  for (const name of [...Object.keys(ADMIN_ONLY), 'picks', 'widget', 'report', 'reset', 'reset-request', 'test-push'])
    assert.equal((await call(name, null, 'GET')).status, 405, name);
});

test('every function with an address has a rate limit', async () => {
  for (const f of fs.readdirSync(new URL('../netlify/functions/', import.meta.url)).filter(f => f.endsWith('.mjs'))) {
    const {config} = await import(`../netlify/functions/${f}`);
    if (config.schedule) continue;
    assert.ok(config.path && config.rateLimit && config.rateLimit.windowLimit > 0, f);
  }
});

test('/api/picks: your own leagues only', async () => {
  reset();
  assert.equal((await call('picks', {league: 'family'})).status, 401);
  assert.equal((await call('picks', {idToken: 'nope', league: 'family'})).status, 401);
  assert.equal((await call('picks', {idToken: T.alex, league: '../emails'})).status, 400);
  const other = await call('picks', {idToken: T.alex, league: 'work'});
  assert.equal(other.status, 403);
  assert.ok(!JSON.stringify(other.json).includes('DEN'), "nothing from the other league comes back");
  const mine = await call('picks', {idToken: T.alex, league: 'family'});
  assert.equal(mine.status, 200);
});

test('/api/widget: asking for another league gets your own', async () => {
  reset();
  assert.equal((await call('widget', {league: 'family'})).status, 401);
  const r = await call('widget', {idToken: T.alex, league: 'work'});
  assert.equal(r.status, 200);
  assert.equal(r.json.league, 'family');
  assert.ok(!JSON.stringify(r.json).includes('Eve'));
});

test('/api/test-push and /api/reset need a real login or a real link', async () => {
  reset();
  assert.equal((await call('test-push', {})).status, 403);
  assert.equal((await call('test-push', {idToken: 'nope'})).status, 403);
  const r = await call('reset', {token: 'guessed', password: 'secret123'});
  assert.equal(r.status, 400);
  assert.deepEqual(authCalls, []);
});

test('deleting a login: only from its last league, never an administrator, the mailer or yourself', async () => {
  reset();
  for (const user of ['dakota', 'mailer']) assert.equal((await call('admin-remove-login', {idToken: T.admin, user, league: 'family'})).status, 400, user);
  assert.equal((await call('admin-remove-login', {idToken: T.pat, user: 'pat', league: 'family'})).status, 400, 'yourself');
  assert.equal((await call('admin-remove-login', {idToken: T.admin, user: 'pat', league: 'family'})).status, 400, 'another administrator');
  assert.equal((await call('admin-remove-login', {idToken: T.admin, user: 'Kim!', league: 'family'})).status, 400);
  const sam = await call('admin-remove-login', {idToken: T.admin, user: 'sam', league: 'family'});
  assert.equal(sam.status, 409);
  assert.match(sam.json.error, /work/);
  assert.deepEqual(dbWrites, []);
  assert.deepEqual(authCalls.filter(c => c.what === 'accounts:delete'), []);

  const kim = await call('admin-remove-login', {idToken: T.admin, user: 'kim', league: 'family'});
  assert.equal(kim.status, 200);
  for (const part of ['access', 'emails', 'push', 'prefs', 'resetlog']) assert.equal(db[part].kim, undefined, part);
  assert.deepEqual(Object.keys(db.resets), ['h2']);                                   // only kim's reset link went
  assert.equal(db.emails.alex, 'alex@example.com');                                    // nobody else's data
  assert.deepEqual(authCalls.filter(c => c.what === 'accounts:delete').map(c => c.localId), ['id-kim']);
  assert.ok(dbWrites.includes('PATCH /'), 'one update');
});

test('/api/report keeps nothing personal and refuses nonsense', async () => {
  reset();
  assert.equal((await call('report', {})).status, 400);
  assert.equal((await call('report', {what: '   '})).status, 400);
  const r = await call('report', {what: 'TypeError: boom for kim@example.com at https://x.app/app.js?token=abc:1:2', page: 'picks<script>'});
  assert.deepEqual(r, {status: 200, json: {ok: true}});
  const saved = Object.values(db.errors || {});
  assert.equal(saved.length, 1);
  assert.equal(saved[0].what, 'TypeError: boom for [email] at https://x.app/app.js:1:2');
  assert.equal(saved[0].page, 'picksscript');
  assert.equal(saved[0].where, 'app');
});

test('the scheduled job: when ESPN doesn\'t answer, it gives up in time, the rest still runs, and the problem is recorded', async () => {
  reset();
  const {TIMEOUT} = await import('../netlify/functions/lib/pickem.mjs');
  const was = TIMEOUT.espn;
  TIMEOUT.espn = 300; espnMode = 'hang';
  try {
    const t0 = Date.now(), res = await (await fn('pickem-mail'))(new Request('http://x/'));
    assert.equal(res.status, 200);
    assert.ok(Date.now() - t0 < 5000, 'it did not wait for ESPN');
    const problems = Object.values(db.errors || {});
    assert.ok(problems.some(e => e.where === 'server' && /ESPN did not answer within 0.3 seconds/.test(e.what)), JSON.stringify(problems));
    assert.ok(db.mail && db.mail.cleaned, 'the daily tidy-up still ran');
  } finally { TIMEOUT.espn = was; espnMode = 'offseason'; }
});

test('the scheduled job saves each game\'s kickoff and teams, and tidies up old records in one request', async () => {
  reset();
  espnMode = 'season';
  const day = 86400e3, old = Date.now() - 90 * day;
  Object.assign(db, {kickoffs: {'2025-2-1': {9: old}}, teams: {'2025-2-1': {9: {a: 'NE', h: 'NYJ'}}}, mail: {sent: {'2025-2-1': {done: {alex: old}}}},
    log: {a: {t: old - 100 * day, who: 'x', what: 'old'}, b: {t: Date.now(), who: 'x', what: 'new'}},
    errors: {'20250101-000000000000': {t: old, n: 1, where: 'app', what: 'old'}}});
  try {
    assert.equal((await (await fn('pickem-mail'))(new Request('http://x/'))).status, 200);
    for (const w of ['2026-2-12', '2026-2-13', '2026-2-14']) {
      assert.equal(db.kickoffs[w]['401'], KICK, w);
      assert.deepEqual(db.teams[w]['401'], {a: 'KC', h: 'BUF'}, w);
    }
    assert.equal(db.teams['2025-2-1'], undefined, 'old teams go');
    assert.equal(db.kickoffs['2025-2-1'][9], old, 'old kickoff times stay (they keep old picks locked)');
    assert.equal((db.mail.sent || {})['2025-2-1'], undefined);
    assert.deepEqual(Object.keys(db.log), ['b']);
    assert.deepEqual(Object.keys(db.resets || {}), []);                    // both links had expired
    assert.equal(Object.keys(db.errors || {}).length, 0);
    assert.equal(dbWrites.filter(w => w === 'PATCH /').length, 1, 'one request for all of it');
  } finally { espnMode = 'offseason'; }
});
