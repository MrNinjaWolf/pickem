// The database security rules (database.rules.json), checked against Firebase's database emulator.
// Run with: npm run test:rules (needs Java and, installed without saving: firebase-tools, @firebase/rules-unit-testing
// and firebase; the GitHub workflow in .github/workflows/tests.yml does this).
import {test, before, after} from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {initializeTestEnvironment, assertSucceeds, assertFails} from '@firebase/rules-unit-testing';
import {dailyBackup, expired} from '../../netlify/functions/lib/backup.mjs';
import {once} from '../../netlify/functions/lib/once.mjs';

const [host, port] = (process.env.FIREBASE_DATABASE_EMULATOR_HOST || '127.0.0.1:9000').split(':');
const past = Date.now() - 3600e3, future = Date.now() + 86400e3, W = '2026-2-12';
let env, as;

before(async () => {
  env = await initializeTestEnvironment({projectId: 'demo-pickem',
    database: {host, port: +port, rules: fs.readFileSync(new URL('../../database.rules.json', import.meta.url), 'utf8')}});
  await env.withSecurityRulesDisabled(async ctx => {
    await ctx.database().ref().set({
      access: {alex: {leagues: {family: true}}, sam: {leagues: {family: true}}, dakota: {leagues: {family: true}}, eve: {leagues: {other: true}}},
      leagues: {
        family: {profiles: {Alex: true, Sam: true, Dakota: true}, archive: {2025: {at: 1, rows: [{p: 'Alex', c: 1, l: 0}]}},
          picks: {[W]: {Alex: {1: 'KC'}, Sam: {1: 'BUF', 2: 'DAL'}}}},
        other: {profiles: {Eve: true}}},
      kickoffs: {[W]: {1: past, 2: future}},
      emails: {alex: 'alex@example.com', sam: 'sam@example.com'},
      settings: {cfp: {on: true}},
      cfp: {2026: {lock: future, brackets: {family: {Sam: {p: {r1: '108'}, t: 1}}}}}});
  });
  const user = (uid, extra = {}) => env.authenticatedContext(uid, {email: uid + '@pickem.app', ...extra}).database();
  as = {alex: user('alex'), sam: user('sam'), eve: user('eve'), mailer: user('mailer'),
    admin: user('dakota', {admin: true}), dakotaUnmarked: env.authenticatedContext('dakota2', {email: 'dakota@pickem.app'}).database(),
    anon: env.unauthenticatedContext().database()};
});
after(() => env && env.cleanup());

const read = (db, path) => db.ref(path).get();
const write = (db, path, v) => db.ref(path).set(v);

test('players read their own database in parts, but not the whole of it or anyone else\'s', async () => {
  for (const part of ['profiles', 'picks', 'archive', 'settings']) await assertSucceeds(read(as.alex, 'leagues/family/' + part));
  await assertFails(read(as.alex, 'leagues/family'));
  await assertFails(read(as.alex, 'leagues'));
  await assertFails(read(as.eve, 'leagues/family/profiles'));
  await assertFails(read(as.anon, 'leagues/family/profiles'));
});

test('a player picks for themselves until kickoff, and only with a game id and a team', async () => {
  await assertSucceeds(write(as.alex, `leagues/family/picks/${W}/Alex/2`, 'DAL'));       // kicks off tomorrow
  await assertSucceeds(write(as.alex, `leagues/family/picks/${W}/Alex/3`, 'NYJ'));       // no kickoff time saved yet
  await assertFails(write(as.alex, `leagues/family/picks/${W}/Alex/1`, 'BUF'));          // already kicked off
  await assertFails(write(as.alex, `leagues/family/picks/${W}/Sam/2`, 'NYG'));           // someone else's pick
  await assertFails(write(as.alex, `leagues/family/picks/${W}/Alex/2`, 'TOOLONG'));
  await assertFails(write(as.alex, `leagues/family/picks/${W}/Alex/x9`, 'KC'));
  await assertFails(write(as.eve, `leagues/family/picks/${W}/Eve/2`, 'KC'));             // no access to this database
});

test('the administrator is the login with the mark, not a username', async () => {
  await assertSucceeds(write(as.admin, 'leagues/family/profiles/Jordan', true));
  await assertSucceeds(read(as.admin, 'emails'));
  await assertSucceeds(read(as.admin, 'leagues/family'));
  await assertSucceeds(as.admin.ref(`leagues/family/picks/${W}/Sam/2`).remove());           // may delete a player's pick
  await assertSucceeds(write(as.admin, `leagues/family/picks/${W}/Sam/2`, 'NYG'));         // and make or change one before kickoff
  await assertFails(write(as.admin, `leagues/family/picks/${W}/Sam/1`, 'KC'));             // but not after it
  await assertFails(write(as.admin, `leagues/family/picks/${W}/Nobody/2`, 'NYG'));         // only for a player on the list
  await assertFails(write(as.dakotaUnmarked, 'leagues/family/profiles/Kim', true));
  await assertFails(read(as.dakotaUnmarked, 'emails'));
  await assertFails(write(as.alex, 'leagues/family/profiles/Kim', true));
});

test('pick privacy: only the administrator changes it, and it stops players reading picks', async () => {
  await assertFails(write(as.alex, 'leagues/family/settings', {hidePicks: true}));
  await assertFails(write(as.admin, 'leagues/family/settings', {hidePicks: 'yes'}));
  await assertFails(write(as.admin, 'leagues/family/settings', {hidePicks: true, other: 1}));
  await assertSucceeds(write(as.admin, 'leagues/family/settings', {hidePicks: true}));
  await assertFails(read(as.alex, 'leagues/family/picks'));
  await assertSucceeds(read(as.admin, 'leagues/family/picks'));
  await assertSucceeds(read(as.mailer, 'leagues'));                  // /api/picks reads as the mailer
  await assertSucceeds(read(as.alex, 'leagues/family/profiles'));
  await assertSucceeds(write(as.alex, `leagues/family/picks/${W}/Alex/2`, 'NYG'));   // picking still works
  await assertSucceeds(write(as.admin, 'leagues/family/settings', {hidePicks: false}));
  await assertSucceeds(read(as.alex, 'leagues/family/picks'));
});

test('how standings rank players: only the administrator changes it, with known choices only', async () => {
  const set = 'leagues/family/settings';
  await assertSucceeds(write(as.admin, set + '/rank', {mode: 'fill', fill: 'low'}));
  await assertSucceeds(write(as.admin, set + '/rank', {mode: 'pct', min: 3}));
  await assertSucceeds(write(as.admin, set + '/rank', {mode: 'drop', drop: 2}));
  await assertSucceeds(write(as.admin, set + '/rank', {mode: 'total'}));
  await assertFails(write(as.admin, set + '/rank', {mode: 'most'}));
  await assertFails(write(as.admin, set + '/rank', {mode: 'drop', drop: 0}));
  await assertFails(write(as.admin, set + '/rank', {mode: 'fill', fill: 'high'}));
  await assertFails(write(as.admin, set + '/rank', {mode: 'pct', other: 1}));
  await assertFails(write(as.admin, set + '/rank', {min: 3}));
  await assertFails(write(as.alex, set + '/rank', {mode: 'total'}));
  await assertSucceeds(write(as.admin, set + '/start/Sam', '2026-2-5'));            // the week a player joined
  await assertSucceeds(write(as.admin, set + '/start/Sam', '2026-2-12'));
  await assertFails(write(as.admin, set + '/start/Sam', 'Week 5'));
  await assertFails(write(as.admin, set + '/start/Sam', '2026-1-2'));               // not a preseason week
  await assertFails(write(as.alex, set + '/start/Alex', '2026-2-1'));
  await assertSucceeds(as.admin.ref(set + '/start/Sam').remove());
  await assertSucceeds(read(as.alex, set));
});

test('celebrations: the administrator switches each one on or off', async () => {
  const set = 'leagues/family/settings';
  await assertSucceeds(write(as.admin, set + '/fx', {allset: true, won: false, perfect: true, champ: false, season: true}));
  await assertSucceeds(write(as.admin, set + '/fx/won', true));
  await assertFails(write(as.admin, set + '/fx', {allset: 'yes'}));
  await assertFails(write(as.admin, set + '/fx', {confetti: true}));
  await assertFails(write(as.alex, set + '/fx/won', false));
  await assertSucceeds(read(as.alex, set + '/fx'));
});

test('competition extras: the administrator switches each one on or off', async () => {
  const set = 'leagues/family/settings';
  await assertSucceeds(write(as.admin, set + '/extras', {crown: true, race: false, autosave: true}));
  await assertSucceeds(write(as.admin, set + '/extras/hot', false));
  await assertFails(write(as.admin, set + '/extras/hot', 'no'));
  await assertFails(write(as.admin, set + '/extras/Bad-Key', true));
  await assertFails(write(as.alex, set + '/extras/crown', false));
  await assertSucceeds(read(as.alex, set + '/extras'));
});

test('inactive players: set aside by the administrator, and they can\'t pick until they\'re back', async () => {
  const set = 'leagues/family/settings';
  await assertFails(write(as.sam, set + '/inactive/Sam', true));
  await assertFails(write(as.admin, set + '/inactive/Sam', false));
  await assertSucceeds(write(as.admin, set + '/inactive/Sam', true));
  await assertFails(write(as.sam, `leagues/family/picks/${W}/Sam/3`, 'MIA'));
  await assertSucceeds(read(as.sam, 'leagues/family/profiles'));                    // they can still open the league
  await assertSucceeds(as.admin.ref(set + '/inactive/Sam').remove());
  await assertSucceeds(write(as.sam, `leagues/family/picks/${W}/Sam/3`, 'MIA'));
  await assertSucceeds(read(as.alex, set));
});

test('team names: the administrator keeps naming profiles, the league reads them', async () => {
  const lg = 'leagues/family';
  await assertSucceeds(write(as.admin, lg + '/names/p1', {name: 'Funny names', at: 1, teams: {DET: 'Detroit Tigers', NE: ''}}));
  await assertSucceeds(write(as.admin, lg + '/names/p1/teams/KC', 'Kansas City Kittens'));
  await assertSucceeds(as.admin.ref(lg + '/names/p1/teams/KC').remove());
  await assertFails(write(as.admin, lg + '/names/p1/teams/detroit', 'x'));                   // a team abbreviation, in capitals
  await assertFails(write(as.admin, lg + '/names/p2', {teams: {DET: 'x'}}));                   // a profile has a name
  await assertFails(write(as.admin, lg + '/names/P-2', {name: 'x'}));
  await assertFails(write(as.admin, lg + '/names/p1/color', 'red'));
  await assertFails(write(as.alex, lg + '/names/p1/teams/DET', 'Detroit Bears'));            // players can't edit them
  await assertSucceeds(read(as.alex, lg + '/names'));
  await assertFails(read(as.eve, lg + '/names'));
  await assertSucceeds(write(as.admin, lg + '/settings/names', {on: true, def: 'p1', force: ''}));
  await assertFails(write(as.admin, lg + '/settings/names', {on: 'yes'}));
  await assertFails(write(as.admin, lg + '/settings/names', {on: true, other: 1}));
  await assertFails(write(as.alex, lg + '/settings/names/force', 'p1'));
  await assertSucceeds(as.admin.ref(lg + '/names/p1').remove());
});

test('emails: your own only; the administrator and the mailer read all', async () => {
  await assertSucceeds(read(as.alex, 'emails/alex'));
  await assertFails(read(as.alex, 'emails/sam'));
  await assertFails(read(as.alex, 'emails'));
  await assertSucceeds(write(as.alex, 'emails/alex', 'new@example.com'));
  await assertFails(write(as.alex, 'emails/alex', 'not an email'));
  await assertFails(write(as.alex, 'emails/sam', 'x@example.com'));
  await assertSucceeds(read(as.mailer, 'emails'));
});

test('access tags, kickoff times and the activity log', async () => {
  await assertSucceeds(read(as.alex, 'access/alex'));
  await assertFails(read(as.alex, 'access/sam'));
  await assertFails(write(as.alex, 'access/alex/leagues/other', true));
  await assertSucceeds(write(as.admin, 'access/kim/leagues/family', true));
  await assertSucceeds(write(as.mailer, `kickoffs/${W}/3`, future));
  await assertFails(write(as.alex, `kickoffs/${W}/1`, future));
  await assertSucceeds(as.admin.ref('log').push({t: 1, who: 'dakota', what: 'test'}));
  await assertFails(as.alex.ref('log').push({t: 1, who: 'alex', what: 'test'}));
});

test('CFP brackets stay private until the lock, and only you edit yours', async () => {
  await assertSucceeds(read(as.sam, 'cfp/2026/brackets/family/Sam'));
  await assertFails(read(as.alex, 'cfp/2026/brackets/family/Sam'));
  await assertFails(read(as.alex, 'cfp/2026/brackets/family'));
  await assertSucceeds(write(as.alex, 'cfp/2026/brackets/family/Alex', {p: {r1: '109'}, t: 2}));
  await assertFails(write(as.alex, 'cfp/2026/brackets/family/Sam', {p: {r1: '109'}, t: 2}));
  await assertFails(write(as.alex, 'cfp/2026/lock', past));
});

test('your own notification choices, with known keys only', async () => {
  await assertSucceeds(write(as.alex, 'prefs/alex', {resultsEmail: false, gamePush: true}));
  await assertFails(write(as.alex, 'prefs/alex', {somethingElse: true}));
  await assertFails(write(as.alex, 'prefs/sam', {resultsEmail: false}));
});

test('backups: the mailer adds a copy but never changes one, only administrators read them, old ones can go', async () => {
  const TS = {'.sv': 'timestamp'}, copy = {t: TS, data: {leagues: {family: {profiles: {Alex: true}}}}}, entry = {t: TS, by: 'auto', size: 10, leagues: {}};
  await assertSucceeds(write(as.mailer, 'backups/2026-12-05T09:15:03Z', copy));
  await assertSucceeds(write(as.mailer, 'backupIndex/2026-12-05T09:15:03Z', entry));
  await assertFails(write(as.mailer, 'backups/2026-12-05T09:15:03Z', copy));                  // no overwriting a copy
  await assertFails(as.mailer.ref('backups/2026-12-05T09:15:03Z').remove());                // nor deleting a new one
  await assertFails(write(as.mailer, 'backups/2026-12-05T09:16:00Z', {t: 1, data: {}}));    // the time is the database's own
  await assertFails(write(as.admin, 'backups/2026-12-05T09:17:00Z', copy));                 // the server saves copies
  await assertFails(write(as.alex, 'backups/2026-12-05T09:18:00Z', copy));
  await assertSucceeds(read(as.admin, 'backups/2026-12-05T09:15:03Z'));
  await assertSucceeds(read(as.admin, 'backupIndex'));
  await assertSucceeds(read(as.mailer, 'backupIndex'));
  await assertFails(read(as.mailer, 'backups'));
  await assertFails(read(as.alex, 'backups/2026-12-05T09:15:03Z'));
  await assertFails(read(as.alex, 'backupIndex'));
  await env.withSecurityRulesDisabled(ctx => ctx.database().ref('backups/2026-10-01T09:00:00Z').set({t: Date.now() - 40 * 86400e3, data: {}}));
  await assertSucceeds(as.mailer.ref('backups/2026-10-01T09:00:00Z').remove());            // over 30 days old
});

test('the scheduled job can read everything a backup holds, as the mailer', async () => {
  const q = db => async (method, path, body) => {                 // lib/pickem.mjs database(), through the SDK
    const ref = db.ref(path.replace(/^\//, ''));
    if (method === 'GET') return (await ref.get()).val();
    return method === 'DELETE' ? ref.remove() : ref.set(body);
  };
  const t = Date.parse('2026-12-06T09:05:00Z');
  const made = await dailyBackup(q(as.mailer), {seasons: [2025, 2026], now: t, force: true});
  assert.ok(made, 'a copy was made');
  const copy = (await read(as.admin, 'backups/' + made.id)).val();
  assert.deepEqual(Object.keys(copy.data.leagues).sort(), ['family', 'other']);
  assert.deepEqual(copy.data.cfp[2026].brackets.family.Sam.p, {r1: '108'});
  assert.equal((await read(as.admin, 'backupIndex/' + made.id)).val().leagues.family.players, Object.keys(copy.data.leagues.family.profiles).length);
  assert.deepEqual(expired((await read(as.mailer, 'backupIndex')).val(), Date.now()), []);
});

test('idempotency keys: the mailer adds a key once and finishes it; only a failed or day-old key can go', async () => {
  const k = 'once/k-0123456789abcdef', stamp = {'.sv': 'timestamp'};
  await assertSucceeds(write(as.mailer, k, {t: stamp, state: 'running'}));
  await assertFails(write(as.mailer, k, {t: stamp, state: 'running'}));             // a second copy of the request can't start
  await assertSucceeds(as.mailer.ref(k).update({state: 'done', result: {emails: 2}}));
  await assertFails(as.mailer.ref(k).update({state: 'running'}));                   // done stays done
  await assertFails(as.mailer.ref(k).remove());                                      // and stays for a day
  await assertFails(write(as.mailer, 'once/k-1111111111111111', {t: 5, state: 'running'}));      // the time is the database's
  await assertFails(write(as.mailer, 'once/short', {t: stamp, state: 'running'}));
  await assertFails(write(as.admin, 'once/k-2222222222222222', {t: stamp, state: 'running'}));   // only the server
  await assertFails(write(as.alex, 'once/k-2222222222222222', {t: stamp, state: 'running'}));
  await assertFails(read(as.alex, 'once')); await assertFails(read(as.admin, 'once'));
  await assertSucceeds(read(as.mailer, 'once'));
  await assertSucceeds(write(as.mailer, 'once/k-3333333333333333', {t: stamp, state: 'running'}));
  await assertSucceeds(as.mailer.ref('once/k-3333333333333333').remove());          // it failed: free the key
  await env.withSecurityRulesDisabled(ctx => ctx.database().ref('once/k-4444444444444444').set({t: Date.now() - 2 * 86400e3, state: 'done'}));
  await assertSucceeds(as.mailer.ref('once/k-4444444444444444').remove());
});

test('once() through the real rules: the same key twice does the work once', async () => {
  const q = async (method, path, body) => {                       // lib/pickem.mjs database(), through the SDK
    const ref = as.mailer.ref(path.replace(/^\//, ''));
    try {
      if (method === 'GET') return (await ref.get()).val();
      if (method === 'PATCH') return await ref.update(body);
      return await (method === 'DELETE' ? ref.remove() : ref.set(body));
    } catch (e) { throw /PERMISSION_DENIED/i.test(e.message) ? new Error(`database ${method} ${path}: HTTP 401`) : e; }
  };
  let runs = 0;
  const send = async () => { runs++; return {emails: 4, phones: 1}; };
  assert.deepEqual(await once(q, 'k-real-rules-000001', send), {emails: 4, phones: 1});
  assert.deepEqual(await once(q, 'k-real-rules-000001', send), {emails: 4, phones: 1, repeat: true});
  assert.equal(runs, 1);
});
