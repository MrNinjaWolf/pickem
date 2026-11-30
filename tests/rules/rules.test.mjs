// The database security rules (database.rules.json), checked against Firebase's database emulator.
// Run with: npm run test:rules (needs Java and, installed without saving: firebase-tools, @firebase/rules-unit-testing
// and firebase; the GitHub workflow in .github/workflows/tests.yml does this).
import {test, before, after} from 'node:test';
import fs from 'node:fs';
import {initializeTestEnvironment, assertSucceeds, assertFails} from '@firebase/rules-unit-testing';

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
