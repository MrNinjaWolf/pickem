// Screenshots of every page of the app, against a made-up league and real ESPN games, plus a few checks:
// - no page scrolls sideways (at 320-430 px wide),
// - a player named like an HTML tag stays text (nothing gets injected),
// - no errors in the browser console,
// - accessibility: axe-core's WCAG 2 A and AA checks on each page, at the iPhone 13 size (needs axe-core, installed
//   without saving: npm install --no-save axe-core; without it this check is skipped with a note).
//
// Needs Playwright with Chromium (not a dependency of the site):  npm install --no-save playwright && npx playwright install chromium
// Run:  npm run shots              (iPhone 13 size)        npm run shots -- --all     (iPhone SE, 13, Pro Max and a computer)
//       npm run shots -- --reduce  (with Reduce Motion)    npm run shots -- --only picks,admin
//       npm run shots -- --settings (every Settings page)  npm run shots -- --slow    (ESPN answers slowly: the placeholders)
//       npm run shots -- --big     (larger text, like iPhone's Larger Text setting)
//       npm run shots -- --light   (Settings > Appearance > Light; the pictures are named light-...)
//       npm run shots -- --record  (also saves ESPN's answers in tests/visual/espn/, with the time they were saved)
//       npm run shots -- --replay  (ESPN's saved answers instead of ESPN, and the clock set to when they were saved:
//                                   the same games every time, no internet needed; team logos are plain circles.
//                                   The GitHub workflow runs it this way.)
// The pictures go in tests/visual/out/ (not saved in git).
import {createRequire} from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

const req = createRequire(import.meta.url);
const {chromium, devices} = req('playwright');
let AXE = '';
try { AXE = fs.readFileSync(req.resolve('axe-core/axe.min.js'), 'utf8'); } catch (e) { console.log('axe-core is not installed: the accessibility checks are skipped (npm install --no-save axe-core).'); }
const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(HERE, '../../phone-app');
const OUT = path.join(HERE, 'out');
const args = process.argv.slice(2);
const ALL = args.includes('--all'), REDUCE = args.includes('--reduce'), SETTINGS = args.includes('--settings'), SLOW = args.includes('--slow'), BIG = args.includes('--big'), LIGHT = args.includes('--light');
const RECORD = args.includes('--record'), REPLAY = args.includes('--replay');
const ONLY = (args[args.indexOf('--only') + 1] || '').split(',').filter(x => args.includes('--only') && x);
const SIZES = ALL ? [['se', devices['iPhone SE']], ['13', devices['iPhone 13']], ['max', devices['iPhone 15 Pro Max'] || devices['iPhone 14 Pro Max']],
  ['wide', {...devices['Desktop Chrome'], viewport: {width: 1280, height: 800}}]] : [['13', devices['iPhone 13']]];

// ---- the app's own files, served the way Netlify would
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.json': 'application/json'};
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(APP, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
  fs.readFile(file, (err, buf) => {
    if (err) { fs.readFile(path.join(APP, '404.html'), (e2, b404) => { res.writeHead(404, {'content-type': 'text/html'}); res.end(b404 || 'Not found'); }); return; }
    res.writeHead(200, {'content-type': TYPES[path.extname(file)] || 'application/octet-stream'}); res.end(buf);
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;

// ---- ESPN: live, or the answers saved by --record (tests/visual/espn/<hash of the address>.json.gz)
const FIX = path.join(HERE, 'espn');
const fixFile = url => path.join(FIX, crypto.createHash('sha1').update(url).digest('hex').slice(0, 16) + '.json.gz');
const LOGO = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" fill="#8a94a6"/></svg>');
/** One answer from ESPN: {status, type, body}. Replaying, a saved one (or 404); recording, the live one is saved too. */
async function espn(url) {
  const api = new URL(url).hostname === 'site.api.espn.com';
  if (REPLAY) {
    if (!api) return {status: 200, type: 'image/svg+xml', body: LOGO};          // logos: a plain circle
    try { return {status: 200, type: 'application/json', body: zlib.gunzipSync(fs.readFileSync(fixFile(url)))}; }
    catch (e) { return {status: 404, type: 'application/json', body: Buffer.from('{}')}; }
  }
  const r = await fetch(url), body = Buffer.from(await r.arrayBuffer()), type = r.headers.get('content-type') || 'application/octet-stream';
  if (RECORD && api && r.ok) { fs.mkdirSync(FIX, {recursive: true}); fs.writeFileSync(fixFile(url), zlib.gzipSync(body, {level: 9})); }
  return {status: r.status, type, body};
}
const espnJson = async url => JSON.parse((await espn(url)).body.toString('utf8'));
const CLOCK = path.join(FIX, 'clock.json');
if (RECORD) { fs.mkdirSync(FIX, {recursive: true}); fs.writeFileSync(CLOCK, JSON.stringify({savedAt: new Date().toISOString()}) + '\n'); }
const FIXED_TIME = REPLAY ? Date.parse(JSON.parse(fs.readFileSync(CLOCK, 'utf8')).savedAt) : 0;

// ---- a made-up league: real games from ESPN, picks for eight players (one of them named like an HTML tag)
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard';
const DB = 'https://demo-pickem.firebaseio.com', LG = 'Sunday Crew';
const XSS = '<img src=x onerror=window.__xss=1>';
const PLAYERS = ['dakota', 'jordan', 'sam', 'riley', 'casey', 'morgan', 'taylor', XSS];
const SKILL = {dakota: .66, jordan: .7, sam: .6, riley: .62, casey: .55, morgan: .64, taylor: .58, [XSS]: .6};
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const cur = await espnJson(ESPN);
const YEAR = cur.season.year, NOW = cur.season.type === 2 ? cur.week.number : 18;
const weeks = {};
for (let w = 1; w <= Math.min(18, NOW + 1); w++) {
  const j = await espnJson(`${ESPN}?limit=100&dates=${YEAR}&seasontype=2&week=${w}`);
  weeks[w] = (j.events || []).map(e => {
    const c = e.competitions[0], h = c.competitors.find(x => x.homeAway === 'home'), a = c.competitors.find(x => x.homeAway === 'away');
    return {id: e.id, state: e.status.type.state, home: h.team.abbreviation, away: a.team.abbreviation, hw: h.winner, aw: a.winner};
  });
}
const picks = {};
for (const w of Object.keys(weeks).map(Number)) {
  const key = `${YEAR}-2-${w}`; picks[key] = {};
  for (const p of PLAYERS) {
    if (p === 'casey' && w < 4) continue;                              // joined late
    if (w > NOW && (p === 'dakota' || rnd() < .5)) continue;          // next week: you haven't picked yet
    const m = picks[key][p] = {};
    for (const g of weeks[w]) {
      if (w === NOW && p === 'dakota' && g.state === 'pre') continue;   // this week: a game still to pick
      const right = g.hw ? g.home : g.aw ? g.away : (rnd() < .5 ? g.home : g.away);
      m[g.id] = rnd() < SKILL[p] ? right : (right === g.home ? g.away : g.home);
    }
  }
}
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = b64({alg: 'none'}) + '.' + b64({admin: true, email: 'dakota@pickem.app', exp: 4102444800}) + '.x';
const settings = {};
const reply = (route, body) => route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});

const writes = [];                                          // what the app saved: "PUT /settings/notify", ...
async function fake(route) {
  const req = route.request(), u = new URL(req.url());
  if (u.hostname.endsWith('firebaseio.com') && req.method() !== 'GET') writes.push(`${req.method()} ${decodeURIComponent(u.pathname.replace(/\.json$/, ''))}`);
  if (u.origin === BASE && u.pathname === '/api/config') return reply(route, {databaseUrl: DB, apiKey: 'demo', vapidPublicKey: '', admin: 'dakota'});
  if (u.origin === BASE && u.pathname.startsWith('/api/')) return reply(route, {});
  if (u.hostname === 'identitytoolkit.googleapis.com') return reply(route, {idToken: jwt, refreshToken: 'r', expiresIn: '3600'});
  if (u.hostname === 'securetoken.googleapis.com') return reply(route, {id_token: jwt, refresh_token: 'r', expires_in: '3600'});
  if (u.hostname.endsWith('firebaseio.com')) {
    if ((req.headers().accept || '').includes('event-stream')) return route.abort();
    if (req.method() !== 'GET') return reply(route, null);
    const p = decodeURIComponent(u.pathname.replace(/\.json$/, ''));
    const map = {'/access/dakota/leagues': {[LG]: true}, [`/leagues/${LG}/profiles`]: Object.fromEntries(PLAYERS.map(x => [x, true])),
      [`/leagues/${LG}/picks`]: picks, [`/leagues/${LG}/settings`]: settings, '/settings/cfp': {on: true}, '/emails/dakota': 'dakota@example.com',
      '/emails': {dakota: 'dakota@example.com'}};
    return reply(route, map[p] ?? null);
  }
  if (/(^|\.)espn(cdn)?\.com$/.test(u.hostname)) {          // through Node, so it works wherever Node can reach ESPN
    if (SLOW && /scoreboard|summary/.test(u.pathname)) await new Promise(r => setTimeout(r, 6000));
    try {
      const r = await espn(u.href);
      return route.fulfill({status: r.status, body: r.body, headers: {'content-type': r.type, 'access-control-allow-origin': '*'}});
    } catch (e) { return route.abort(); }
  }
  return route.continue();
}

// ---- the pages
const problems = [];
fs.mkdirSync(OUT, {recursive: true});
const browser = await chromium.launch();
for (const [size, device] of SIZES) {
  const ctx = await browser.newContext({...device, deviceScaleFactor: 1, timezoneId: 'America/Chicago', reducedMotion: REDUCE ? 'reduce' : 'no-preference'});
  if (REPLAY) await ctx.clock.install({time: FIXED_TIME});    // the time the answers were saved, so the same games are live
  if (LIGHT) await ctx.addInitScript(() => { if (!localStorage.getItem('nflpickem.theme')) localStorage.setItem('nflpickem.theme', '"light"'); });
  if (BIG) await ctx.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '137.5%'; }));
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED|EventSource/.test(m.text())) problems.push(`[${size}] console: ${m.text()}`); });
  page.on('pageerror', e => problems.push(`[${size}] page error: ${e.message}`));
  await page.route('**/*', fake);
  const want = name => !ONLY.length || ONLY.some(o => name.includes(o));
  const settle = () => page.waitForTimeout(1600);
  async function check(name, {full = false} = {}) {
    await settle();
    const r = await page.evaluate(() => ({w: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, vw: innerWidth,
      xss: !!window.__xss || !!document.querySelector('img[src="x"]')}));
    // a page wider than the screen scrolls sideways, or (on a phone) makes the browser zoom out to fit it
    if (r.w > r.cw || r.vw > r.cw + 1) problems.push(`[${size}] ${name}: the page is wider than the screen (${Math.max(r.w, r.vw)}px in ${r.cw}px)`);
    if (r.xss) problems.push(`[${size}] ${name}: a player's name was read as HTML`);
    if (AXE && size === '13') {                               // accessibility, once per page (the sizes share their markup)
      if (!await page.evaluate(() => !!window.axe)) await page.evaluate(AXE);
      const found = await page.evaluate(async () => (await window.axe.run(document, {runOnly: {type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']},
        resultTypes: ['violations']})).violations.map(v => ({id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 3).map(n => n.target.join(' '))})));
      for (const v of found) problems.push(`[${size}${LIGHT ? ' light' : ''}] ${name}: ${v.id} (${v.impact}): ${v.help}: ${v.nodes.join(' | ')}`);
    }
    if (want(name)) await page.screenshot({path: path.join(OUT, `${LIGHT ? 'light-' : ''}${size}-${name}.png`), fullPage: full});
  }
  const tap = async sel => { const l = page.locator(sel).first(); if (await l.isVisible().catch(() => false)) { await l.click(); return true; } return false; };
  const expect = (ok, what) => { if (!ok) problems.push(`[${size}] ${what}`); };
  const saved = re => writes.some(w => re.test(w));

  await page.goto(BASE + '/');
  await page.waitForSelector('#lguser', {state: 'visible'});
  await check('01-login');
  await page.fill('#lguser', 'dakota'); await page.fill('#lgpass', 'password'); await page.click('#lgbtn');
  await page.waitForSelector('#app:not(.hide)', {timeout: 20000});
  if (SLOW) {                                                 // the placeholders, while ESPN is slow
    await page.evaluate(() => localStorage.setItem('nflpickem.seen.howto.dakota', '1'));
    await page.waitForTimeout(400); await page.screenshot({path: path.join(OUT, `${LIGHT ? 'light-' : ''}${size}-slow-picks.png`)});
    await page.click('#t-live'); await page.waitForTimeout(400); await page.screenshot({path: path.join(OUT, `${LIGHT ? 'light-' : ''}${size}-slow-live.png`)});
    await ctx.close(); continue;
  }
  await page.waitForTimeout(3500);
  await check('02-welcome');
  await tap('[data-howto]'); await page.waitForTimeout(1200);
  await check('02-picks');
  await check('02-picks-full', {full: true});
  await tap('#wknext'); await page.waitForTimeout(2500);
  await check('03-picks-next');
  await check('03-picks-next-full', {full: true});
  // a pick in One at a time: it's saved, and the next game comes up
  const twoCol = await page.locator('html.duo').count() > 0;
  const where = () => page.locator(twoCol ? '.drow.on' : '.wzhead.wznav b').first().textContent().catch(() => '');
  const before = await where();
  expect(await tap('.wzteams .wzteam'), 'One at a time: no team to pick');
  await page.waitForTimeout(1400);
  expect(saved(/^PUT \/leagues\/.+\/picks\//), 'One at a time: the pick was not saved');
  const after = await where();
  expect(before !== after || /all set/i.test(await page.locator('#allset').textContent()), `One at a time: still on ${before} after picking`);
  await check('03-picked');
  await tap('[data-view=all]');
  await check('04-picks-all-full', {full: true});
  // a pick in All games, then a game's matchup from the middle of its row (one-column layout; two columns has its own list)
  const n0 = writes.length;
  if (!twoCol) {
  await page.locator('#games .card .team:not(.sel)').first().click().catch(() => {});
  await page.waitForTimeout(600);
  expect(writes.length > n0, 'All games: tapping a team did not save a pick');
  expect(await tap('#games button.mid'), 'All games: no matchup button');
  await page.waitForTimeout(800);
  expect(await page.locator('#sheet:not(.hide)').count() === 1, 'All games: the matchup sheet did not open');
  await check('04-matchup');
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  }
  await tap('#wkprev'); await page.waitForTimeout(1500);
  await tap('#t-score'); await check('05-scorecard');
  await tap('#t-stand'); await page.waitForTimeout(4000); await check('06-standings'); await check('06-standings-full', {full: true});
  await tap('#sttable [data-cmp]'); await check('06-compare');
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  await tap('#stnote [data-help]'); await check('06-help');
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  await tap('#t-live'); await check('07-live');
  await tap('#livebox [data-live]'); await check('07-live-game');
  await tap('#livebox [data-back]'); await page.waitForTimeout(400);
  await tap('#t-picks'); await page.waitForTimeout(800);
  await tap('#wkmid'); await check('08-weeks-sheet');
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  await tap('#acctbtn'); await check('09-profile'); await check('09-profile-full', {full: true});
  await tap('[data-open=account]'); await check('09-account');
  await tap('[data-setback]'); await page.waitForTimeout(400);
  await tap('[data-open=players]'); await check('10-admin-players');
  await tap('[data-pmenu]'); await check('10-admin-player-menu');
  await tap('[data-pact=ap]'); await check('10-admin-picks');
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  await tap('[data-setback]'); await page.waitForTimeout(400);
  await tap('[data-open=sending]'); await check('10-admin-sending-full', {full: true});
  await page.locator('#ns-gamePush').evaluate(i => { i.click(); });
  await page.waitForTimeout(1200);
  expect(saved(/^PUT \/settings\/notify$/), 'Emails & notifications: a change did not save itself');
  await tap('[data-setback]'); await page.waitForTimeout(400);
  await tap('[data-open=ranking]'); await check('10-admin-ranking');
  if (SETTINGS) for (const pg of ['add', 'emails', 'privacy', 'names', 'competition', 'celebrations', 'cfp', 'rules', 'backups', 'archive', 'leagues', 'activity', 'notify', 'account', 'appearance']) {
    await tap('[data-setback]'); await page.waitForTimeout(300);
    await tap(`[data-open=${pg}]`); await check(`14-set-${pg}`, {full: true});
  }
  await tap('#m-cfp'); await page.waitForTimeout(3000); await check('11-cfp');
  await tap('#c-br'); await page.waitForTimeout(2000); await check('12-cfp-bracket');
  await tap('#c-live'); await page.waitForTimeout(2000); await check('12-cfp-live');
  await tap('#c-lb'); await page.waitForTimeout(1000); await check('12-cfp-standings');
  // the mark: back to this week's picks from anywhere
  await tap('#brandbtn'); await page.waitForTimeout(1200);
  expect(await page.locator('#picks:not(.hide)').count() === 1 && await page.locator('#m-nfl.on').count() === 1, 'The mark did not go back to Picks');
  await page.goto(BASE + '/no-such-page'); await check('13-404');
  await ctx.close();
}
await browser.close();
server.close();
console.log(`Screenshots in ${path.relative(process.cwd(), OUT)}/`);
if (problems.length) { console.log('\nProblems:\n' + [...new Set(problems)].map(p => '- ' + p).join('\n')); process.exitCode = 1; }
else console.log('No problems found.');
