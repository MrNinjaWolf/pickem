// Shared code for the reminder emails. It reads Firebase as the read-only "mailer" login,
// reads the schedule from ESPN, and sends through Gmail.
//
// Netlify environment variables (Site configuration > Environment variables):
//   PICKEM_DB_URL           Firebase Realtime Database URL
//   PICKEM_API_KEY          Firebase Web API key
//   PICKEM_MAILER_PASSWORD  password of the mailer@pickem.app login
//   GMAIL_USER              the Gmail address emails are sent from
//   GMAIL_APP_PASSWORD      a Gmail app password for that address
import nodemailer from 'nodemailer';
import {vapidKeys, pushTo} from './push.mjs';
import {removeAll} from './batch.mjs';
import crypto from 'node:crypto';
import {bracketFrom, leaderboard, cfpSeason, ORDER, ROUND_NAMES, SCORING} from '../../../phone-app/cfp-core.js';
import {ESPN_NFL, periodsFrom, periodOrder as order, parseGame, winner, computeStandings, weekOrder, readRanking, ranks, fmtScore, rankBy, weekWinners,
  weekPlaces, weekAwards, extraOn, inactiveIn} from '../../../phone-app/pickem-core.js';
export {periodsFrom};

const E = k => (process.env[k] || '').trim();
export const DOMAIN = '@pickem.app', MAILER = 'mailer';
/** The first administrator: PICKEM_ADMIN in Netlify (dakota unless set). Installing the database rules marks this
 *  login as an administrator; after that the mark on a login is what counts (the rules check it). */
export const ADMIN = (E('PICKEM_ADMIN') || 'dakota').toLowerCase();
const DB_REQUIRED = ['PICKEM_DB_URL', 'PICKEM_API_KEY', 'PICKEM_MAILER_PASSWORD'];
const REQUIRED = [...DB_REQUIRED, 'GMAIL_USER', 'GMAIL_APP_PASSWORD'];
/** Settings missing for emails and notifications. */
export const missingSettings = () => REQUIRED.filter(k => !E(k));
/** Settings missing for the database work alone (kickoff times, hidden picks), which doesn't need Gmail. */
export const missingDbSettings = () => DB_REQUIRED.filter(k => !E(k));

// Overrides used only by tests: ESPN_BASE, ESPN_CFB_BASE, PICKEM_AUTH_BASE, PICKEM_DB_NS, SMTP_HOST, SMTP_PORT, PICKEM_NOW.
// They only take effect when they point at this machine (the emulator and fake servers the tests start), so one left
// in Netlify's settings by mistake can never change what the live site talks to.
const isLocal = v => /^(https?:\/\/)?(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(v);
export const testOnly = k => isLocal(E(k)) ? E(k) : '';
const ESPN = () => testOnly('ESPN_BASE') || ESPN_NFL;
const CFB = () => testOnly('ESPN_CFB_BASE') || 'https://site.api.espn.com/apis/site/v2/sports/football/college-football';
const AUTH = () => testOnly('PICKEM_AUTH_BASE') || 'https://identitytoolkit.googleapis.com';
const testing = () => !!(testOnly('ESPN_BASE') || testOnly('PICKEM_AUTH_BASE') || testOnly('SMTP_HOST'));
const now = () => E('PICKEM_NOW') && testing() ? Date.parse(E('PICKEM_NOW')) : Date.now();
export const appUrl = () => E('APP_URL') || E('URL') || 'https://dak-nfl.netlify.app';

// ---------------------------------------------------------------- calls to other services
/** How long each outside service gets before a call gives up, in ms. Netlify stops an ordinary function after 10
 *  seconds, so one slow service fails that call with a clear message instead of the whole request hanging; the
 *  scheduled job skips what failed and tries again on its next run, 15 minutes later. */
export const TIMEOUT = {firebase: 8000, espn: 8000, mail: 15000};      // push: lib/push.mjs
/** fetch() that gives up after ms, saying which service didn't answer. */
export async function fetchWithin(url, opts, ms, what) {
  try { return await fetch(url, {...opts, signal: AbortSignal.timeout(ms)}); }
  catch (e) {
    if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw new Error(`${what} did not answer within ${ms / 1000} seconds`);
    throw e;
  }
}

// ---------------------------------------------------------------- Firebase
async function post(url, body) {
  const r = await fetchWithin(url, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)}, TIMEOUT.firebase, 'Firebase sign-in');
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j.error && j.error.message) || 'HTTP ' + r.status);
  return j;
}
let mailerToken = {token: '', exp: 0};               // reused while a function stays warm (a token lasts an hour)
export async function signInMailer() {
  if (mailerToken.token && Date.now() < mailerToken.exp) return mailerToken.token;
  const j = await post(`${AUTH()}/v1/accounts:signInWithPassword?key=${encodeURIComponent(E('PICKEM_API_KEY'))}`,
    {email: MAILER + DOMAIN, password: E('PICKEM_MAILER_PASSWORD'), returnSecureToken: true});
  mailerToken = {token: j.idToken, exp: Date.now() + Math.max(0, (+j.expiresIn || 3600) - 600) * 1000};
  return j.idToken;
}
/** Which login an ID token belongs to (checked by Firebase, so it can't be faked). */
export async function whoIs(idToken) {
  const j = await post(`${AUTH()}/v1/accounts:lookup?key=${encodeURIComponent(E('PICKEM_API_KEY'))}`, {idToken});
  return ((j.users && j.users[0] && j.users[0].email) || '').toLowerCase();
}
/** The claims inside an ID token (only trusted after Firebase has accepted the token, as caller() does). */
export function tokenClaims(idToken) {
  try { return JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString('utf8')) || {}; } catch (e) { return {}; }
}
/** Who sent a request: {user, admin}. user is '' for an invalid or expired token. admin: the login carries the
 *  administrator mark, or it is the first administrator (PICKEM_ADMIN), who may not have the mark yet. */
export async function caller(idToken) {
  let email = '';
  try { email = idToken ? await whoIs(idToken) : ''; } catch (e) { /* invalid or expired */ }
  if (!email.endsWith(DOMAIN)) return {user: '', admin: false};
  const user = email.slice(0, -DOMAIN.length);
  return {user, admin: user !== MAILER && (tokenClaims(idToken).admin === true || user === ADMIN)};
}
/** Database access signed with a login's ID token: q(method, path, body, params), params being REST query options
 *  such as {shallow: true} or {orderBy: '"$key"', startAt: '"2026-"'}. */
export function database(token) {
  const base = E('PICKEM_DB_URL').replace(/\/+$/, ''), ns = E('PICKEM_DB_NS');
  return async (method, path, body, params) => {
    const qs = new URLSearchParams({...(params || {}), auth: token, ...(ns ? {ns} : {})});
    const r = await fetchWithin(`${base}${path}.json?${qs}`, {
      method, headers: body === undefined ? {} : {'content-type': 'application/json'}, body: body === undefined ? undefined : JSON.stringify(body)}, TIMEOUT.firebase, 'The database');
    if (!r.ok) throw new Error(`database ${method} ${path}: HTTP ${r.status}`);
    return r.json();
  };
}

// ---------------------------------------------------------------- ESPN
async function espn(query) {
  const r = await fetchWithin(`${ESPN()}/scoreboard?limit=100${query}`, {}, TIMEOUT.espn, 'ESPN');
  if (!r.ok) throw new Error('ESPN HTTP ' + r.status);
  return r.json();
}
async function loadWeek(season, list, i) {
  const p = list[i];
  const j = await espn(`&dates=${season}&seasontype=${p.type}&week=${p.week}`);
  return {i, label: p.label, pre: !!p.pre, key: `${season}-${p.type}-${p.week}`, games: (j.events || []).map(parseGame)};
}
/** One week's games ('2026-2-13'), from ESPN. Weeks whose games are all final are kept while the function stays warm
 *  (they can't change), so the widget's season standings don't ask ESPN for every week each time. */
const finalWeeks = new Map();
export async function weekGames(key) {
  if (finalWeeks.has(key)) return finalWeeks.get(key);
  const [yr, type, week] = key.split('-');
  const games = ((await espn(`&dates=${yr}&seasontype=${type}&week=${week}`)).events || []).map(parseGame);
  if (games.length && games.every(g => g.state === 'post')) finalWeeks.set(key, games);
  return games;
}
/** The week ESPN calls current (marked cur: true), plus the weeks either side of it. During the Pro Bowl week that
 *  is the Super Bowl week; in the offseason there is none. */
export async function nearbyWeeks() {
  const j = await espn('');
  const season = (j.season && j.season.year) || new Date(now()).getFullYear();
  const st = j.season && j.season.type, type = (st && typeof st === 'object' ? st.type : st) || 2;
  if (type < 1 || type > 3) return [];                        // offseason: nothing to send
  const list = periodsFrom(((j.leagues || [])[0] || {}).calendar, season);
  const at = {type, week: (j.week && j.week.number) || 1};
  let i = list.findIndex(p => p.type === at.type && p.week === at.week);
  let cur;
  if (i >= 0) cur = {i, label: list[i].label, pre: !!list[i].pre, key: `${season}-${type}-${list[i].week}`, games: (j.events || []).map(parseGame)};
  else {                                                      // a week that isn't picked (the Pro Bowl): use the next one
    i = list.findIndex(p => order(p) > order(at));
    if (i < 0) return [];
    cur = await loadWeek(season, list, i);
  }
  const out = [];
  if (i > 0) out.push(await loadWeek(season, list, i - 1));
  out.push({...cur, cur: true});
  if (i < list.length - 1) out.push(await loadWeek(season, list, i + 1));
  return out;
}

// ---------------------------------------------------------------- email
/** The Gmail connection. pool: reuse a few connections for many emails (close() it when done). */
export function mailer({pool = false} = {}) {
  const many = {...(pool ? {pool: true, maxConnections: 3} : {}),        // and give up on a server that stops answering
    connectionTimeout: TIMEOUT.mail, greetingTimeout: TIMEOUT.mail, socketTimeout: TIMEOUT.mail * 2};
  if (testOnly('SMTP_HOST')) return nodemailer.createTransport({...many, host: testOnly('SMTP_HOST'), port: +E('SMTP_PORT') || 25, secure: false, ignoreTLS: true});
  return nodemailer.createTransport({...many, service: 'gmail', auth: {user: E('GMAIL_USER'), pass: E('GMAIL_APP_PASSWORD').replace(/\s+/g, '')}});
}
/** Runs fn for every item, a few at a time, so a run with many players finishes well inside Netlify's time limit. */
async function each(list, fn, limit = 4) {
  const items = [...list];
  let i = 0;
  await Promise.all(Array.from({length: Math.min(limit, items.length)}, async () => { while (i < items.length) await fn(items[i++]); }));
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const et = t => new Date(t).toLocaleString('en-US', {timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) + ' ET';
export function page(title, lines) {
  // The app's look: the mark and wordmark (no emoji), the dark page, a near-white button that reads at any size.
  const html = `<!doctype html><html><body style="margin:0;background:#060d1a;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#f1f5fc">
<div style="max-width:520px;margin:0 auto;padding:28px 20px">
<table role="presentation" cellpadding="0" cellspacing="0" style="margin-bottom:18px"><tr>
<td style="width:32px;height:32px;background:#e23532;border-radius:9px;text-align:center;vertical-align:middle"><img src="${esc(appUrl())}/icon-180.png" width="32" height="32" alt="" style="display:block;border-radius:9px"></td>
<td style="padding-left:10px;font-size:22px;font-weight:800;letter-spacing:-0.02em">Pick'Em</td></tr></table>
<div style="background:#0f1726;border-radius:20px;padding:22px">
<h1 style="margin:0 0 12px;font-size:20px;color:#f1f5fc">${esc(title)}</h1>
${lines.map(l => `<p style="margin:0 0 10px;font-size:15px;line-height:1.5;color:#c8d0dd">${l}</p>`).join('\n')}
<p style="margin:18px 0 0"><a href="${esc(appUrl())}" style="display:inline-block;background:#f1f5fc;color:#060d1a;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:14px">Open Pick'Em</a></p>
</div><p style="font-size:12px;color:#a7b2c5;margin-top:16px">You get these because the Pick'Em administrator added your email.</p></div></body></html>`;
  const text = `${title}\n\n${lines.map(l => l.replace(/<[^>]+>/g, '').replace(/&#39;/g, "'").replace(/&amp;/g, '&')).join('\n')}\n\n${appUrl()}`;
  return {html, text};
}
export async function send(transport, to, subject, title, lines, {fromName = "NFL Pick'Em", note = ''} = {}) {
  const {html, text} = page(title, note ? [...lines, `<i>From the administrator:</i> ${esc(note)}`] : lines);
  await transport.sendMail({from: `"${fromName}" <${E('GMAIL_USER') || 'pickem@localhost'}>`, to, subject, html, text});
}

// ---------------------------------------------------------------- what to send
/** Each login with an email, and the databases where it has access and a name on the player list. */
/** The leagues a login plays in, with their name there. A player the administrator set aside (inactive) in a league
 *  gets nothing for it: no results, reminders or game notifications. */
function leaguesOf(d, user) {
  const tagged = ((d.access[user] || {}).leagues) || {};
  return Object.keys(tagged).filter(lg => tagged[lg] === true && d.leagues[lg]).map(lg => {
    const name = Object.keys(d.leagues[lg].profiles || {}).find(n => n.toLowerCase() === user);
    return name && !inactiveIn(d.leagues[lg].settings).has(name) && {lg, name};
  }).filter(Boolean);
}
/** Each player's own choices (Profile page). Anything not switched off is on. The admin settings still apply on top. */
export const PREF_KEYS = ['resultsEmail', 'resultsPush', 'remindEmail', 'remindPush', 'gamePush', 'cfpEmail', 'cfpPush'];
export const wants = (d, user, key) => ((((d || {}).prefs || {})[user]) || {})[key] !== false;
function recipients(d) {
  const out = [];
  for (const [user, email] of Object.entries(d.emails || {})) {
    if (typeof email !== 'string' || !email.includes('@')) continue;
    const leagues = leaguesOf(d, user);
    if (leagues.length) out.push({user, email, leagues});
  }
  return out;
}
const picksOf = (d, lg, key, name) => ((((d.leagues[lg] || {}).picks || {})[key] || {})[name]) || {};

/** Season standings for one database (preseason doesn't count), ranked the way the league chose (pickem-core.js), like
 *  the app. Returns rows (the ranked players, each with p, c, l, d, score), their rank numbers, and the ranking. */
async function seasonTable(d, lg, season, weekGames) {
  const db = d.leagues[lg] || {}, all = db.picks || {}, weeks = Object.keys(all).filter(k => k.startsWith(season + '-') && k.split('-')[1] !== '1');
  weeks.sort((a, b) => weekOrder(a) - weekOrder(b));
  const byWeek = new Map(await Promise.all(weeks.map(async k => [k, await weekGames(k)])));
  const rk = readRanking(db.settings);
  const {st} = computeStandings(Object.keys(db.profiles || {}), weeks, k => byWeek.get(k), (n, k, id) => ((all[k] || {})[n] || {})[id], rk);
  const out = inactiveIn(db.settings), rows = st.filter(s => s.ranked && s.c + s.l && !out.has(s.p));   // players set aside are left off
  return {rows, rank: ranks(rows), rk};
}
const ordinal = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
const andList = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1);
const isSuperBowl = w => /super bowl/i.test(w.label || '');
/** The season's champion(s) once the Super Bowl is final: the top of the league's season standings. */
const champsFrom = t => ((t || {}).rows || []).filter((x, i) => t.rank[i] === 1).map(x => x.p);
/** "You went 9-5, 2nd this week. Jordan won with 11." for the results notification (the +/- tiebreaker included). */
export function weekLine(d, lg, name, w) {
  const names = Object.keys(d.leagues[lg].profiles || {}), rows = weekPlaces(w.key, w.games, names, (n, id) => picksOf(d, lg, w.key, n)[id]);
  const me = rows.find(r => r.p === name);
  if (!me) return null;
  const top = rows.filter(r => r.place === 1), others = top.filter(r => r.p !== name).map(r => r.p), tied = rows.filter(r => r.place === me.place).length > 1;
  if (me.place === 1) return others.length ? `You went ${me.c}-${me.l} and shared the week with ${andList(others)}.` : `You won the week, ${me.c}-${me.l}!`;
  return `You went ${me.c}-${me.l}, ${tied ? 'tied ' : ''}${ordinal(me.place)} this week. ${andList(top.map(r => r.p))} won with ${top[0].c}.`;
}
/** The week's awards for the results email (when the league shows them). */
function awardsLine(d, lg, w) {
  if (!extraOn(d.leagues[lg].settings, 'awards')) return '';
  const a = weekAwards(w.games, Object.keys(d.leagues[lg].profiles || {}), (n, id) => picksOf(d, lg, w.key, n)[id]), out = [];
  if (a.upset) out.push(`\u{1F3AF} Upset of the week: <b>${esc(andList(a.upset.names))}</b> ${a.upset.names.length === 1 ? 'alone ' : ''}picked ${esc(a.upset.team)}.`);
  if (a.ouch) out.push(`\u{1F62C} Ouch: ${a.ouch.wrong === a.ouch.of ? 'everyone' : `${a.ouch.wrong} of ${a.ouch.of}`} picked ${esc(a.ouch.team)}, who lost to ${esc(a.ouch.winner)}.`);
  return out.join(' ');
}
const fmtDiff = s => (s.d > 0 ? '+' : '') + s.d;
/** One player's place in the email: "Alex .641 (82 of 128)", "Alex 122 (82-46)" or, ranked by correct picks, "Alex 82-46 (+35)". */
const tableEntry = (x, rk) => rk.mode === 'pct' ? `${esc(x.p)} ${fmtScore(x, 'pct')} (${x.cnt} of ${x.of})`
  : rk.mode === 'total' ? `${esc(x.p)} ${x.c}-${x.l} (${fmtDiff(x)})` : `${esc(x.p)} ${x.score} (${x.c}-${x.l})`;

function doneEmail(d, r, w, next, tables = {}) {
  const lines = [], sb = isSuperBowl(w), season = w.key.split('-')[0];
  let crowned = null;
  for (const {lg, name} of r.leagues) {
    const champs = sb ? champsFrom(tables[lg]) : [];                 // the season is over: the champion comes first
    if (champs.length) {
      crowned = crowned || champs;
      const with_ = champs.filter(c => c !== name);
      lines.push(!champs.includes(name) ? `\u{1F3C6} <b>${esc(andList(champs))}</b> ${champs.length > 1 ? 'share the' : 'is the'} ${season} ${champs.length > 1 ? 'title' : 'champion'} in <b>${esc(lg)}</b>.`
        : with_.length ? `\u{1F3C6} <b>You and ${esc(andList(with_))} share the ${season} title</b> in <b>${esc(lg)}</b>!` : `\u{1F3C6} <b>You're the ${season} champion</b> in <b>${esc(lg)}</b>!`);
    }
    const tally = n => { let c = 0, l = 0; const p = picksOf(d, lg, w.key, n);
      for (const g of w.games) { if (!p[g.id]) continue; const win = winner(g); if (win === 'TIE') continue; if (p[g.id] === win) c++; else l++; } return {c, l}; };
    const me = tally(name), names = Object.keys(d.leagues[lg].profiles || {});
    const win = weekWinners(w.key, w.games, names, (n, id) => picksOf(d, lg, w.key, n)[id]);   // with the +/- tiebreaker (pickem-core.js)
    const tb = win.names.length < win.tied.length ? `, then ${fmtDiff({d: win.diff[win.names[0]]})} on the tiebreaker` : '';
    lines.push(`<b>${esc(lg)}</b>: you went <b>${me.c}-${me.l}</b>.${win.names.length ? ` Week winner: <b>${win.names.map(esc).join(', ')}</b> (${win.best} correct${tb}).` : ''}`);
    const aw = awardsLine(d, lg, w);
    if (aw) lines.push(aw);
    const {rows = [], rank = [], rk} = tables[lg] || {}, at = rows.findIndex(x => x.p === name);
    if (rows.length) lines.push(`Season standings by ${esc(rankBy(rk))}${at >= 0 ? ` \u2014 you're <b>${rank[at] === rank[at + 1] || rank[at] === rank[at - 1] ? 'tied ' : ''}${ordinal(rank[at])}</b> of ${rows.length}` : ''}: ` +
      rows.slice(0, 5).map((x, i) => `${rank[i]}. ${x.p === name ? '<b>' : ''}${tableEntry(x, rk)}${x.p === name ? '</b>' : ''}`).join(' \u2022 '));
  }
  if (next && next.games.length) {
    const first = Math.min(...next.games.map(g => Date.parse(g.date)));
    lines.push(`<b>${esc(next.label)}</b> picks are open now. The first game kicks off <b>${esc(et(first))}</b>, and each pick locks at its game's kickoff.`);
  }
  if (crowned) return {subject: `🏆 ${andList(crowned)} ${crowned.length > 1 ? 'share' : 'wins'} the ${season} season`, title: `The ${season} season is over`, lines};
  return {subject: `${w.label} is final${next ? ` — make your ${next.label} picks` : ''}`, title: `${w.label} results are in`, lines};
}
// ---------------------------------------------------------------- settings (Admin tab > Emails & notifications)
// Stored under /settings/notify by the administrator; read on every run, so changes apply within 15 minutes.
export const DEFAULT_SETTINGS = {paused: false, resultsEmail: true, resultsPush: true, resultsDelayMin: 0,
  remindEmail: true, remindPush: true, leads: '2', everyGameDay: false, gamePush: true, note: '', fromName: "NFL Pick'Em"};
export function readSettings(raw) {
  const s = {...DEFAULT_SETTINGS}, r = raw && typeof raw === 'object' ? raw : {};
  for (const k of ['paused', 'resultsEmail', 'resultsPush', 'remindEmail', 'remindPush', 'everyGameDay', 'gamePush'])
    if (typeof r[k] === 'boolean') s[k] = r[k];
  if (Number.isFinite(+r.resultsDelayMin)) s.resultsDelayMin = Math.min(2880, Math.max(0, Math.round(+r.resultsDelayMin)));
  if (typeof r.leads === 'string') s.leads = r.leads;
  s.leadList = [...new Set(String(s.leads).split(',').map(Number).filter(x => x >= 0.25 && x <= 72))].sort((a, b) => b - a).slice(0, 4);
  if (typeof r.note === 'string') s.note = r.note.trim().slice(0, 400);
  if (typeof r.fromName === 'string' && r.fromName.trim()) s.fromName = r.fromName.trim().replace(/["<>\\\r\n]/g, '').slice(0, 40);
  return s;
}

const etDay = t => new Date(t).toLocaleDateString('en-CA', {timeZone: 'America/New_York'});            // 2026-11-20
const etWeekday = t => new Date(t).toLocaleDateString('en-US', {timeZone: 'America/New_York', weekday: 'long'});
function untilText(ms) {
  const m = ms / 60000;
  if (m < 60) return `in about ${Math.max(5, Math.round(m / 5) * 5)} minutes`;
  if (m < 36 * 60) { const h = Math.round(m / 60); return `in about ${h} hour${h === 1 ? '' : 's'}`; }
  const dd = Math.round(m / 1440); return `in about ${dd} day${dd === 1 ? '' : 's'}`;
}
/** Reminders due now for a week: for each group (the whole week, or each game day), the closest reminder time that has arrived. */
export function reminderSlots(w, s, t) {
  const groups = [];
  if (s.everyGameDay) {
    const by = {};
    for (const g of w.games) { const k = etDay(Date.parse(g.date)); (by[k] = by[k] || []).push(g); }
    for (const [day, gs] of Object.entries(by)) groups.push({tag: '-d' + day.replace(/-/g, ''), games: gs, perDay: true});
  } else groups.push({tag: '', games: w.games, perDay: false});
  const out = [];
  for (const gr of groups) {
    const first = Math.min(...gr.games.map(g => Date.parse(g.date)).filter(x => !isNaN(x)));
    const active = s.leadList.filter(L => t >= first - L * 3600e3 && t < first);
    if (!active.length) continue;
    const L = Math.min(...active);                              // a missed earlier reminder isn't sent late
    out.push({suffix: (L === 2 && !gr.tag ? '' : '-' + String(L).replace('.', '_') + 'h') + gr.tag, first, games: gr.games, perDay: gr.perDay});
  }
  return out;
}
function missingFor(d, leagues, w, slot, t) {
  const open = slot.games.filter(g => g.state === 'pre' && Date.parse(g.date) > t);
  return {open, per: leagues.map(({lg, name}) => { const p = picksOf(d, lg, w.key, name); return {lg, left: open.filter(g => !p[g.id]).length}; })};
}
function remindEmail(d, r, w, slot, t) {
  const {open, per} = missingFor(d, r.leagues, w, slot, t);
  if (!per.some(x => x.left)) return null;
  const which = slot.perDay ? `${etWeekday(slot.first)}'s first game` : `The first ${esc(w.label)} game`;
  const lines = [`${which} kicks off <b>${esc(et(slot.first))}</b>, ${untilText(slot.first - t)}. Picks lock at each game's kickoff.`];
  for (const x of per) lines.push(`<b>${esc(x.lg)}</b>: you've picked <b>${open.length - x.left} of ${open.length}</b> open games${x.left ? '' : ' ✔'}.`);
  const subject = slot.perDay ? `⏰ ${etWeekday(slot.first)}'s games start ${untilText(slot.first - t)}` : `⏰ ${w.label} picks lock ${untilText(slot.first - t)}`;
  return {subject, title: `Don't forget your ${w.label} picks`, lines};
}

/** Once a day: removes records nobody needs any more, so the database doesn't grow forever. Everything due goes in
 *  one request (lib/batch.mjs) instead of one per record. */
async function tidyUp(q, kick, t, log) {
  const last = await q('GET', '/mail/cleaned').catch(() => null);
  if (last && t - last < 86400e3) return;
  try {
    const gone = [], old = t - 60 * 86400e3;
    for (const [key, games] of Object.entries(kick || {})) {
      const times = Object.values(games || {}).filter(x => typeof x === 'number');
      // Kickoff times are kept: the database rules use them to keep old picks locked.
      if (times.length && Math.max(...times) < old) gone.push(`mail/sent/${key}`, `mail/final/${key}`, `teams/${key}`);
    }
    const [resets, resetlog, events, errors] = await Promise.all(['/resets', '/resetlog', '/log', '/errors'].map(p =>
      q('GET', p).catch(e => { if (p === '/errors') return null; throw e; })));     // /errors: older rules
    for (const [h, r] of Object.entries(resets || {})) if (!r || !(r.exp > t)) gone.push(`resets/${h}`);
    for (const [u, ts] of Object.entries(resetlog || {})) if (t - ts > 86400e3) gone.push(`resetlog/${u}`);
    for (const [id, e] of Object.entries(events || {})) if (!e || t - e.t > 180 * 86400e3) gone.push(`log/${id}`);
    for (const [id, e] of Object.entries(errors || {})) if (!e || t - e.t > ERRORS_KEEP_DAYS * 86400e3) gone.push(`errors/${id}`);
    const n = await removeAll(q, gone);
    await q('PUT', '/mail/cleaned', t);
    log(`old records tidied up (${n} removed)`);
  } catch (e) { log('could not tidy up old records: ' + e.message); }
}

/** Saves each game's kickoff time, so the database refuses a pick (or a change to one) once its game has started.
 *  teams (the saved /teams, when given): also saves the two teams in each game, so the database only accepts a pick
 *  of one of them. */
async function saveKickoffs(q, weeks, kick, log, teams = null) {
  const abbr = /^[A-Z]{2,4}$/;
  for (const w of weeks) {
    const have = kick[w.key] || {}, changed = {};
    for (const g of w.games) { const k = Date.parse(g.date); if (!isNaN(k) && have[g.id] !== k) changed[g.id] = k; }
    if (Object.keys(changed).length) {
      try { await q('PATCH', `/kickoffs/${w.key}`, changed); kick[w.key] = {...have, ...changed}; log(`kickoff times saved for ${w.label}`); }
      catch (e) { log(`could not save kickoff times for ${w.label}: ${e.message}`); }
    }
    if (!teams) continue;
    const had = teams[w.key] || {}, now = {};
    for (const g of w.games) {
      const a = g.away.abbr, h = g.home.abbr, was = had[g.id] || {};
      if (abbr.test(a) && abbr.test(h) && /^\d{1,12}$/.test(g.id) && (was.a !== a || was.h !== h)) now[g.id] = {a, h};
    }
    if (Object.keys(now).length) {
      try { await q('PATCH', `/teams/${w.key}`, now); teams[w.key] = {...had, ...now}; }
      catch (e) { log(`could not save the teams for ${w.label} (install the latest database rules): ${e.message}`); }
    }
  }
}
/** The part of a run that needs only the database settings: kickoff times (picks lock at kickoff), the CFP bracket
 *  lock and the daily tidy-up. Used when Gmail isn't set up yet, so the database still locks picks. */
export async function keepLocks({log = console.log} = {}) {
  const q = database(await signInMailer()), t = now();
  const weeks = await nearbyWeeks().catch(e => { log(`${e.message}; trying again next run`); return []; });
  const [kick, teams] = await Promise.all(['/kickoffs', '/teams'].map(p => q('GET', p).catch(() => null)));
  await saveKickoffs(q, weeks, kick || {}, log, teams || {});
  await tidyUp(q, kick || {}, t, log);
  try {
    if (readCfpSettings(await q('GET', '/settings/cfp').catch(() => null)).on) {
      const {season, br} = await cfpBracket(t);
      await saveCfpLock(q, season, br, log);
    }
  } catch (e) { log('could not save the CFP bracket lock: ' + e.message); }
}

const kickAsked = new Map();                          // week -> when ESPN was last asked (while a function stays warm)
/** Kickoff times for weeks that have picks but no saved times (from before the times were saved, or weeks ahead),
 *  taken from ESPN and saved. Used by /api/picks, which shows other players' picks only once a game has kicked off. */
export async function fillKickoffs(q, kick, picks, log = () => {}) {
  const todo = Object.entries(picks || {}).filter(([w, byP]) => /^\d{4}-[1-3]-\d{1,2}$/.test(w) &&
    Object.values(byP || {}).some(byG => Object.keys(byG || {}).some(g => typeof (kick[w] || {})[g] !== 'number')) &&
    Date.now() - (kickAsked.get(w) || 0) > 3600e3).map(([w]) => w).slice(0, 8);      // a few per call; the rest next time
  await Promise.all(todo.map(async w => {
    kickAsked.set(w, Date.now());
    const [yr, type, week] = w.split('-');
    try {
      const games = ((await espn(`&dates=${yr}&seasontype=${type}&week=${week}`)).events || []).map(parseGame);
      await saveKickoffs(q, [{key: w, label: w, games}], kick, log);
    } catch (e) { log(`could not load kickoff times for ${w}: ${e.message}`); }
  }));
}

/** Each database's player list, settings (how it ranks) and, for one season, its picks (older seasons aren't needed, so they're not downloaded). */
async function loadLeagues(q, season) {
  const names = Object.keys((await q('GET', '/leagues', undefined, {shallow: true}).catch(() => null)) || {}), out = {};
  await Promise.all(names.map(async lg => {
    const base = `/leagues/${encodeURIComponent(lg)}`;
    const [profiles, settings, picks] = await Promise.all([q('GET', base + '/profiles').catch(() => null), q('GET', base + '/settings').catch(() => null),
      season ? q('GET', base + '/picks', undefined, {orderBy: '"$key"', startAt: `"${season}-"`, endAt: `"${season}-~"`}).catch(() => null) : null]);
    out[lg] = {profiles: profiles || {}, picks: picks || {}, settings: settings || {}};
  }));
  return out;
}
/** Loads everything a run needs. season: whose picks to load (from the weeks ESPN lists now). */
async function loadState(q, season) {
  const [access, emails, leagues, sent, kick, subs, settings, final, prefs, teams] = await Promise.all([
    ...['/access', '/emails'].map(p => q('GET', p).catch(() => null)), loadLeagues(q, season),
    ...['/mail/sent', '/kickoffs', '/push', '/settings/notify', '/mail/final', '/prefs', '/teams'].map(p => q('GET', p).catch(() => null))]);
  const d = {access: access || {}, emails: emails || {}, leagues: leagues || {}, sent: sent || {}, prefs: prefs || {}};
  const phones = Object.entries(subs || {}).filter(([, s]) => s && Object.keys(s).length)
    .map(([user, s]) => ({user, subs: s, leagues: leaguesOf(d, user)})).filter(p => p.leagues.length);
  return {d, kick: kick || {}, teams: teams || {}, phones, s: readSettings(settings), final: final || {}};
}

const seasonOf = weeks => weeks.length ? weeks[0].key.split('-')[0] : null;

/** One pass of the schedule. Each message goes to each person at most once (recorded under /mail/sent). */
export async function runOnce({transport, log = console.log} = {}) {
  const tr = transport || mailer({pool: true});
  try { return await runPass(tr, log); } finally { if (!transport) tr.close(); }
}
async function runPass(transport, log) {
  const q = database(await signInMailer());
  const weeks = await nearbyWeeks().catch(async e => {            // ESPN is down: the CFP part and the tidy-up still run
    log(`${e.message}; trying again next run`);
    await reportProblem(q, 'server', 'Scheduled job: ' + e.message);
    return [];
  });
  const {d, kick, teams, phones, s, final} = await loadState(q, seasonOf(weeks));
  const people = recipients(d), t = now();
  const opts = {fromName: s.fromName, note: s.note};
  let count = 0;

  await saveKickoffs(q, weeks, kick, log, teams);
  await tidyUp(q, kick, t, log);
  if (s.paused) { log('emails and notifications are paused (Admin tab)'); return 0; }

  // Games for any week, for season standings (fetched once per run)
  const cache = new Map(weeks.map(w => [w.key, w.games]));
  const weekGames = async key => {
    if (!cache.has(key)) {
      const [yr, type, week] = key.split('-');
      try { const j = await espn(`&dates=${yr}&seasontype=${type}&week=${week}`); cache.set(key, (j.events || []).map(parseGame)); }
      catch (e) { cache.set(key, []); }
    }
    return cache.get(key);
  };
  const tableCache = {};                                          // promises, so emails sent in parallel share one
  const tablesFor = async (leagues, season) => {
    const out = {};
    for (const {lg} of leagues) out[lg] = await (tableCache[lg] || (tableCache[lg] = seasonTable(d, lg, season, weekGames)));
    return out;
  };
  const was = (key, kind, user) => !!(((d.sent[key] || {})[kind] || {})[user]);
  const mark = (key, kind, user) => q('PUT', `/mail/sent/${key}/${kind}/${user}`, t);
  const keys = await vapidKeys(q, {create: true});              // created once, so phones can subscribe
  const canPush = !!(keys && phones.length);

  for (const w of weeks) {
    if (!w.games.length || w.pre) continue;                     // no emails or notifications for the preseason
    const times = w.games.map(g => Date.parse(g.date)).filter(x => !isNaN(x));
    const last = Math.max(...times);

    // ---- the week is final (after the chosen delay)
    if (w.games.every(g => g.state === 'post') && t - last < 4 * 86400e3) {
      let seen = final[w.key];
      if (!seen) { seen = t; await q('PUT', `/mail/final/${w.key}`, t).catch(() => {}); }
      if (t - seen >= s.resultsDelayMin * 60000) {
        const next = weeks.find(x => x.i === w.i + 1);
        if (s.resultsEmail) await each(people, async r => {
          if (was(w.key, 'done', r.user) || !wants(d, r.user, 'resultsEmail')) return;
          const msg = doneEmail(d, r, w, next, await tablesFor(r.leagues, w.key.split('-')[0]));
          try { await send(transport, r.email, msg.subject, msg.title, msg.lines, opts); await mark(w.key, 'done', r.user); count++; log(`sent results for ${w.label} to ${r.user}`); }
          catch (e) { log(`could not send results for ${w.label} to ${r.user}: ${e.message}`); }
        });
        if (s.resultsPush && canPush) await each(phones, async p => {
          if (was(w.key, 'pushdone', p.user) || !wants(d, p.user, 'resultsPush')) return;
          const {lg, name} = p.leagues[0], line = weekLine(d, lg, name, w);
          if (!line) return;
          const champs = isSuperBowl(w) ? champsFrom((await tablesFor([{lg}], w.key.split('-')[0]))[lg]) : [];
          const crown = champs.length ? (champs.includes(name) ? `🏆 You're the ${w.key.split('-')[0]} champion! ` : `🏆 ${andList(champs)} ${champs.length > 1 ? 'share the title' : 'is the champion'}! `) : '';
          const n = await pushTo(q, keys, p.user, p.subs, {title: `${w.label} is final`, body: crown + line, url: appUrl(), picksLeft: 0}, log);
          if (n) { await mark(w.key, 'pushdone', p.user); count += n; }
        });
      }
    }

    // ---- reminders before kickoff
    for (const slot of reminderSlots(w, s, t)) {
      if (s.remindEmail) await each(people, async r => {
        const kind = 'remind' + slot.suffix;
        if (was(w.key, kind, r.user) || !wants(d, r.user, 'remindEmail')) return;
        const msg = remindEmail(d, r, w, slot, t);
        if (!msg) return;
        try { await send(transport, r.email, msg.subject, msg.title, msg.lines, opts); await mark(w.key, kind, r.user); count++; log(`sent ${kind} for ${w.label} to ${r.user}`); }
        catch (e) { log(`could not send ${kind} for ${w.label} to ${r.user}: ${e.message}`); }
      });
      if (s.remindPush && canPush) await each(phones, async p => {
        const kind = 'pushremind' + slot.suffix;
        if (was(w.key, kind, p.user) || !wants(d, p.user, 'remindPush')) return;
        const {per} = missingFor(d, p.leagues, w, slot, t), missing = Math.max(0, ...per.map(x => x.left));
        if (!missing) return;
        const n = await pushTo(q, keys, p.user, p.subs, {title: slot.perDay ? `⏰ ${etWeekday(slot.first)}'s games start ${untilText(slot.first - t)}` : `⏰ ${w.label} picks lock soon`,
          body: `You still have ${missing} game${missing === 1 ? '' : 's'} to pick. First kickoff ${et(slot.first)}.`, url: appUrl(), picksLeft: missing}, log);
        if (n) { await mark(w.key, kind, p.user); count += n; log(`notified ${p.user}: ${kind} ${w.label}`); }
      });
    }

    // ---- the result of each game you picked
    if (s.gamePush && canPush) for (const g of w.games) {
      if (g.state !== 'post' || t - Date.parse(g.date) > 12 * 3600e3) continue;   // games that finished recently
      const win = winner(g), kind = 'g' + g.id;
      await each(phones, async p => {
        if (was(w.key, kind, p.user) || !wants(d, p.user, 'gamePush')) return;
        const pick = p.leagues.map(({lg, name}) => picksOf(d, lg, w.key, name)[g.id]).find(Boolean);
        if (!pick) return;
        const right = pick === win, score = `${g.away.abbr} ${g.away.score} – ${g.home.score} ${g.home.abbr}`;
        const title = win === 'TIE' ? `${score}: a tie` : right ? `✅ Your pick ${pick} won` : `❌ Your pick ${pick} lost`;
        const n = await pushTo(q, keys, p.user, p.subs, {title, body: `Final: ${score}`, url: appUrl()}, log);
        if (n) { await mark(w.key, kind, p.user); count += n; log(`notified ${p.user}: result of ${score}`); }
      });
    }
  }
  try { count += await runCfp({q, d, people, phones, keys: canPush ? keys : null, opts, transport, log, t, was, mark}); }
  catch (e) { log('CFP bracket step failed: ' + e.message); }
  return count;
}

/** Admin tab "Send a reminder now": everyone still missing picks for the next games gets an email and/or a
 *  notification right away (whichever channels are turned on). Not recorded, so scheduled reminders still go out. */
export async function remindNow({transport, log = console.log} = {}) {
  const tr = transport || mailer({pool: true});
  try { return await remindPass(tr, log); } finally { if (!transport) tr.close(); }
}
async function remindPass(transport, log) {
  const q = database(await signInMailer());
  const weeks = await nearbyWeeks(), t = now();
  const {d, phones, s} = await loadState(q, seasonOf(weeks));
  const w = weeks.find(x => !x.pre && x.games.some(g => g.state === 'pre' && Date.parse(g.date) > t));
  if (!w) return {emails: 0, phones: 0, week: null};
  const open = w.games.filter(g => g.state === 'pre' && Date.parse(g.date) > t);
  const slot = {suffix: '-now', first: Math.min(...open.map(g => Date.parse(g.date))), games: open, perDay: false};
  let emails = 0, pushes = 0;
  if (s.remindEmail) await each(recipients(d), async r => {
    if (!wants(d, r.user, 'remindEmail')) return;
    const msg = remindEmail(d, r, w, slot, t);
    if (!msg) return;
    try { await send(transport, r.email, msg.subject, msg.title, msg.lines, {fromName: s.fromName, note: s.note}); emails++; }
    catch (e) { log(`could not send reminder to ${r.user}: ${e.message}`); }
  });
  const keys = s.remindPush && phones.length ? await vapidKeys(q, {create: true}) : null;
  if (keys) await each(phones, async p => {
    if (!wants(d, p.user, 'remindPush')) return;
    const missing = Math.max(0, ...missingFor(d, p.leagues, w, slot, t).per.map(x => x.left));
    if (!missing) return;
    pushes += await pushTo(q, keys, p.user, p.subs, {title: `⏰ ${w.label} picks`, body: `You still have ${missing} game${missing === 1 ? '' : 's'} to pick. Next kickoff ${et(slot.first)}.`, url: appUrl(), picksLeft: missing}, log);
  });
  return {emails, phones: pushes, week: w.label};
}

/** Adds a line to the administrator's activity log (Admin tab). Never throws. */
export async function logEvent(q, who, what) {
  try { await q('POST', '/log', {t: Date.now(), who: String(who).slice(0, 40), what: String(what).slice(0, 300)}); } catch (e) { /* the log is best effort */ }
}

// ---------------------------------------------------------------- problems (Settings > Activity)
// Errors in the app (sent by phones to /api/report) and in the scheduled job, so the administrator sees what broke
// without anyone having to describe it. Kept 14 days under /errors/<day>-<hash>: the same problem on the same day is
// one record with a count. Nothing personal goes in: no login, email address, IP address or long token, and no part
// of a web address after "?", and no player or login in a database path (scrub() takes them out).
export const ERRORS_KEEP_DAYS = 14, ERRORS_PER_DAY = 200;
/** A message with anything personal taken out, at most 300 characters. */
export function scrub(text) {
  return String(text || '').replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\s@:/]+@[^\s@]+\.[a-z]{2,}/gi, '[email]')
    .replace(/(https?:\/\/[^\s?#]+)[?#][^\s:)]*/gi, '$1')
    .replace(/(\/(?:emails|push|prefs|resetlog|access|profiles|names|brackets|inactive|start)\/)[^/\s:]+/g, '$1…')
    .replace(/(\/picks\/[^/\s]+\/)[^/\s:]+/g, '$1…')
    .replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, '[ip]')
    .replace(/[A-Za-z0-9_\-.~+/=]{32,}/g, '[…]')
    .trim().slice(0, 300);
}
/** Records a problem. where: 'app' or 'server'; what: the message (scrubbed here); page: which part of the app. Best
 *  effort: never throws. Returns false when it couldn't be recorded (older rules, or today's limit reached). */
export async function reportProblem(q, where, what, page = '', t = Date.now()) {
  try {
    const msg = scrub(what), pg = String(page || '').replace(/[^a-z0-9 -]/gi, '').slice(0, 30);
    if (!msg) return false;
    const day = new Date(t).toISOString().slice(0, 10).replace(/-/g, '');
    const id = `${day}-${crypto.createHash('sha256').update(`${where}|${pg}|${msg}`).digest('hex').slice(0, 12)}`;
    const was = await q('GET', `/errors/${id}`);
    if (was) { await q('PATCH', `/errors/${id}`, {n: Math.min(1e6, (+was.n || 1) + 1), last: t}); return true; }
    const today = await q('GET', '/errors', undefined, {orderBy: '"$key"', startAt: `"${day}"`, endAt: `"${day}~"`, limitToFirst: ERRORS_PER_DAY});
    if (Object.keys(today || {}).length >= ERRORS_PER_DAY) return false;           // a flood: enough for one day
    await q('PUT', `/errors/${id}`, {t, last: t, n: 1, where: where === 'server' ? 'server' : 'app', what: msg, ...(pg ? {page: pg} : {})});
    return true;
  } catch (e) { return false; }
}

// ---------------------------------------------------------------- CFP bracket
export const CFP_DEFAULTS = {on: true, scoring: 'A', remind: true, rounds: true};
export const readCfpSettings = v => ({...CFP_DEFAULTS, ...(v && typeof v === 'object' ? v : {})});
const fullBracket = b => !!b && ORDER.every(k => (b.p || {})[k]);

/** This season's playoff bracket from ESPN. */
async function cfpBracket(t) {
  const season = cfpSeason(t);
  const r = await fetchWithin(`${CFB()}/scoreboard?dates=${season}&seasontype=3&limit=200&groups=80`, {}, TIMEOUT.espn, 'ESPN');
  if (!r.ok) throw new Error('ESPN HTTP ' + r.status);
  return {season, br: bracketFrom((await r.json()).events)};
}
/** Saves when brackets lock (the first kickoff), so the database refuses bracket changes after it. */
async function saveCfpLock(q, season, br, log) {
  if (!br.set || !br.lock) return;
  if ((await q('GET', `/cfp/${season}/lock`).catch(() => null)) !== br.lock) {
    await q('PUT', `/cfp/${season}/lock`, br.lock); log(`CFP bracket lock saved: ${et(br.lock)}`);
  }
}

/** The bracket announcement, the reminder a day before the lock, and a notification after each round. */
async function runCfp({q, d, people, phones, keys, opts, transport, log, t, was, mark}) {
  const cs = readCfpSettings(await q('GET', '/settings/cfp').catch(() => null));
  if (!cs.on) return 0;
  const {season, br} = await cfpBracket(t), key = `cfp-${season}`;
  if (!br.set || !br.lock) return 0;
  await saveCfpLock(q, season, br, log);
  const url = appUrl() + '/?cfp=1';
  let count = 0;
  const email = async (kind, who, subject, title, lines) => {
    if (was(key, kind, who.user) || !wants(d, who.user, 'cfpEmail')) return;
    try { await send(transport, who.email, subject, title, lines, opts); await mark(key, kind, who.user); count++; log(`sent CFP ${kind} to ${who.user}`); }
    catch (e) { log(`could not send CFP ${kind} to ${who.user}: ${e.message}`); }
  };
  const push = async (kind, ph, msg) => {
    if (!keys || was(key, kind, ph.user) || !wants(d, ph.user, 'cfpPush')) return;
    const n = await pushTo(q, keys, ph.user, ph.subs, {...msg, url}, log);
    if (n) { await mark(key, kind, ph.user); count += n; }
  };
  const button = `<a href="${url}" style="color:#f1f5fc;font-weight:700">Fill out your bracket</a>`;

  // ---- the bracket is set
  if (t < br.lock) {
    const top = [1, 2, 3, 4].map(n => br.seeds[n]).filter(Boolean).map(x => `${esc(x.name)}`).join(', ');
    await each(people, who => email('announce', who, 'The CFP bracket is set: make your picks', 'Pick your CFP bracket',
      [`The College Football Playoff bracket is out. The top four seeds: <b>${top}</b>.`,
       `Pick every game through the national championship on the <b>CFP</b> page of Pick'Em. Brackets lock at the first kickoff, <b>${esc(et(br.lock))}</b>.`, button]));
    await each(phones, ph => push('pushannounce', ph, {title: '🏈 The CFP bracket is set', body: `Pick your bracket before ${et(br.lock)}.`}));
  }

  const brackets = (await q('GET', `/cfp/${season}/brackets`).catch(() => null)) || {};
  const bracketOf = (lg, name) => ((brackets[lg] || {})[name]) || null;

  // ---- a day before the lock, to anyone who hasn't finished
  if (cs.remind && t >= br.lock - 24 * 3600e3 && t < br.lock) {
    const missing = who => who.leagues.some(({lg, name}) => !fullBracket(bracketOf(lg, name)));
    await each(people.filter(missing), who => email('remind', who, 'Your CFP bracket locks tomorrow', 'Finish your CFP bracket',
      [`Your College Football Playoff bracket isn't finished. Picks lock at the first kickoff, <b>${esc(et(br.lock))}</b>.`, button]));
    await each(phones.filter(missing), ph => push('pushremind', ph, {title: '⏰ Your CFP bracket locks soon', body: `Finish it before ${et(br.lock)}.`}));
  }

  // ---- after each round: your points and place
  if (cs.rounds) for (let rd = 0; rd < 4; rd++) {
    if (!br.roundsDone[rd]) continue;
    const ends = br.games.filter(g => g.round === rd).map(g => Date.parse(g.date));
    if (!ends.length || t - Math.max(...ends) > 3 * 86400e3) continue;
    await each(phones, async ph => {
      const {lg, name} = ph.leagues.find(x => bracketOf(x.lg, x.name)) || {};
      if (!lg) return;
      const board = leaderboard(br, brackets[lg], cs.scoring), me = board.find(x => x.name === name);
      if (!me) return;
      const place = `${ordinal(me.rank)} of ${board.length}`;
      await push('pushround' + rd, ph, rd === 3
        ? {title: me.rank === 1 ? '🏆 You won the CFP bracket!' : `🏈 CFP bracket final: ${place}`, body: `${me.pts} points. Winner: ${board.filter(x => x.rank === 1).map(x => x.name).join(', ')}.`}
        : {title: `🏈 CFP ${ROUND_NAMES[rd]} done`, body: `You have ${me.pts} points (${place}). ${me.max - me.pts} more still possible.`});
    });
  }
  return count;
}
export {SCORING as CFP_SCORING};
