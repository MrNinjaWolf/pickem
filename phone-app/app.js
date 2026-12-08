// NFL Pick'Em web app. Loaded by index.html as a module; the logic shared with the email job is in pickem-core.js.
import {ESPN_NFL, periodsFrom, periodOrder as order, weekOrder, isPreKey as isPre, weekLabel, parseGame, winner, byDate, weekIsFinal,
  computeStandings as standingsOf, ranks, fmtPct, fmtDiff, fmtScore, readRanking, RANK_DEFAULT, teamLogo, lightLogo, teamColor, weekWinners,
  namesProfile, NFL_DIVISIONS, weekAwards, lonePicks, weekRace, hotCold, winStreaks, champions, extraOn, inactiveIn, EXTRAS} from './pickem-core.js';
import {reduced, replay, confetti, flip, haptic, rollAll, rollTo, swapIn} from './fx.js';
const $ = s => document.querySelector(s);
/** The Enter key, but not the Enter that picks a word on a Japanese, Chinese or Korean keyboard (Safari reports that
 *  one as keyCode 229 instead of isComposing): it finishes the word, it doesn't send what's typed so far. */
const enterKey = e => e.key === 'Enter' && !e.isComposing && e.keyCode !== 229;
const ESPN = ESPN_NFL + '/scoreboard';
const DOMAIN = '@pickem.app';
const PERIODS = [];
/** Switches to another season's list of weeks, staying on the same week if it is in the new list. */
function usePeriods(list) {
  const was = period;
  PERIODS.splice(0, PERIODS.length, ...list);
  if (was) period = PERIODS.find(x => x.type === was.type && x.week === was.week) || PERIODS[0];
}

const LS = k => { try { return JSON.parse(localStorage.getItem('nflpickem.' + k)); } catch (e) { return null; } };
const setLS = (k, v) => { try { localStorage.setItem('nflpickem.' + k, JSON.stringify(v)); return true; } catch (e) { return false; } };   // false: storage full or blocked
/** Saves something that matters (picks, changes waiting to sync). If the phone's storage is full, it first clears
 *  the copies of ESPN data, which are downloaded again when needed. */
const keepLS = (k, v) => setLS(k, v) || (freeSpace(), setLS(k, v));
function freeSpace() {
  try {
    for (const k of Object.keys(localStorage))
      if (/^nflpickem\.(sum|csum|cfbt|games)\./.test(k) && k !== 'nflpickem.games.' + wk()) localStorage.removeItem(k);
  } catch (e) { /* blocked */ }
}
const lsl = (lg, k) => LS('db.' + lg + '.' + k);            // data kept separately for each database
const setlsl = (lg, k, v) => keepLS('db.' + lg + '.' + k, v);
// The administrator manages players, logins and settings. Administrators carry a mark on their login (checked by
// the database rules and the server); the first one is named by the server (PICKEM_ADMIN in Netlify, via
// /api/config) so the Admin page shows before that login has been marked.
let firstAdmin = LS('admin') || '';
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const cmp = (a, b) => a.localeCompare(b, undefined, {sensitivity: 'base'});
const clean = s => String(s).replace(/[\t\r\n|.$#\[\]\/"\\]/g, ' ').trim().slice(0, 24);
// ---------------------------------------------------------------- custom team names (Admin > Team names)
// A league's naming profiles change the full team names on the Picks cards (the real name shows underneath). Which
// profile a player sees: pickem-core.js namesProfile (off, forced, their own choice on this phone, the league default).
let teamNames = {};                                   // this league's profiles: {id: {name, teams: {DET: 'Detroit Tigers'}}}
const namesCfg = () => lgSettings.names || {};
const myNamesKey = () => 'names.' + league + '.' + (auth ? auth.user : '');
const myNames = () => LS(myNamesKey());               // a profile id, 'regular', or nothing (the league default)
const namesNow = () => namesProfile(namesCfg(), teamNames, myNames());
const renamed = id => Object.values(((teamNames[id] || {}).teams) || {}).filter(v => String(v).trim()).length;
/** A team's name as this player sees it: name, and real (the real name, when a custom one is shown). */
function nameOf(t) {
  const id = namesNow(), custom = id ? String((((teamNames[id] || {}).teams) || {})[t.abbr] || '').trim() : '';
  return custom && custom !== t.name ? {name: custom, real: t.name} : {name: t.name, real: ''};
}
const nameHtml = t => { const n = nameOf(t); return `<span class="nm">${esc(n.name)}</span>` + (n.real ? ` <span class="real">${esc(n.real)}</span>` : ''); };
/** A button's name for screen readers and voice control: what's written on it, in the same order, then anything only
 *  a screen reader needs (so "Tap SF" works by voice). Parts that are empty are left out. */
const spoken = (...parts) => parts.filter(x => x !== '' && x != null && x !== false).join(', ');
/** An icon from the set in index.html. */
const ic = (n, cls = '') => `<svg class="ic${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
/** The Pick'Em mark (a football on the brand red), for the welcome card. */
const MARK = '<svg class="mark" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9"/><g><ellipse cx="16" cy="16" rx="11" ry="6.6" transform="rotate(-45 16 16)"/>' +
  '<path d="m12.4 19.6 7.2-7.2M12.9 16.6l2.5 2.5M14.6 14.9l2.5 2.5M16.3 13.2l2.5 2.5"/></g></svg>';
/** Placeholders while something loads, shaped like what's coming: n of a kind (sk-card a game row, sk-lcard a live
 *  card, sk-box a stats box, sk-row a table row, sk-wz the two teams of One at a time). */
const SKEL = {'sk-card': 3, 'sk-lcard': 7, 'sk-box': 3, 'sk-row': 4, 'sk-wz': 3};
const skel = (n, cls, label = 'Loading') => `<div class="skels" role="status" aria-label="${esc(label)}">` +
  Array.from({length: n}, (_, i) => `<div class="skel ${cls}" style="--i:${i}">${'<i></i>'.repeat(SKEL[cls] || 0)}</div>`).join('') + '</div>';
/** Each player's own color, a steady hue worked out from their name, for avatars. */
const playerColor = name => { let h = 0; for (const c of String(name).toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0; return `oklch(.55 .13 ${h % 360})`; };
const avHtml = name => `<span class="av" style="--pc:${playerColor(name)}" aria-hidden="true">${esc(String(name).charAt(0).toUpperCase())}</span>`;
/** The week's name for the top bar, shortened where it's long. */
const shortLabel = l => String(l).replace('Conference Championship', 'Conf. Championship').replace('Hall of Fame Weekend', 'Hall of Fame').replace(/^Preseason Week (\d)/, 'Preseason $1');
/** Runs fn once things have been quiet for a moment (a setting saved after the last change). */
const soon = (fn, ms = 500) => { let h; return () => { clearTimeout(h); h = setTimeout(fn, ms); }; };
const liveSkeleton = () => skel(3, 'sk-lcard', 'Loading live scores');
const contrast = hex => { const n = parseInt(hex.replace('#', ''), 16); return (0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) > 150 ? '#000' : '#fff'; };

const now = new Date();
const savedCfg = LS('cfg') || {};
let cfg = {url: String(savedCfg.url || '').trim().replace(/\/+$/, ''), key: String(savedCfg.key || '').trim()};
if (/^https:\/\/[\w.-]+$/.test(cfg.url)) {            // open the connection to the league's database early (index.html does the rest)
  const l = document.createElement('link'); l.rel = 'preconnect'; l.href = cfg.url; l.crossOrigin = ''; document.head.appendChild(l);
}
let auth = LS('auth');                    // {user, refresh, id, exp} - the saved login
let leagues = LS('leagues') || [];        // databases this user has been given
let league = LS('league') || '';
let profiles = [], picks = {}, profile = null;   // picks: "profile|weekKey|gameId" -> team abbreviation
let hidden = {};                          // "profile|weekKey|gameId" -> true: another player's pick, hidden until kickoff
let lgSettings = {};                      // this database's settings (/leagues/<db>/settings), e.g. {hidePicks: true}
let screen = 'login', loadedOnce = false;
let mode = 'nfl';
const back = {guard: false, skip: 0};             // Back closes what's on top (syncBack, further down)
// ---- iPhone Duo (unfolded): its own layout. Safari doesn't say which iPhone it is, so it's recognised by
// the inner screen: an iPhone touch screen about 626 x 890 points (no other iPhone is wider than ~440).
// Folded (the 5.4" cover screen) it's phone-sized and uses the standard layout, like every other device.
let isDuo = false, duoSel = null;
const wideScreen = () => innerWidth >= 1024;
function duoScreen() {
  const w = innerWidth, h = innerHeight, a = Math.min(w, h), b = Math.max(w, h);
  return /iPhone/.test(navigator.userAgent) && matchMedia('(pointer: coarse)').matches && a >= 580 && a <= 720 && b >= 780 && b <= 1000;
}
/** The top bar stays put (the tabs are at the bottom); --hdr is how tall it is (the side list on wide screens and
 *  the Scorecard's table sit under it). */
function measureHeader() {
  const top = document.querySelector('.top'), root = document.documentElement.style;
  if (!top) return;
  root.setProperty('--hdr', top.offsetHeight + 'px');
}
/** The iPhone Duo (folded or unfolded) keeps a strip down the right edge for the clock and the camera, which the page
 *  can't use (a right safe-area inset with none on the left, unlike an iPhone on its side). The tabs move into that
 *  strip, under the clock, instead of taking a row at the bottom. */
function checkRail() {
  const px = side => parseFloat(getComputedStyle($('#insetprobe')).getPropertyValue(side)) || 0;
  const r = px('width'), l = px('min-width'), on = /iPhone/.test(navigator.userAgent) && r >= 30 && l < 10;
  document.documentElement.classList.toggle('rail', on);
  document.documentElement.style.setProperty('--railw', on ? r + 'px' : '0px');
}
function checkDuo() {
  checkRail();
  const pref = LS('layout') || 'auto', d = pref === 'duo' || (pref === 'auto' && (duoScreen() || wideScreen()));
  measureHeader();
  if ($('#scrinfo')) $('#scrinfo').textContent = `This screen: ${innerWidth} \u00D7 ${innerHeight} points${duoScreen() ? ' (an unfolded iPhone Duo)' : ''}. Using ${d ? 'two columns' : 'one column'}.`;
  if (d === isDuo) return;
  isDuo = d; document.documentElement.classList.toggle('duo', d);
  measureHeader();
  if (!d) { liveGame = null; clive.game = null; }            // the standard layout opens on the list
  if (screen === 'app') { render(); if (!$('#live').classList.contains('hide')) renderLive(); if (mode === 'cfp') renderCfp(); }
}                        // 'nfl' or 'cfp' (the College Football Playoff page); the app always opens on NFL
let season = now.getMonth() < 2 ? now.getFullYear() - 1 : now.getFullYear();
let period = null;
let offseason = false;
// The app opens on the week ESPN gave as the current one last time (saved below in loadGames), so that week's saved
// games and picks show straight away; after a couple of days, on the week the saved calendar says is being played.
// ESPN's answer then confirms it.
{
  const cw = LS('curwk'), fresh = cw && Date.now() - cw.t < 2 * 86400e3;
  if (fresh && cw.off && LS('cal.' + cw.season)) { season = cw.season; offseason = true; }
  usePeriods(LS('cal.' + season) || periodsFrom(null, season));
  const saved = fresh && cw.season === season && PERIODS.find(p => p.type === cw.type && p.week === cw.week);
  const onNow = PERIODS.find(p => p.end && p.end > Date.now());
  period = saved || onNow || PERIODS.find(p => p.type === 2) || PERIODS[0];
}
let games = [];
let lastFetch = 0, wasComplete = false, lastKey = null;

const wk = () => season + '-' + period.type + '-' + period.week;
const pk = (p, gid) => p + '|' + wk() + '|' + gid;
const save = () => { if (!league) return; setlsl(league, 'profiles', profiles); setlsl(league, 'picks', picks); setlsl(league, 'hidden', hidden); setlsl(league, 'profile', profile); };
const active = () => screen === 'app' && !!auth && !!league;
const syncOn = () => active() && !!cfg.url;
const claims = () => { try { return JSON.parse(atob(auth.id.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) || {}; } catch (e) { return {}; } };
const isAdmin = () => !!auth && (claims().admin === true || (!!firstAdmin && auth.user === firstAdmin));
const mine = p => !!auth && typeof p === 'string' && p.toLowerCase() === auth.user;   // a name on the list belongs to the login with the same name
const myProfile = () => profiles.find(mine) || null;

/** A short message at the bottom of the screen; with a team ({logo, color}), its logo and color come first, and
 *  with an action ({label, fn}) a button for it (Undo, say), which stays a little longer. */
function toast(msg, team, action) {
  const t = $('#toast');
  t.replaceChildren();
  if (team && team.logo) { const i = document.createElement('img'); i.src = L(team.logo); i.alt = ''; t.append(i); }
  const span = document.createElement('span'); span.textContent = msg; t.append(span);
  if (action) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = action.label;
    b.onclick = () => { t.classList.remove('show', 'act'); action.fn(); };
    t.append(b);
  }
  t.style.setProperty('--c', team && team.color ? team.color : 'transparent');
  t.classList.toggle('team', !!team); t.classList.toggle('act', !!action);
  t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show', 'act'), action ? 5000 : 2600);
}
/** Asks before doing something that can't easily be taken back, in the app's own dialog (the browser's shows the
 *  website's address as its title, and can't say which button is the dangerous one). ok: the action's button
 *  ("Remove", say); danger: it deletes something. Cancel has the focus, so Enter or a stray tap doesn't do it.
 *  Resolves true for the action and false for Cancel, Escape, Back or a tap outside.
 *  With check (a line of text): a checkbox under the question (ticked when checked is true).
 *  With field ({label, value, check}): a text box (it has the focus instead); check(value) returns what's wrong with
 *  it, shown under the box, or '' when it's fine. Either way it resolves {value, checked} for the action. */
function ask(title, text, {ok = 'OK', danger = false, check = '', checked = false, field = null} = {}) {
  const d = $('#ask'), inp = $('#askin');
  if (d.open) ask.done(false);                         // only one question at a time: a new one cancels the last
  $('#asktitle').textContent = title; $('#asktext').textContent = text; $('#asktext').classList.toggle('hide', !text);
  $('#askyes').textContent = ok; $('#askyes').className = 'btn' + (danger ? ' danger' : '');
  $('#askcheck').classList.toggle('hide', !check); $('#askchecktxt').textContent = check; $('#askbox').checked = !!checked;
  $('#askfield').classList.toggle('hide', !field); $('#askerr').textContent = '';
  if (field) { $('#askinlbl').textContent = field.label || ''; inp.value = field.value || ''; }
  return new Promise(res => {
    ask.done = yes => {
      const value = inp.value.trim();
      if (yes && field && field.check) { const bad = field.check(value); if (bad) { $('#askerr').textContent = bad; inp.focus(); return; } }
      ask.done = () => {};
      if (d.open) d.close();
      syncBack();
      res(yes ? (check || field ? {checked: $('#askbox').checked, value} : true) : false);
    };
    if (d.showModal) d.showModal(); else d.setAttribute('open', '');
    if (field) { inp.focus(); inp.select(); } else $('#askno').focus();
    haptic(); syncBack();
  });
}
ask.done = () => {};
// An error in the app's own code (not a dropped connection, which has its own banner): say so, with a way out, rather
// than leave a screen that has stopped responding. Once per visit; the details go to the console.
function appBroke(err) {
  report(err);
  if (!$('#errbar').classList.contains('hide')) return;
  console.error('Pick\'Em:', err);
  $('#errbar').classList.remove('hide');
}
/** Sends an error to the administrator's Settings > Activity (/api/report): the message and where in the app's code,
 *  nothing about who you are. A few different ones per visit at most. */
const reported = new Set();
function report(err) {
  const at = String((err && err.stack) || '').split('\n').find(l => l.includes(location.origin)) || '';
  const what = `${(err && err.name) || 'Error'}: ${(err && err.message) || err}${at ? ' at ' + at.trim().replace(location.origin + '/', '').replace(/^at /, '') : ''}`.slice(0, 500);
  if (reported.has(what) || reported.size >= 3 || /^(localhost|127\.)/.test(location.hostname)) return;
  reported.add(what);
  fetch('/api/report', {method: 'POST', headers: {'Content-Type': 'application/json'}, keepalive: true,
    body: JSON.stringify({what, page: (() => { try { return curTab(); } catch (e) { return ''; } })()})}).catch(() => {});
}
addEventListener('error', e => { if (e.filename && e.filename.startsWith(location.origin) && e.error) appBroke(e.error); });
addEventListener('unhandledrejection', e => {
  const r = e.reason;
  if (r instanceof Error && !(r instanceof TypeError && /fetch|load failed|network/i.test(r.message)) && r.name !== 'AbortError' &&
    /^(TypeError|ReferenceError|RangeError|SyntaxError)$/.test(r.name)) appBroke(r);
});
$('#errreload').onclick = () => location.reload();
// The top bar gets its line (and goes frosted) once the page scrolls under it
addEventListener('scroll', () => { const on = scrollY > 2; if (on !== document.documentElement.classList.contains('scrolled')) document.documentElement.classList.toggle('scrolled', on); }, {passive: true});
// A logo that has loaded loses its placeholder (app.css, img[src*="espncdn.com"]:not(.ld))
document.addEventListener('load', e => { if (e.target.tagName === 'IMG') e.target.classList.add('ld'); }, true);
$('#askyes').onclick = () => ask.done(true);
$('#askno').onclick = () => ask.done(false);
$('#askin').addEventListener('keydown', e => { if (enterKey(e)) { e.preventDefault(); ask.done(true); } });
$('#askin').addEventListener('input', () => { $('#askerr').textContent = ''; });
$('#ask').addEventListener('cancel', e => { e.preventDefault(); ask.done(false); });              // Escape, Back, or a tap outside
// A tap on the dimmed page around it cancels. closedby="any" (index.html) does that where the browser has it; elsewhere
// (Safari) it's done here: a tap that starts and ends outside the box. Not just "the tap landed on the dialog": a tap
// on the dialog's own padding lands on the dialog too, so that used to cancel as well.
if (!('closedBy' in HTMLDialogElement.prototype)) {
  const d = $('#ask'), outside = e => {
    const r = d.getBoundingClientRect();
    return e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
  };
  let pressedOutside = false;
  d.addEventListener('pointerdown', e => { pressedOutside = outside(e); });
  d.addEventListener('click', e => { if (pressedOutside && outside(e)) ask.done(false); pressedOutside = false; });
}
/** A game's team by abbreviation, for toasts and celebrations. */
const teamIn = (gid, abbr) => { const g = games.find(x => x.id === gid); return g ? (g.away.abbr === abbr ? g.away : g.home.abbr === abbr ? g.home : null) : null; };
// Connection problems show as a banner (everything else updates by itself, so there's no status line).
const net = {games: false, sync: false, cfp: false};
/** What's waiting in the outbox, in words: "your pick", "your 3 picks" or "your 2 changes". */
function waitingWords(ops) {
  const pk = new Set(ops.filter(o => o.path.startsWith('/picks/')).map(o => o.path));
  if (pk.size && pk.size === new Set(ops.map(o => o.path)).size) return pk.size === 1 ? 'your pick' : `your ${pk.size} picks`;
  return ops.length === 1 ? 'your change' : `your ${ops.length} changes`;
}
function showNet() {
  const bar = $('#netbar'), ops = league ? outbox(league) : [], off = navigator.onLine === false;
  const msg = ops.length && (net.sync || off) ? `You're offline. ${waitingWords(ops).replace(/^./, c => c.toUpperCase())} will be saved when you're back online.`
    : off && screen === 'app' ? "You're offline. Picks you make now are kept on this phone and saved when you're back online."
    : net.sync ? "Can't reach your league right now. Showing what's saved on this phone."
    : mode === 'cfp' && net.cfp ? "Can't reach ESPN right now, so this may be out of date."
    : mode === 'nfl' && net.games ? "Can't reach ESPN right now, so scores may be out of date." : '';
  bar.classList.toggle('hide', !msg);
  if (msg) bar.innerHTML = `<span>${esc(msg)}</span><button type="button" class="linkbtn" data-retry>Try again</button>`;
}

// ---------------------------------------------------------------- login (Firebase Authentication over HTTPS)
class AuthError extends Error {
  constructor(m) { super(m); this.fatal = /TOKEN_EXPIRED|USER_DISABLED|USER_NOT_FOUND|INVALID_REFRESH_TOKEN|INVALID_GRANT/.test(m); }
}
async function authPost(url, body, form) {
  const r = await fetch(url, {method: 'POST',
    headers: {'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json'},
    body: form ? new URLSearchParams(body).toString() : JSON.stringify(body)});
  let j = {};
  try { j = await r.json(); } catch (e) { /* no body */ }
  if (!r.ok) throw new AuthError((j.error && j.error.message) || 'HTTP ' + r.status);
  return j;
}
async function signIn(user, pass) {
  const j = await authPost('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + encodeURIComponent(cfg.key),
    {email: user + DOMAIN, password: pass, returnSecureToken: true});
  auth = {user, refresh: j.refreshToken, id: j.idToken, exp: Date.now() + (+j.expiresIn || 3600) * 1000};
  setLS('auth', auth);
}
/** This login's ID token, refreshed when it's about to expire (or now, with force: e.g. to pick up the administrator mark). */
async function idToken(force) {
  if (!auth) throw new AuthError('TOKEN_EXPIRED');
  if (force || Date.now() > auth.exp - 120000) {
    // Requests made at the same moment (opening the app starts several) share one refresh
    if (!idToken.busy) {
      const was = auth;
      idToken.busy = authPost('https://securetoken.googleapis.com/v1/token?key=' + encodeURIComponent(cfg.key),
        {grant_type: 'refresh_token', refresh_token: was.refresh}, true).then(j => {
        if (auth !== was) return;                      // logged out (or someone else logged in) meanwhile
        auth = {user: was.user, refresh: j.refresh_token || was.refresh, id: j.id_token, exp: Date.now() + (+j.expires_in || 3600) * 1000};
        setLS('auth', auth);
      }).finally(() => { idToken.busy = null; });
    }
    await idToken.busy;
    if (!auth) throw new AuthError('TOKEN_EXPIRED');
  }
  return auth.id;
}
function friendly(e) {
  const m = String((e && e.message) || e);
  if (/INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND/.test(m)) return 'Wrong username or password.';
  if (/USER_DISABLED/.test(m)) return 'This account has been disabled.';
  if (/TOO_MANY_ATTEMPTS/.test(m)) return 'Too many attempts. Wait a few minutes and try again.';
  if (/EMAIL_EXISTS/.test(m)) return 'That username already exists.';
  if (/WEAK_PASSWORD/.test(m)) return 'The password needs at least 6 characters.';
  if (/ADMIN_ONLY_OPERATION/.test(m)) return 'Creating logins needs the FIREBASE_SERVICE_ACCOUNT setting in Netlify (Firebase sign-up is switched off).';
  if (/^HTTP 40[13]$/.test(m)) return "That change wasn't accepted. If it keeps happening, ask your league's administrator to install the latest database rules.";
  if (/OPERATION_NOT_ALLOWED/.test(m)) return 'Email/password sign-in is not turned on in Firebase.';
  if (/API key|API_KEY/i.test(m)) return 'The Firebase Web API key is not valid.';
  if (e instanceof TypeError || /Failed to fetch|NetworkError|Load failed/i.test(m)) return "Couldn't connect. Check your internet connection and try again.";
  return m;
}

// ---------------------------------------------------------------- database access (Realtime Database REST, signed with the login)
const dbBase = () => cfg.url + '/leagues/' + encodeURIComponent(league);
async function dbCall(method, url, body) {                 // url has no ".json" yet
  const t = await idToken();
  const r = await fetch(url + '.json?auth=' + encodeURIComponent(t), {
    method, headers: body !== undefined ? {'Content-Type': 'application/json'} : {},
    body: body !== undefined ? JSON.stringify(body) : undefined});
  if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
  try { return await r.json(); } catch (e) { return null; }
}
/** The databases this user is tagged for: /access/<username>/leagues/<database> = true */
let accessNote = '';                       // why the last access lookup found nothing (shown on the no-access screen)
async function fetchLeagues() {
  try {
    const m = (await dbCall('GET', cfg.url + '/access/' + encodeURIComponent(auth.user) + '/leagues')) || {};
    accessNote = 'The database returned: ' + JSON.stringify(m) + '.';
    return Object.keys(m).filter(k => m[k] === true).sort(cmp);
  } catch (e) {
    if (e.status === 401 || e.status === 403) { accessNote = 'denied'; return []; }
    throw e;
  }
}
function showNoAccess() {
  $('#naname').textContent = auth.user;
  // Players get a plain sentence; the details of what the database said are only useful to the administrator.
  $('#nadetail').textContent = !isAdmin()
    ? (accessNote === 'denied' ? "The database didn't accept your login. The administrator may need to update the database rules." : '')
    : accessNote === 'denied'
    ? 'The database refused the request (permission denied). The security rules have probably not been published yet, or the account email is not ' + auth.user + DOMAIN + '.'
    : 'Nothing was found at access/' + auth.user + '/leagues with the value true. ' + accessNote + ' Check the path, and that the value is true and not text in quotes.';
  showScreen('noaccess');
}

let queue = Promise.resolve();
const enqueue = fn => { const p = queue.then(fn); queue = p.catch(() => {}); return p; };

function chip() { net.sync = !!chip.bad; showNet(); }   // trouble reaching the league's database: the banner says so
function syncProblem(e) {
  if (e && e.fatal) { logout('Your login expired or the account was disabled. Please log in again.'); return; }
  if (e && (e.status === 401 || e.status === 403)) { recheckAccess(); return; }
  chip.bad = true; chip();
}
// Changes waiting to reach the database, oldest first. Each is sent on its own, so a phone that was
// offline never re-uploads its whole copy over other players' newer picks or brings back deleted ones.
// The copy in memory is the one used while the app is open, so a change still goes out even if the
// phone's storage is too full to keep it.
const outboxes = {};
const outbox = lg => outboxes[lg] || (outboxes[lg] = lsl(lg, 'outbox') || []);
function setOutbox(lg, list) {
  outboxes[lg] = list;
  if (!setlsl(lg, 'outbox', list) && list.length && !setOutbox.warned) {
    setOutbox.warned = true;
    toast("This phone's storage is full. Keep Pick'Em open until your picks have synced.");
  }
}
function syncSend(method, path, body) {
  if (!syncOn()) return;
  const lg = league;
  setOutbox(lg, outbox(lg).concat([{method, path, body}]));
  enqueue(async () => {
    try { await sendOutbox(lg); chip.bad = false; }
    catch (e) { syncProblem(e); }
    chip();
  }).catch(() => {});
}
/** Changes the database has just taken, for 15 seconds: a download that started before one was saved can arrive after
 *  it, and would otherwise put the old pick back on screen until the next download. */
const sentRecently = {};
const recentOps = lg => (sentRecently[lg] = (sentRecently[lg] || []).filter(x => Date.now() - x.t < 15000));
/** Sends queued changes in order. Offline: throws and keeps them. A change the database refuses is dropped. Changes
 *  that had to wait (the phone was offline) get a message once they're in, so you know they made it. */
const waited = new Set();                             // leagues with changes that couldn't be sent at the first try
async function sendOutbox(lg) {
  const sent = [];
  for (let ob = outbox(lg); ob.length; ob = outbox(lg)) {
    const op = ob[0];
    try { await dbCall(op.method, cfg.url + '/leagues/' + encodeURIComponent(lg) + op.path, op.body); recentOps(lg).push({op, t: Date.now()}); sent.push(op); }
    catch (e) {
      if (e.status !== 400 && e.status !== 401 && e.status !== 403) { if (!e.fatal) waited.add(lg); throw e; }
      toast("A change couldn't be saved, so it was undone");
      setTimeout(pull, 0);                          // reload the real data once this finishes
    }
    setOutbox(lg, outbox(lg).slice(1));
  }
  if (waited.delete(lg) && sent.length && lg === league) {
    const w = waitingWords(sent);
    toast(`Back online. ${w.replace(/^./, c => c.toUpperCase())} ${/^your (pick|change)$/.test(w) ? 'is' : 'are'} saved.`);
  }
}
/** Applies a queued change to downloaded data, so a tap made during a download does not flicker away. */
function applyOp(names, map, op) {
  if (op.method === 'PATCH' && !op.path) {        // several changes in one update: {'picks/<week>/<player>/<game>': null, ...}
    for (const [k, v] of Object.entries(op.body || {}))
      applyOp(names, map, {method: v === null ? 'DELETE' : 'PUT', path: '/' + k.split('/').map(encodeURIComponent).join('/'), body: v});
    return;
  }
  const [kind, a, b, c] = op.path.split('/').slice(1).map(decodeURIComponent), del = op.method === 'DELETE';
  if (kind === 'profiles') { if (del) names.delete(a); else names.add(a); }
  else if (kind === 'picks') { const k = b + '|' + a + '|' + c; if (del) delete map[k]; else map[k] = op.body; }
}
const sameMap = (a, b) => { const ka = Object.keys(a); return ka.length === Object.keys(b).length && ka.every(k => b[k] === a[k]); };

/** Every pick in a database. When the administrator hides picks until kickoff (Admin > Pick privacy), the database
 *  won't send other players' picks, so they come through the server, which leaves out the ones for games that haven't
 *  started and lists those games under "hidden" (so the Scorecard can still show who has picked). */
async function picksTree(lg, base, sets) {
  if (!sets.hidePicks) return {picks: (await dbCall('GET', base + '/picks')) || {}, hidden: {}};
  return api('/api/picks', {idToken: await idToken(), league: lg});
}
/** Puts downloaded data in place (with changes still waiting to sync on top) and redraws if anything changed. */
let profilesKnown = false;                            // the player list has come from the database (or was saved on this phone)
function applyRemote(lg, names, sets, tree, hiddenTree) {
  if (lg === league && !profilesKnown) { profilesKnown = true; setTimeout(render); }
  const rk = {}, hk = {};
  for (const [w, byP] of Object.entries(tree || {}))
    for (const [p, byG] of Object.entries(byP || {}))
      for (const [g, ab] of Object.entries(byG || {})) if (typeof ab === 'string') rk[`${p}|${w}|${g}`] = ab;
  for (const [w, byP] of Object.entries(hiddenTree || {}))
    for (const [p, ids] of Object.entries(byP || {}))
      for (const g of ids || []) hk[`${p}|${w}|${g}`] = true;
  recentOps(lg).forEach(x => applyOp(names, rk, x.op));      // just saved, then still waiting to be sent
  outbox(lg).forEach(op => applyOp(names, rk, op));
  const rp = [...names].sort(cmp), setsChanged = JSON.stringify(sets) !== JSON.stringify(lgSettings);
  chip.bad = false;
  if (setsChanged) { lgSettings = sets; setlsl(lg, 'settings', sets); }
  if (!setsChanged && JSON.stringify(rp) === JSON.stringify([...profiles].sort(cmp)) && sameMap(rk, picks) && sameMap(hk, hidden)) { chip(); return 'same'; }
  profiles = rp; picks = rk; hidden = hk;
  profile = myProfile();
  save(); updateHeader(); render(); chip();
  return 'remote';
}
/** Checks the database: the player list and settings every time, and the picks too unless they're streaming in. */
function pull() {
  if (!syncOn()) return Promise.resolve('off');
  const lg = league, base = dbBase();
  return enqueue(async () => {
    try {
      if (lg !== league) return 'stale';
      await sendOutbox(lg);
      const [prof, st] = await Promise.all([dbCall('GET', base + '/profiles'), dbCall('GET', base + '/settings').catch(() => undefined)]);
      const sets = st === undefined ? lgSettings : st || {};          // couldn't read the settings: keep the last ones
      if ((sets.names && sets.names.on) || isAdmin()) {               // the league's team names, when they're in use
        const nm = await dbCall('GET', base + '/names').catch(() => undefined);
        if (nm !== undefined && lg === league && JSON.stringify(nm || {}) !== JSON.stringify(teamNames)) {
          teamNames = nm || {}; setlsl(lg, 'names', teamNames); if (sets === lgSettings) { render(); renderNamesAdmin(); }
        }
      }
      if (sets.hidePicks) closeStream();
      const tree = streaming() ? {picks: stream.tree, hidden: {}} : await picksTree(lg, base, sets);
      if (lg !== league) return 'stale';
      const r = applyRemote(lg, new Set(Object.keys(prof || {})), sets, tree.picks, tree.hidden);
      if (!sets.hidePicks && !stream.es && !stream.timer) openStream();
      return r;
    } catch (e) { syncProblem(e); if (!profilesKnown) { profilesKnown = true; render(); } return 'error'; }
  });
}

// ---- live picks: Firebase sends every change to /leagues/<db>/picks as it happens, so a pick shows up on everyone's
// phone straight away, and the picks aren't all downloaded again every 30 seconds. Not used while picks are hidden
// until kickoff (the database won't send them; /api/picks is checked every 30 seconds instead), in the background,
// or when the browser can't do it.
const stream = {es: null, lg: '', tree: null, timer: 0, fails: 0, soon: 0};
const streaming = () => !!(stream.es && stream.tree && stream.lg === league);
function closeStream() {
  clearTimeout(stream.timer); stream.timer = 0;
  if (stream.es) stream.es.close();
  stream.es = null; stream.tree = null;
}
/** Sets a value at a path ("/2026-2-12/Alex/401") in a copy of the picks; null removes it. Returns the new root. */
function setAt(root, path, v) {
  const ks = path.split('/').filter(Boolean);
  if (!ks.length) return v && typeof v === 'object' ? v : {};
  root = root && typeof root === 'object' ? root : {};
  let o = root;
  for (const k of ks.slice(0, -1)) o = o[k] && typeof o[k] === 'object' ? o[k] : (o[k] = {});
  if (v === null || v === undefined) delete o[ks[ks.length - 1]]; else o[ks[ks.length - 1]] = v;
  return root;
}
async function openStream() {
  closeStream();
  if (!syncOn() || lgSettings.hidePicks || document.hidden || typeof EventSource !== 'function') return;
  const lg = league;
  let tok;
  try { tok = await idToken(); } catch (e) { return; }
  if (lg !== league || stream.es || document.hidden) return;
  const es = new EventSource(dbBase() + '/picks.json?auth=' + encodeURIComponent(tok));
  stream.es = es; stream.lg = lg;
  const onData = merge => e => {
    let m;
    try { m = JSON.parse(e.data); } catch (x) { return; }
    if (!m || typeof m.path !== 'string' || stream.es !== es) return;
    if (merge) for (const [k, v] of Object.entries(m.data || {})) stream.tree = setAt(stream.tree, m.path.replace(/\/$/, '') + '/' + k, v);
    else stream.tree = setAt(stream.tree, m.path, m.data);
    stream.fails = 0;
    clearTimeout(stream.soon);                              // a burst of changes is drawn once
    stream.soon = setTimeout(() => enqueue(async () => {
      if (streaming() && stream.lg === league) applyRemote(league, new Set(profiles), lgSettings, stream.tree, {});
    }), 120);
  };
  es.addEventListener('put', onData(false));
  es.addEventListener('patch', onData(true));
  es.addEventListener('auth_revoked', () => reopenStream(0));       // the login's token expired: reconnect with a new one
  es.addEventListener('cancel', () => { closeStream(); pull(); });  // the database stopped sending (pick privacy or access changed)
  es.onerror = () => { if (es.readyState === 2) reopenStream(); };  // closed for good (otherwise EventSource reconnects itself)
}
function reopenStream(delay) {
  closeStream();
  stream.fails++;
  stream.timer = setTimeout(() => { stream.timer = 0; openStream(); }, delay ?? Math.min(60000, 2000 * 2 ** Math.min(stream.fails, 5)));
}

// ---------------------------------------------------------------- screens, sessions, access
// ESPN has a dark-background logo for nearly every team; for one it doesn't, use the regular logo instead
document.addEventListener('error', e => {
  const i = e.target;
  if (i && i.tagName === 'IMG' && i.src.includes('500-dark') && !i.dataset.fb) { i.dataset.fb = '1'; i.src = i.src.replace('500-dark', '500'); }
}, true);
// ---- Appearance (Settings > Appearance; theme.js applies it before the page draws). On the light page, team logos are
// ESPN's regular versions (the dark-background ones have white outlines that vanish on white).
const THEMES = {dark: 'Dark', light: 'Light', auto: 'Match phone'};
const themeChoice = () => THEMES[LS('theme')] ? LS('theme') : 'dark';
function lightPage() { return document.documentElement.dataset.theme === 'light'; }
/** A team logo for this page's colors: L(url) wherever a logo goes on the page's own background. */
function L(url) { return lightPage() ? lightLogo(url) : url; }
addEventListener('themechange', () => {
  const light = lightPage();
  document.querySelectorAll('img[src*="/teamlogos/"]').forEach(i => {
    if (i.closest('td.pk')) return;                    // the Scorecard's logos sit on white circles either way
    const to = light ? i.src.replace('/500-dark/', '/500/') : i.dataset.fb ? i.src : i.src.replace(/\/500\//, '/500-dark/');
    if (to !== i.src) i.src = to;
  });
});
function showScreen(s) {
  screen = s;
  const sp = $('#splash');                             // the opening screen fades away once there's something to show
  if (sp && !sp.classList.contains('out')) { sp.classList.add('out'); setTimeout(() => sp.remove(), 450); }
  ['login', 'noaccess', 'needemail', 'resetpw', 'app'].forEach(n => $('#' + n).classList.toggle('hide', n !== s));
  $('#hdrright').classList.toggle('hide', s === 'login' || s === 'resetpw');
  $('#appnav').classList.toggle('hide', s !== 'app');
  updateModeSwitch(); updateNamesChip(); checkDuo(); updateBar(); setTitle();
}
/** The database URL and API key come from the site's Netlify settings (/api/config), else from the last
 *  copy saved on this device. */
let vapidKey = LS('vapid') || '';                   // public key for phone notifications (from /api/config)
let deployCtx = LS('ctx') || '';                    // Netlify's deploy context (from /api/config): 'production' is the live site
const testCopy = () => !!deployCtx && deployCtx !== 'production';
/** A deploy preview or branch deploy says so at the top of every screen, with the database it saves to, so a test
 *  copy is never mistaken for the live app (and it's plain when a test copy is still pointed at the live league). */
function showTestBar() {
  const el = $('#testbar');
  el.classList.toggle('hide', !testCopy());
  if (testCopy()) {
    let db = '';
    try { db = new URL(cfg.url).hostname.split('.')[0]; } catch (e) { /* no database yet */ }
    el.textContent = 'Test copy' + (db ? ' \u00B7 saves to ' + db : '');
  }
  measureHeader(); setTitle();
}
async function ensureConfig() {
  try {
    const r = await fetch('/api/config', {cache: 'no-store'});
    if (r.ok) {
      const j = await r.json();
      if (j.databaseUrl && j.apiKey) { cfg = {url: String(j.databaseUrl).trim().replace(/\/+$/, ''), key: String(j.apiKey).trim()}; setLS('cfg', cfg); }
      if (j.vapidPublicKey) { vapidKey = j.vapidPublicKey; setLS('vapid', vapidKey); }
      if (typeof j.admin === 'string') { firstAdmin = j.admin; setLS('admin', firstAdmin); }
      if (typeof j.context === 'string') { deployCtx = j.context; setLS('ctx', deployCtx); showTestBar(); }
    }
  } catch (e) { /* offline: use the saved copy */ }
  return !!(cfg.url && cfg.key);
}
function fillLoginFields() {
  $('#lguser').value = (auth && auth.user) || LS('lastuser') || '';
}
/** Removes this device's saved copy of every database (used on log out and when someone else logs in). */
function clearLocalData() {
  try { Object.keys(localStorage).filter(k => k.startsWith('nflpickem.db.')).forEach(k => localStorage.removeItem(k)); } catch (e) { /* blocked */ }
  for (const k of Object.keys(outboxes)) delete outboxes[k];
  leagues = []; league = ''; setLS('leagues', null); setLS('league', null);
}
async function manualLogout() {
  if (((league && outbox(league).length) || LS(cfpPendingKey())) && !await ask('Log out and lose unsaved picks?',
    "Some of your picks haven't been saved yet because you're offline. If you log out now, they're lost.", {ok: 'Log out', danger: true})) return;
  setLS(cfpPendingKey(), null);
  try {                                              // so the next person on this phone doesn't get your notifications
    const sub = await currentSub();
    if (sub && auth) {
      const id = await subId(sub.endpoint);
      await sub.unsubscribe();
      await Promise.race([dbCall('DELETE', cfg.url + `/push/${encodeURIComponent(auth.user)}/${id}`), new Promise(r => setTimeout(r, 3000))]).catch(() => {});
    }
  } catch (e) { /* offline: the server forgets the phone once pushes to it fail */ }
  clearLocalData(); logout('');
}
function logout(msg) {
  closeStream();
  auth = null; setLS('auth', null);
  profiles = []; picks = {}; hidden = {}; lgSettings = {}; profile = null; games = []; archives = {};
  $('#loginerr').textContent = msg || '';
  $('#lgpass').value = '';
  fillLoginFields();
  showScreen('login');
}
async function doLogin() {
  const err = m => { $('#loginerr').classList.remove('ok'); $('#loginerr').textContent = m; };
  const u = $('#lguser').value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, ''), p = $('#lgpass').value;
  if (!u || !p) { err('Enter your username and password.'); return; }
  if (!(cfg.url && cfg.key) && !(await ensureConfig())) { err("Can't reach the server. Check your connection and try again."); return; }
  if (u !== LS('lastuser')) clearLocalData();        // a different person: start without the last one's data
  setLS('lastuser', u);
  $('#lgbtn').disabled = true; err('Signing in\u2026');
  try {
    await signIn(u, p);
    leagues = await fetchLeagues();
    setLS('leagues', leagues);
  } catch (e) {
    auth = null; setLS('auth', null);
    err(friendly(e)); $('#lgbtn').disabled = false; return;
  }
  err(''); $('#lgpass').value = ''; $('#lgbtn').disabled = false;
  await afterLogin();
}
async function afterLogin() {
  if (!leagues.length) { showNoAccess(); return; }
  await enterLeague(leagues.includes(league) ? league : leagues[0]);
  emailMissing().then(m => { needEmail = m; if (screen === 'app') renderAllSet(); });   // asked for after the first picks, never in the way
}
let needEmail = false;
let checking = false;
/** Opening the app with a saved login: the leagues this login can see may have changed since it was last open (and the
 *  login may have been made an administrator). Checked while the saved copy is already on screen. */
async function refreshAccess() {
  if (auth.user === firstAdmin && !claims().admin) await idToken(true).catch(() => {});   // marked since this login was saved?
  let now2;
  try { now2 = await fetchLeagues(); }
  catch (e) {
    if (e.fatal) logout('Your session ended. Please log in again.');
    return;                                          // offline: carry on with the saved list of databases
  }
  const was = leagues.join('|');
  leagues = now2; setLS('leagues', now2);
  if (screen !== 'app' || now2.join('|') === was) return;
  if (!now2.length) showNoAccess();
  else if (!now2.includes(league)) { toast('Your access to "' + league + '" was removed'); await enterLeague(now2[0]); }
}
async function recheckAccess() {                    // a request was refused: has the tag been removed?
  if (checking || screen !== 'app') return;
  checking = true;
  try {
    const now2 = await fetchLeagues();
    leagues = now2; setLS('leagues', now2);
    if (!now2.length) showNoAccess();
    else if (!now2.includes(league)) { toast('Your access to "' + league + '" was removed'); await enterLeague(now2[0]); }
    else { chip.bad = true; chip(); }
  } catch (e) { /* offline - try again next time */ }
  checking = false;
}
async function enterLeague(id) {
  closeStream();
  league = id; setLS('league', id); autoView();
  profiles = lsl(id, 'profiles') || []; picks = lsl(id, 'picks') || {}; hidden = lsl(id, 'hidden') || {}; lgSettings = lsl(id, 'settings') || {};
  profilesKnown = !!lsl(id, 'profiles');
  teamNames = lsl(id, 'names') || {}; archives = lsl(id, 'archive') || {};
  profile = myProfile();
  showScreen('app');
  if (!isAdmin() && !$('#admin').classList.contains('hide')) showTab('picks');
  animateList = true;
  updateHeader(); chip();
  games = LS('games.' + wk()) || [];
  render();
  loadCfpSettings();
  const synced = pull();                               // the league's players and picks, while ESPN's games load
  if (!loadedOnce) { loadedOnce = true; loadLive(); await loadGames(true); } else await loadGames(false);
  await synced;
  loadArchives();                                      // the defending champion and the Hall of Champions
  setTimeout(() => { if (league === id && screen === 'app') loadSeason(false); }, 2500);   // earlier weeks' results, for the crown
  if (pushOn === null) currentSub().then(sub => { pushOn = !!sub; if (screen === 'app') renderAllSet(); }).catch(() => {});
}

// ---------------------------------------------------------------- games
const anyLive = () => games.some(g => g.state === 'in');
const isComplete = () => games.length > 0 && games.every(g => g.state === 'post');

/** W correct, L wrong, P pending/live, T tie, N no pick */
function outcome(p, g) {
  const pick = picks[pk(p, g.id)];
  if (!pick) return 'N';
  if (g.state !== 'post') return 'P';
  const w = winner(g);
  return w === 'TIE' ? 'T' : pick === w ? 'W' : 'L';
}

/** Offseason: show how the last finished season ended, on its Super Bowl. */
async function goOffseason(yr, cal) {
  let list = periodsFrom(cal, yr);
  if (!(Math.max(0, ...list.map(p => p.end || 0)) < Date.now() && list.some(p => p.end))) {   // that season hasn't been played yet
    yr--;
    try {
      const r = await fetch(`${ESPN}?limit=100&dates=${yr}&seasontype=3&week=1`);
      list = periodsFrom((((await r.json()).leagues || [])[0] || {}).calendar, yr);
    } catch (e) { list = LS('cal.' + yr) || periodsFrom(null, yr); }
  }
  season = yr; offseason = true;
  usePeriods(list); setLS('cal.' + season, PERIODS);
  period = PERIODS[PERIODS.length - 1];
  setLS('curwk', {season, type: period.type, week: period.week, off: true, t: Date.now()});
  updateHeader();
  return loadGames(false);
}
let gamesBusy = false;                                 // a week's games are on their way (placeholders instead of "No games")
async function loadGames(initial) {
  const asked = period;
  gamesBusy = true;
  try {
    const url = initial ? ESPN + '?limit=100'
      : `${ESPN}?limit=100&dates=${season}&seasontype=${period.type}&week=${period.week}`;
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    if (initial) {
      const yr = (j.season && j.season.year) || season;
      const st = j.season && j.season.type;
      const type = (st && typeof st === 'object' ? st.type : st) || 2;
      const week = (j.week && j.week.number) || 1;
      const cal = ((j.leagues || [])[0] || {}).calendar;
      if (type < 1 || type > 3) return goOffseason(yr, cal);
      season = yr; offseason = false;
      usePeriods(periodsFrom(cal, season)); setLS('cal.' + season, PERIODS);
      const p = PERIODS.find(x => x.type === type && x.week === week);
      period = p || PERIODS.find(x => order(x) > type * 100 + week) || PERIODS[PERIODS.length - 1];
      setLS('curwk', {season, type: period.type, week: period.week, t: Date.now()});
      updateHeader();
      if (!p) return loadGames(false);          // a week that isn't picked (the Pro Bowl): show the next one
    } else if (asked !== period) {
      return;                                   // user changed weeks while loading
    }
    const fresh = (j.events || []).map(parseGame).sort(byDate);
    if (wk() === lastKey) {                     // games that just went final while you watched: their picks land with a flourish
      const was = new Set(games.filter(g => g.state === 'post').map(g => g.id));
      for (const g of fresh) if (g.state === 'post' && !was.has(g.id)) landing.add(g.id);
      if (landing.size) {
        setTimeout(() => landing.clear(), 2000);
        const mineNow = fresh.filter(g => landing.has(g.id) && picks[pk(profile, g.id)]);
        if (mineNow.length && !document.hidden) haptic(mineNow.some(g => picks[pk(profile, g.id)] === winner(g)) ? 'success' : 'error');
      }
    }
    games = fresh; gamesBusy = false;
    setLS('games.' + wk(), games);
    showWeekDates();
    lastFetch = Date.now();
    net.games = false; showNet();
    const same = wk() === lastKey, before = wasComplete;
    render();
    prefetchSoon();
    const done = isComplete();
    if (done) autoArchive();                    // the Super Bowl just finished: the season saves itself
    // The week just finished while you were watching the Picks tab: show the results. Never from another tab or
    // the CFP page (it used to open the Scorecard on top of the CFP page, or pull you off Profile mid-typing).
    if (same && done && !before && mode === 'nfl' && !$('#picks').classList.contains('hide')) showTab('score');
    wasComplete = done; lastKey = wk();
  } catch (e) {
    net.games = true; showNet();
    const saved = LS('games.' + wk());
    gamesBusy = false;
    if (saved && (saved.length || !games.length)) { games = saved; render(); }
  } finally { if (gamesBusy && asked === period) { gamesBusy = false; if (!games.length) render(); } }
}

/** Weeks next to the one on screen, fetched ahead while nothing else is happening (and as a finger or the mouse heads
 *  for an arrow), so the arrows open them with their games already there instead of placeholders. A finished week
 *  that's already on this phone isn't fetched again. */
const ahead = new Map();                              // week -> when it was last fetched ahead
async function prefetchWeek(i) {
  const p = PERIODS[i];
  if (!p || document.hidden || navigator.onLine === false) return;
  const key = `${season}-${p.type}-${p.week}`, saved = LS('games.' + key);
  if (key === wk() || Date.now() - (ahead.get(key) || 0) < 10 * 60e3) return;
  if (saved && saved.length && saved.every(g => g.state === 'post')) return;
  ahead.set(key, Date.now());
  try {
    const r = await fetch(`${ESPN}?limit=100&dates=${season}&seasontype=${p.type}&week=${p.week}`);
    if (!r.ok) return;
    const list = ((await r.json()).events || []).map(parseGame).sort(byDate);
    if (key !== wk()) setLS('games.' + key, list);   // the week on screen is loadGames' to keep
  } catch (e) { ahead.delete(key); }
}
function prefetchSoon() {
  clearTimeout(prefetchSoon.h);
  prefetchSoon.h = setTimeout(() => {
    const i = PERIODS.indexOf(period), go = () => { prefetchWeek(i + 1); prefetchWeek(i - 1); };
    if (window.requestIdleCallback) requestIdleCallback(go, {timeout: 4000}); else go();
  }, 1500);
}
['pointerenter', 'touchstart', 'focus'].forEach(t => {
  $('#wkprev').addEventListener(t, () => prefetchWeek(PERIODS.indexOf(period) - 1), {passive: true});
  $('#wknext').addEventListener(t, () => prefetchWeek(PERIODS.indexOf(period) + 1), {passive: true});
});

// ---------------------------------------------------------------- matchup stats (ESPN game summary)
// Before kickoff ESPN's summary has each team's season averages, season leaders, its win prediction and
// the last five results. Only the parts used are kept, on this device, refreshed every 6 hours.
const STATS = [  // [ESPN name, label, true when a higher number is better]
  ['totalPointsPerGame', 'Points per game', true], ['totalPointsPerGameAllowed', 'Points allowed', false],
  ['yardsPerGame', 'Total yards', true], ['yardsPerGameAllowed', 'Yards allowed', false],
  ['passingYardsPerGame', 'Passing yards', true], ['rushingYardsPerGame', 'Rushing yards', true],
  ['passingYardsPerGameAllowed', 'Pass yards allowed', false], ['rushingYardsPerGameAllowed', 'Rush yards allowed', false]];
const LEADERS = [['passingYards', 'Passing'], ['rushingYards', 'Rushing'], ['receivingYards', 'Receiving']];
const SUM_TTL = 6 * 3600e3, sumBusy = new Set(), sumFail = new Map();   // sumFail: game id -> when it last failed
function readSummary(j) {
  const d = {stats: {}, leaders: {}, last5: {}, prob: null};
  for (const t of (j.boxscore && j.boxscore.teams) || []) {
    const o = {};
    for (const x of t.statistics || []) o[x.name] = x.displayValue;
    if (STATS.some(([n]) => o[n] !== undefined)) d.stats[t.team.abbreviation] = o;   // season averages only exist before kickoff
  }
  for (const t of j.leaders || []) {
    d.leaders[t.team.abbreviation] = (t.leaders || []).filter(c => LEADERS.some(([n]) => n === c.name) && c.leaders && c.leaders[0])
      .map(c => ({cat: c.name, who: (c.leaders[0].athlete || {}).shortName || '', line: c.leaders[0].displayValue || ''}));
  }
  for (const t of j.lastFiveGames || [])             // oldest to newest
    d.last5[t.team.abbreviation] = [...(t.events || [])].sort((a, b) => String(a.gameDate).localeCompare(String(b.gameDate))).map(e => e.gameResult).filter(Boolean);
  const pr = j.predictor;
  if (pr && pr.homeTeam && pr.awayTeam) d.prob = {home: +pr.homeTeam.gameProjection || 0, away: +pr.awayTeam.gameProjection || 0};
  const pc = (j.pickcenter || [])[0];
  if (pc && (pc.details || pc.overUnder)) d.odds = {line: pc.details || '', ou: pc.overUnder || '', by: (pc.provider && pc.provider.name) || ''};
  const RANK = {Out: 0, 'Injured Reserve': 0, Doubtful: 1, Questionable: 2};
  d.inj = {};
  for (const t of j.injuries || []) d.inj[t.team.abbreviation] = (t.injuries || [])
    .map(i => ({st: i.status || '', who: (i.athlete || {}).displayName || '', pos: (((i.athlete || {}).position) || {}).abbreviation || '', what: ((i.details || {}).type) || ''}))
    .filter(i => i.who && i.st in RANK).sort((a, b) => RANK[a.st] - RANK[b.st]).slice(0, 5);
  return d;
}
const summaryOf = g => { const c = LS('sum.' + g.id); return c && c.d; };
async function loadSummary(g) {
  const c = LS('sum.' + g.id);
  if (sumBusy.has(g.id) || (c && (g.state !== 'pre' || Date.now() - c.t < SUM_TTL))) return;
  if (g.state !== 'pre') return;                      // after kickoff ESPN only has that game's stats
  if (Date.now() - (sumFail.get(g.id) || 0) < 60000) return;   // wait a minute before trying again
  sumBusy.add(g.id);
  try {
    const r = await fetch(ESPN.replace('/scoreboard', '/summary') + '?event=' + encodeURIComponent(g.id));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    setLS('sum.' + g.id, {t: Date.now(), d: readSummary(await r.json())}); sumFail.delete(g.id);
    if (games.some(x => x.id === g.id)) renderPicks();
    if (sheetGame === g.id && sheetOpen()) $('#sheetbody').innerHTML = matchupHtml(g);
  } catch (e) { sumFail.set(g.id, Date.now()); }               // offline: show what is saved
  sumBusy.delete(g.id);
  if (sumFail.has(g.id) && games.some(x => x.id === g.id)) renderPicks();
}
async function loadSummaries(list) {               // a few at a time, for the stats on the full list
  const todo = list.filter(g => g.state === 'pre');
  for (let i = 0; i < todo.length; i += 3) await Promise.all(todo.slice(i, i + 3).map(loadSummary));
}
/** Forgets ESPN data this phone no longer needs: matchup and college stats more than three weeks old, and games from
 *  seasons before last season (Standings downloads them again if an old season is opened). */
function pruneCaches() {
  try {
    for (const k of Object.keys(localStorage)) {
      if (/^nflpickem\.(sum|csum|cfbt)\./.test(k)) {
        let v = null; try { v = JSON.parse(localStorage.getItem(k)); } catch (e) { /* unreadable: remove it */ }
        if (!v || !(Date.now() - v.t <= 21 * 86400e3)) localStorage.removeItem(k);
      } else if (k.startsWith('nflpickem.games.') && +k.slice(16, 20) < season - 1) localStorage.removeItem(k);
    }
  } catch (e) { /* blocked */ }
}

// ---------------------------------------------------------------- picks + profiles
function pick(gid, abbr) {
  const g = games.find(x => x.id === gid);
  if (!g || !profile) return;
  if (!mine(profile)) { toast(myProfile() ? 'You can only make picks for yourself' : 'Ask the administrator to add your name to the list'); return; }
  if (isOut(profile)) { toast("You're set aside in this league. Ask the administrator to bring you back."); return; }
  if (g.state !== 'pre' || Date.parse(g.date) <= Date.now()) { toast('Picks lock at kickoff'); return; }
  const k = pk(profile, gid);
  if (picks[k] === abbr) { toast(`${abbr} is your pick. Tap the other team to change it.`); return; }
  const lastOne = !picks[k] && toPick().length === 1, fromWizard = picksViewNow() === 'one';
  picks[k] = abbr;
  if (lastOne) autoView();                             // all picked: Picks shows All games from here
  save();
  syncSend('PUT', `/picks/${wk()}/${encodeURIComponent(profile)}/${gid}`, abbr);
  render();
  if (lastOne) { allSetFx(); if (fromWizard) showPicksTop(); }
}
async function deleteProfile(name) {
  if (!isAdmin() || !name || !profiles.includes(name)) return;
  const u = name.toLowerCase(), lg = league, login = /^[a-z0-9_-]+$/.test(u) && u !== auth.user;
  // A login that plays in no other league can be deleted with them (its email address and notification settings too)
  let last = false;
  if (login) try {
    const tags = (await dbCall('GET', cfg.url + '/access/' + encodeURIComponent(u) + '/leagues')) || {};
    last = tags[lg] === true && !Object.keys(tags).some(k => k !== lg && tags[k] === true);
  } catch (e) { /* offline: just the access tag, as before */ }
  const check = !login ? {} : last ? {check: `Also delete the login "${u}", with its email address and notification settings (it isn't in another league)`, checked: true}
    : {check: `Also stop the login "${u}" from seeing "${lg}"`, checked: true};
  const yes = await ask(`Remove ${name}?`, `${name} comes off the list and all of their picks are deleted.`, {ok: 'Remove', danger: true, ...check});
  if (!yes || lg !== league || !profiles.includes(name)) return;
  if (login && yes.checked && last)
    enqueue(async () => api('/api/admin-remove-login', {idToken: await idToken(), user: u, league: lg}).catch(async e => {
      if (e.status !== 503 && e.status !== 404) throw e;           // the server can't yet: at least take the access away
      await dbCall('DELETE', cfg.url + '/access/' + encodeURIComponent(u) + '/leagues/' + encodeURIComponent(lg));
      throw new Error(`"${u}" can no longer see "${lg}". Deleting the login itself needs FIREBASE_SERVICE_ACCOUNT in Netlify.`);
    }).then(() => toast(`The login "${u}" was deleted`), e => toast(friendly(e))));
  else if (login && yes.checked)
    enqueue(() => dbCall('DELETE', cfg.url + '/access/' + encodeURIComponent(u) + '/leagues/' + encodeURIComponent(lg)))
      .then(() => { toast(`"${u}" can no longer see "${lg}"`); adminLog(`Removed "${u}"'s access to ${lg}`); }, e => toast(friendly(e)));
  adminLog(`Removed "${name}" from ${lg} (their picks were deleted)`);
  // Everything in the league goes in one update: the player, their picks and whether they were set aside
  const gone = {['profiles/' + name]: null};
  for (const k of [...Object.keys(picks), ...Object.keys(hidden)]) {     // hidden: picks for games that haven't started
    if (k.startsWith(name + '|')) {
      const [p, w, g] = k.split('|');
      gone[`picks/${w}/${p}/${g}`] = null;
      delete picks[k]; delete hidden[k];
    }
  }
  if (isOut(name)) gone['settings/inactive/' + name] = null;
  syncSend('PATCH', '', gone);
  enqueue(async () => dbCall('DELETE', `${cfg.url}/cfp/${(await cfpCore()).cfpSeason()}/brackets/${encodeURIComponent(lg)}/${encodeURIComponent(name)}`)).catch(() => {});   // and their CFP bracket
  profiles = profiles.filter(p => p !== name);
  profile = myProfile();
  save(); updateHeader(); render();
}

/** Administrator: creates a username and password, gives it the current database, and adds it to the list. */
async function createLogin() {
  const msg = m => { $('#nuerr').textContent = m; };
  const raw = $('#nuuser').value.trim().toLowerCase(), u = raw.replace(/[^a-z0-9_-]/g, ''), p = $('#nupass').value, lg = league;
  if (!u || u !== raw) { msg('Usernames can only use letters, numbers, - and _.'); return; }
  if (p.length < 6) { msg('The password needs at least 6 characters.'); return; }
  $('#nubtn').disabled = true; msg('Creating…');
  try {
    let existed = false;
    try {
      try { await api('/api/admin-create-login', {idToken: await idToken(), user: u, password: p}); }
      catch (e) {
        if (!/FIREBASE_SERVICE_ACCOUNT|isn't set up for this/.test(e.message)) throw e;
        // the server isn't set up for it yet: fall back to Firebase sign-up (needs sign-up switched on)
        await authPost('https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=' + encodeURIComponent(cfg.key),
          {email: u + DOMAIN, password: p, returnSecureToken: false});
      }
    } catch (e) {
      if (!/EMAIL_EXISTS/.test(e.message)) throw e;
      if (!await ask(`"${u}" already has a login`, `Its password was not changed. Give that login access to "${lg}" anyway?`, {ok: 'Give access'})) { msg(''); return; }
      existed = true;
    }
    await dbCall('PUT', cfg.url + '/access/' + encodeURIComponent(u) + '/leagues/' + encodeURIComponent(lg), true);
    adminLog(`Gave "${u}" access to ${lg}`);
    if (lg === league && !profiles.some(x => x.toLowerCase() === u)) {
      const n = u.charAt(0).toUpperCase() + u.slice(1);
      profiles.push(n); profiles.sort(cmp); save();
      syncSend('PUT', '/profiles/' + encodeURIComponent(n), true);
      updateHeader(); render();
    }
    $('#nuuser').value = ''; $('#nupass').value = newPassword();
    msg(existed ? `"${u}" already had a login, and is now in ${lg}.` : `Added ${u}. Send them their login details:`);
    $('#numsg').value = loginMessage(u, existed ? '' : p, lg);
    $('#nudone').classList.remove('hide');
  } catch (e) { msg(friendly(e)); }
  finally { $('#nubtn').disabled = false; }
}
/** An easy-to-type starting password, e.g. huddle-maple-42 (players can change it on their Profile). */
function newPassword() {
  const words = ['eagle', 'tiger', 'river', 'maple', 'comet', 'blitz', 'field', 'huddle', 'punt', 'kickoff', 'score', 'rookie', 'pylon', 'endzone', 'sunday', 'bowl'];
  const r = new Uint32Array(3); crypto.getRandomValues(r);
  return `${words[r[0] % words.length]}-${words[r[1] % words.length]}-${10 + r[2] % 90}`;
}
/** The message the administrator sends a new player. */
function loginMessage(u, p, lg) {
  const url = location.origin + '/';
  return `You're in the "${lg}" NFL Pick'Em league!\n\nOpen ${url} and log in:\nUsername: ${u}\n` +
    (p ? `Password: ${p}\n(You can change it in Settings: tap your picture at the top right.)\n` : 'Password: the one you already use for Pick\'Em\n') +
    `\nOn iPhone, open the link in Safari, tap Share, then Add to Home Screen, so it opens like an app and can send you reminders.`;
}
async function copyLoginMessage() {
  const t = $('#numsg');
  try {
    await navigator.clipboard.writeText(t.value);
    const sw = $('#nucopy .swap'); swapIn(sw, `${ic('check')} Copied`); setTimeout(() => swapIn(sw, 'Copy login details'), 2200);
    toast('Copied. Paste it into a text or email.');
  }
  catch (e) { t.focus(); t.select(); toast('Select the message and copy it'); }
}

// ---------------------------------------------------------------- rendering
/** Updates the header (your name, the week and its arrows), the tabs and the Admin page. */
function updateHeader() {
  const me = myProfile() || (auth ? auth.user : '');
  $('#mename').textContent = me ? `Signed in as ${me}` : '';
  $('#meav').textContent = (me || '?').charAt(0).toUpperCase();
  $('#meav').style.setProperty('--pc', playerColor(me || '?'));
  const i = PERIODS.indexOf(period);
  $('#wklabel').textContent = shortLabel(period.label);
  showWeekDates();
  $('#wkprev').disabled = i <= 0;
  $('#wknext').disabled = i >= PERIODS.length - 1;
  moveTabIndicator(); setTitle();
  renderAdmin();
}
const curTab = () => TABS.find(n => !$('#' + n).classList.contains('hide')) || lastTab;
/** The top bar's middle: the week on the NFL pages that have weeks, otherwise the page's name. */
function updateBar() {
  const inApp = screen === 'app', t = curTab();
  const weekly = inApp && mode === 'nfl' && (t === 'picks' || t === 'score' || t === 'stand');
  $('#weeknav').classList.toggle('hide', !weekly);
  const title = !inApp ? '' : mode === 'cfp' ? ({live: 'Live', top: 'Top 25', br: 'Bracket', lb: 'Standings'}[cfp.tab] || '')
    : t === 'live' ? 'Live' : t === 'prof' || t === 'admin' ? 'Settings' : '';
  $('#bartitle').textContent = title; $('#bartitle').classList.toggle('hide', weekly || !title);
  $('#acctbtn').classList.toggle('on', inApp && mode === 'nfl' && (t === 'prof' || t === 'admin'));
}
/** The browser's title follows the page: "Week 13 · Picks · Pick'Em". */
function setTitle() {
  const t = curTab(), names = {live: 'Live', picks: 'Picks', score: 'Scorecard', stand: 'Standings', prof: 'Settings', admin: 'Settings'};
  const parts = screen !== 'app' ? [] : mode === 'cfp' ? [({live: 'Live', top: 'Top 25', br: 'Bracket', lb: 'Standings'}[cfp.tab] || ''), 'CFP']
    : [t === 'picks' || t === 'score' ? period.label : '', names[t] || ''];
  document.title = (testCopy() ? 'TEST \u00B7 ' : '') + [...parts.filter(Boolean), "Pick'Em"].join(' \u00B7 ');
}
/** The mark: back to this week's picks, from anywhere. */
function goHome() {
  if (screen !== 'app') return;
  if (mode === 'cfp') setMode('nfl');
  const now = PERIODS.findIndex(p => `${season}-${p.type}-${p.week}` === live.key);
  if (now >= 0 && PERIODS[now] !== period) setPeriod(now, now > PERIODS.indexOf(period) ? 1 : -1);
  resetWizard(); autoView(); showTab('picks'); window.scrollTo(0, 0);
}
/** The dates under the week's name, and the week button's name to match ("Week 13, Nov 27–Dec 1. Choose a week"). */
function showWeekDates() {
  const d = weekDates();
  $('#wkdates').textContent = d;
  $('#wkmid').setAttribute('aria-label', `${spoken(shortLabel(period.label), d)}. Choose a week`);
}
function weekDates() {
  const d = games.map(g => Date.parse(g.date)).filter(x => !isNaN(x));
  if (!d.length) return '';
  const f = t => new Date(t).toLocaleDateString([], {month: 'short', day: 'numeric'});
  const lo = new Date(Math.min(...d)), hi = new Date(Math.max(...d)), a = f(lo), b = f(hi);
  if (a === b) return a;                               // "Nov 25–30" in one month, "Nov 29–Dec 3" across two
  return lo.getMonth() === hi.getMonth() ? a + '\u2013' + hi.getDate() : a + '\u2013' + b;
}
function setPeriod(i, dir) {
  if (i < 0 || i >= PERIODS.length || PERIODS[i] === period) return;
  period = PERIODS[i];
  resetWizard(); autoView(); animateList = true;
  games = LS('games.' + wk()) || [];
  updateHeader();
  const m = $('#wkmid'); m.classList.remove('slide-l', 'slide-r'); void m.offsetWidth; m.classList.add(dir > 0 ? 'slide-l' : 'slide-r');
  animTables(); gamesBusy = !games.length;
  render(); loadGames(false);
}
// ---------------------------------------------------------------- administrator: reminder emails
let emails = {};                                     // username -> address (only the administrator can read these)
async function loadEmails() {
  try { emails = (await dbCall('GET', cfg.url + '/emails')) || {}; } catch (e) { emails = null; }
  renderEmails();
}
function renderEmails() {
  const box = $('#elist');
  if (!isAdmin() || box.contains(document.activeElement)) return;      // don't redraw while typing
  if (emails === null) { box.innerHTML = '<li style="color:var(--muted)">Couldn\'t load emails. Publish the latest database rules, then reopen this tab.</li>'; return; }
  box.innerHTML = profiles.length ? profiles.map(p => {
    const u = p.toLowerCase(), ok = /^[a-z0-9_-]+$/.test(u);
    return `<li><span class="av">${esc(p.charAt(0).toUpperCase())}</span><span class="nm">${esc(p)}</span>` +
      `<input type="email" inputmode="email" autocapitalize="off" autocorrect="off" spellcheck="false" data-email="${esc(u)}" value="${esc(emails[u] || '')}" ` +
      `placeholder="${ok ? 'name@example.com' : 'not a username'}"${ok ? '' : ' disabled'} aria-label="Email for ${esc(p)}"></li>`;
  }).join('') : '<li style="color:var(--muted)">Add players first.</li>';
}
async function saveEmail(input) {
  const u = input.dataset.email, v = input.value.trim();
  if (v && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { toast("That email address doesn't look right"); return; }
  if ((emails || {})[u] === v || (!v && !(emails || {})[u])) return;
  try {
    await dbCall(v ? 'PUT' : 'DELETE', cfg.url + '/emails/' + encodeURIComponent(u), v || undefined);
    if (emails) { if (v) emails[u] = v; else delete emails[u]; }
    input.classList.add('saved'); toast(v ? 'Email saved' : 'Email removed');
    adminLog(v ? `Changed ${u}'s email` : `Removed ${u}'s email`);
  } catch (e) { toast(friendly(e)); }
}
const periodName = key => { const [, t, w] = key.split('-').map(Number); const p = PERIODS.find(x => x.type === t && x.week === w); return p ? p.label : key; };
async function loadMailLog() {
  try {
    const sent = (await dbCall('GET', cfg.url + '/mail/sent')) || {}, items = [];
    for (const [wkey, kinds] of Object.entries(sent))
      for (const [kind, who] of Object.entries(kinds || {})) { const t = Object.values(who || {}); items.push({wkey, kind, n: t.length, t: Math.max(...t)}); }
    items.sort((a, b) => b.t - a.t);
    $('#maillast').textContent = items.length ? 'Last sent: ' + items.slice(0, 3).map(i => `${periodName(i.wkey)} ${i.kind === 'done' ? 'results' : 'reminder'} to ${i.n} ` +
      `(${new Date(i.t).toLocaleString([], {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'})})`).join(' \u2022 ') : 'No reminder emails have been sent yet.';
  } catch (e) { $('#maillast').textContent = ''; }
}
async function sendTestEmail() {
  const b = $('#testmail'), m = $('#mailmsg');
  b.disabled = true; m.style.color = 'var(--muted)'; m.textContent = 'Sending\u2026';
  try {
    const r = await fetch('/api/test-email', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({idToken: await idToken()})});
    const j = await r.json().catch(() => ({error: `The email service isn't deployed yet (HTTP ${r.status}).`}));
    if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
    m.style.color = 'var(--green)'; m.textContent = `Sent to ${j.to}. Check that inbox (and its spam folder).`;
  } catch (e) { m.style.color = ''; m.textContent = e.message; }
  b.disabled = false;
}

// ---------------------------------------------------------------- administrator: activity log
function adminLog(what) {
  if (!isAdmin()) return;
  dbCall('POST', cfg.url + '/log', {t: Date.now(), who: auth.user, what: String(what).slice(0, 300)}).catch(() => {});
}
async function loadActivity() {
  const box = $('#alog');
  loadProblems();
  try {
    const all = Object.values((await dbCall('GET', cfg.url + '/log')) || {}).filter(e => e && e.t).sort((a, b) => b.t - a.t).slice(0, 40);
    box.innerHTML = all.length ? all.map(e => `<li><small>${esc(new Date(e.t).toLocaleString([], {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}))}</small>` +
      `<span>${esc(e.what)}</span></li>`).join('') : '<li class="muted">No admin changes in the last 6 months.</li>';
  } catch (e) { box.innerHTML = '<li class="muted">Publish the latest database rules to see activity.</li>'; }
}

/** Errors phones and the scheduled job reported in the last 14 days (/errors, written by the server: /api/report). */
async function loadProblems() {
  const box = $('#plog');
  try {
    const all = Object.values((await dbCall('GET', cfg.url + '/errors')) || {}).filter(e => e && e.t).sort((a, b) => (b.last || b.t) - (a.last || a.t)).slice(0, 30);
    box.innerHTML = all.length ? all.map(e => `<li><small>${esc(new Date(e.last || e.t).toLocaleString([], {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}))}</small>` +
      `<span>${esc(e.where === 'server' ? '' : 'In the app' + (e.page ? ` (${e.page})` : '') + ': ')}${esc(e.what)}${e.n > 1 ? ` <b class="times">×${e.n}</b>` : ''}</span></li>`).join('')
      : '<li class="muted">No problems in the last 14 days.</li>';
  } catch (e) { box.innerHTML = '<li class="muted">Install the latest database rules to see problems.</li>'; }
}

// ---------------------------------------------------------------- administrator: backups
// The scheduled job saves a copy of every league once a day and keeps them for 30 days (netlify/functions/lib/backup.mjs).
// The list comes from /backupIndex (administrators can read it); restoring goes through the server.
let backups = null;                                   // /backupIndex, or 'rules' (the rules are out of date), 'offline'
const backupList = () => backups && typeof backups === 'object' ? Object.entries(backups).filter(([, e]) => e && e.t).sort((a, b) => b[1].t - a[1].t) : [];
const ago = t => {
  const d = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86400e3);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago';
};
const bkWhen = t => {
  const d = new Date(t), a = ago(t), time = d.toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'});
  return a === 'today' || a === 'yesterday' ? `${a.replace(/^./, c => c.toUpperCase())}, ${time}` : `${d.toLocaleDateString([], {weekday: 'short', month: 'short', day: 'numeric'})}, ${time}`;
};
const bkWho = e => e.by === 'auto' ? 'Daily copy' : e.by !== 'restore' ? 'Saved by ' + e.by
  : e.before && e.before.lg ? `Saved before ${e.before.lg} was restored to ${bkWhen(Date.parse(e.before.from)).replace(/^(Today|Yesterday)/, s => s.toLowerCase())}` : 'Saved before a restore';
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
const picksNow = () => Object.keys(picks).length + Object.keys(hidden).length;   // with pick privacy on, some are hidden
/** The weekly copies kept outside Firebase (Netlify Blobs), listed by the server. Asked at most every 5 minutes. */
let offsite = null, offsiteAt = 0;
async function loadOffsite() {
  if (!isAdmin() || Date.now() - offsiteAt < 300e3) { renderOffsite(); return; }
  offsiteAt = Date.now();
  try { offsite = await api('/api/admin-backup', {idToken: await idToken(), action: 'offsite'}); }
  catch (e) { offsite = {error: e.status ? e.message : "Can't check them right now."}; offsiteAt = 0; }
  renderOffsite();
}
const kb = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
function renderOffsite() {
  const st = $('#osstate'), box = $('#oslist');
  if (!offsite) { st.textContent = 'Checking…'; box.replaceChildren(); return; }
  if (offsite.error || !offsite.ready) {
    st.textContent = offsite.error || 'Once a week a copy is also saved outside Firebase, in Netlify. That starts once the app is published on Netlify.';
    box.replaceChildren(); return;
  }
  const list = offsite.copies || [];
  st.textContent = `Once a week a copy is also saved outside Firebase, in Netlify, in case the database itself is lost. The newest ${offsite.keep || 4} are kept.` +
    (list.length ? ' Download one to keep it on your computer too.' : ' The first one is saved within the hour.');
  box.innerHTML = list.map(c => {
    const L = (c.leagues || {})[league];
    return `<li><div class="bkwhat"><b>${esc(bkWhen(c.t))}</b><span>Weekly copy${c.size ? ' · ' + kb(c.size) : ''}</span>` +
      `<small>${L ? esc(`${plural(L.players, 'player')} · ${plural(L.picks, 'pick')} in ${league}`) : 'Every league'}</small></div>` +
      `<button type="button" class="iconbtn" data-osdl="${esc(c.id)}" aria-label="Download the copy outside Firebase from ${esc(bkWhen(c.t))}">${ic('download')}</button></li>`;
  }).join('');
}
async function downloadOffsite(id, btn) {
  const m = $('#bkmsg');
  btn.disabled = true; m.classList.remove('ok'); m.textContent = 'Downloading…';
  try {
    const {data} = await api('/api/admin-backup', {idToken: await idToken(), action: 'offsite-get', id});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], {type: 'application/json'}));
    a.download = `pickem-offsite-${id.replace(/[^\dT]/g, '').replace('T', '-')}.json`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    m.classList.add('ok'); m.textContent = 'Downloaded. Keep it somewhere safe: it has every league and player emails.';
  } catch (e) { m.textContent = e.message; }
  btn.disabled = false;
}
async function loadBackups() {
  if (!isAdmin()) return;
  loadOffsite();
  try { backups = (await dbCall('GET', cfg.url + '/backupIndex')) || {}; }
  catch (e) { backups = e.status === 401 || e.status === 403 ? 'rules' : 'offline'; }
  renderBackups(); renderSetValues();
}
function renderBackups() {
  const box = $('#bklist'), st = $('#bkstate'), list = backupList(), nowPicks = picksNow();
  $('#bknow').classList.toggle('hide', backups === 'rules');
  if (backups === 'rules' || backups === 'offline' || backups === null) {
    st.textContent = backups === 'rules' ? 'Install the latest database rules (Settings > Database rules) to turn on backups.'
      : backups === 'offline' ? "Can't check the backups right now." : 'Checking…';
    box.replaceChildren(); return;
  }
  st.textContent = 'A copy of every league is saved once a day and kept for 30 days.' + (list.length ? '' : ' The first one is saved within a day, or tap Back up now.');
  box.innerHTML = list.map(([id, e]) => {
    const L = (e.leagues || {})[league], d = L ? L.picks - nowPicks : 0;
    const detail = L ? `${plural(L.players, 'player')} · ${plural(L.picks, 'pick')}${d ? ` (${Math.abs(d).toLocaleString()} ${d < 0 ? 'fewer' : 'more'} than now)` : ''}`
      : `${esc(league)} wasn't in this copy`;
    return `<li><div class="bkwhat"><b>${esc(bkWhen(e.t))}</b><span>${esc(bkWho(e))}</span><small>${L ? esc(detail) : detail}</small></div>` +
      `<button type="button" class="btn alt" data-bkrestore="${esc(id)}"${L ? '' : ' disabled'}>Restore</button>` +
      `<button type="button" class="iconbtn" data-bkdl="${esc(id)}" aria-label="Download the copy from ${esc(bkWhen(e.t))}">${ic('download')}</button></li>`;
  }).join('');
}
async function backupNow() {
  const b = $('#bknow'), m = $('#bkmsg');
  b.disabled = true; m.classList.remove('ok'); m.textContent = 'Saving a copy…';
  try {
    const j = await apiOnce('backup', '/api/admin-backup', {idToken: await idToken(), action: 'now'});
    m.classList.add('ok'); m.textContent = j.repeat ? 'Saved already, from your last tap. Every league is in it.' : 'Saved. Every league is in it.';
    await loadBackups();
  } catch (e) { m.textContent = e.message; }
  b.disabled = false;
}
function askRestore(id) {
  const e = (backups || {})[id], L = e && (e.leagues || {})[league];
  if (!L) return;
  const lost = picksNow() - L.picks;
  openSheet('Restore this copy?', `<div class="bkask"><p><b>${esc(league)}</b> goes back to how it was <b>${esc(bkWhen(e.t).replace(/^(Today|Yesterday)/, s => s.toLowerCase()))}</b>: ` +
    `its players, picks, settings, team names, season archive and CFP brackets. Anything changed since then is undone` +
    (lost > 0 ? `, including ${plural(lost, 'pick')} made since` : '') + `. Other leagues aren't touched.</p>` +
    `<p class="muted">A copy of everything as it is now is saved first, so you can undo this by restoring that copy.</p>` +
    `<div class="row"><button type="button" class="btn danger" data-bkgo="${esc(id)}">Restore</button><button type="button" class="btn alt" data-bkno>Cancel</button></div>` +
    `<div class="err" id="bkgomsg" role="status"></div></div>`);
}
async function restoreBackup(id, btn) {
  const m = $('#bkgomsg');
  btn.disabled = true; m.classList.remove('ok'); m.textContent = 'Restoring…';
  try {
    await apiOnce('restore.' + id + '.' + league, '/api/admin-backup', {idToken: await idToken(), action: 'restore', id, league});
    closeSheet();
    toast(`Restored ${league} to ${bkWhen(backups[id].t).replace(/^(Today|Yesterday)/, s => s.toLowerCase())}`);
    adminRefreshAfterRestore();
  } catch (e) { m.textContent = e.message; btn.disabled = false; }
}
/** After a restore: the league's players, picks and settings from the database again, brackets next time they show. */
function adminRefreshAfterRestore() {
  if (streaming()) closeStream();                     // reopened by pull(), with the restored picks
  pull().then(() => { renderAdmin(); renderSetValues(); });
  cfp.at = 0; cfp.mine = null;
  loadArchives(); loadBackups(); loadActivity();
}
async function downloadBackup(id, btn) {
  const m = $('#bkmsg');
  btn.disabled = true; m.classList.remove('ok'); m.textContent = 'Downloading…';
  try {
    const copy = await dbCall('GET', cfg.url + '/backups/' + encodeURIComponent(id));
    if (!copy) throw new Error('That copy is no longer there.');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({savedAt: new Date(copy.t).toISOString(), ...copy.data}, null, 1)], {type: 'application/json'}));
    a.download = `pickem-backup-${id.replace(/[^\dT]/g, '').replace('T', '-')}.json`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    m.classList.add('ok'); m.textContent = 'Downloaded. Keep it somewhere safe: it has every league and player emails.';
  } catch (e) { m.textContent = e.status === 401 || e.status === 403 ? 'Install the latest database rules first.' : friendly(e); }
  btn.disabled = false;
}

// ---------------------------------------------------------------- administrator: databases and renaming
async function createDatabase() {
  const m = $('#newdbmsg'), name = $('#newdb').value.trim();
  m.classList.remove('ok');
  if (!/^[A-Za-z0-9 _-]{1,30}$/.test(name)) { m.textContent = 'Use up to 30 letters, numbers, spaces, - or _.'; return; }
  if (leagues.some(l => l.toLowerCase() === name.toLowerCase())) { m.textContent = 'You already have a league with that name.'; return; }
  $('#newdbbtn').disabled = true;
  try {
    await dbCall('PUT', cfg.url + `/access/${encodeURIComponent(auth.user)}/leagues/${encodeURIComponent(name)}`, true);
    const me = myProfile() || (auth.user.charAt(0).toUpperCase() + auth.user.slice(1));
    await dbCall('PUT', cfg.url + `/leagues/${encodeURIComponent(name)}/profiles/${encodeURIComponent(me)}`, true);
    leagues = [...leagues, name].sort(cmp); setLS('leagues', leagues);
    adminLog(`Created the league "${name}"`);
    $('#newdb').value = ''; toast(`Created "${name}". Add players to it here.`);
    await enterLeague(name); showTab('admin');
  } catch (e) { m.textContent = friendly(e); }
  $('#newdbbtn').disabled = false;
}
/** Admin > Pick privacy: hide each player's picks from the others until that game kicks off (off by default). */
async function savePickPrivacy() {
  const box = $('#pv-hide'), on = box.checked, m = $('#pv-msg'), lg = league;
  m.classList.remove('ok'); m.textContent = on ? 'Checking the server…' : 'Saving…'; box.disabled = true;
  try {
    // With picks hidden, every player's app gets picks from the server, so make sure that works first.
    if (on) await api('/api/picks', {idToken: await idToken(), league: lg});
    const next = {...lgSettings, hidePicks: on};
    try { await dbCall('PUT', dbBase() + '/settings', next); }
    catch (e) { throw new Error(e.status >= 400 && e.status < 500 ? 'The database refused the change. Install the latest database rules (Settings > Database rules), then try again.' : friendly(e), {cause: e}); }
    lgSettings = next; setlsl(lg, 'settings', next);
    m.classList.add('ok'); m.textContent = on ? "Saved. Picks stay hidden until each game kicks off." : 'Saved. Everyone can see all picks again.';
    adminLog(`${on ? 'Hid' : 'Showed'} picks before kickoff in ${lg}`);
    pull();
  } catch (e) {
    box.checked = !on;
    m.textContent = on ? "Couldn't turn this on: " + e.message : e.message;
  }
  box.disabled = false;
}
/** Admin > Standings: how this league ranks players (pickem-core.js has the rules), and the week each player joined,
 *  which Pct since joining and Fill in use. Saved in /leagues/<db>/settings as rank {mode, min, fill, drop} and
 *  start {name: week key}. Edits in progress aren't overwritten when the settings refresh. */
let rkEdit = null;                                  // the league whose Standings box has unsaved changes
const rkMode = () => (document.querySelector('[name=rkmode]:checked') || {}).value || RANK_DEFAULT.mode;
function firstPickWeeks() {                         // {name: the first week this season (not the preseason) with a pick}
  const out = {};
  for (const k of Object.keys(picks)) {
    const [p, w] = k.split('|');
    if (!w || !w.startsWith(season + '-') || isPre(w)) continue;
    if (!out[p] || weekOrder(w) < weekOrder(out[p])) out[p] = w;
  }
  return out;
}
function renderRanking() {
  if (!isAdmin()) return;
  $('#rklg').textContent = league;
  if (rkEdit === league) return;
  rkEdit = null;
  const rk = ranking(), nums = (sel, v) => { sel.innerHTML = [1, 2, 3, 4, 5, 6, 7, 8].map(n => `<option value="${n}"${n === v ? ' selected' : ''}>${n}</option>`).join(''); };
  nums($('#rkmin'), rk.min); nums($('#rkdrop'), rk.drop);
  $('#rkfill').value = rk.fill;
  document.querySelectorAll('[name=rkmode]').forEach(r => { r.checked = r.value === rk.mode; });
  const first = firstPickWeeks(), keyOf = p => `${season}-${p.type}-${p.week}`, last = Math.max(weekOrder(wk()), ...Object.values(rk.start).map(weekOrder));
  const weeks = PERIODS.filter(p => !p.pre && (offseason || weekOrder(keyOf(p)) <= last));
  $('#rkjoinlist').innerHTML = profiles.map(p => {
    const set = rk.start[p] && rk.start[p].startsWith(season + '-') ? rk.start[p] : '';
    const auto = first[p] ? `Auto (${(weeks.find(x => keyOf(x) === first[p]) || {label: weekLabel(first[p])}).label})` : 'Auto (no picks yet)';
    return `<li><span class="nm">${esc(p)}</span><select data-join="${esc(p)}" aria-label="Week ${esc(p)} joined"><option value="">${esc(auto)}</option>` +
      weeks.map(x => `<option value="${keyOf(x)}"${keyOf(x) === set ? ' selected' : ''}>${esc(x.label)}</option>`).join('') + '</select></li>';
  }).join('') || '<li class="muted">No players yet.</li>';
  showRankParts();
}
/** Admin > Celebrations: which moments get confetti in this league (all on unless switched off). */
function renderFxAdmin() {
  $('#fxlg').textContent = league;
  document.querySelectorAll('[data-fx]').forEach(b => { if (!b.disabled) b.checked = fxOn(b.dataset.fx); });
}
async function saveFx(box) {
  const m = $('#fxmsg'), lg = league, next = Object.fromEntries(FX.map(k => [k, fxOn(k)]));
  next[box.dataset.fx] = box.checked;
  m.classList.remove('ok'); m.textContent = 'Saving\u2026'; box.disabled = true;
  try {
    try { await dbCall('PUT', dbBase() + '/settings/fx', next); }
    catch (e) { throw new Error(e.status >= 400 && e.status < 500 ? 'The database refused the change. Install the latest database rules (Settings > Database rules), then try again.' : friendly(e), {cause: e}); }
    if (lg === league) { lgSettings = {...lgSettings, fx: next}; setlsl(lg, 'settings', lgSettings); }
    m.classList.add('ok'); m.textContent = 'Saved.';
    adminLog(`${box.checked ? 'Turned on' : 'Turned off'} the "${box.dataset.fx}" celebration in ${lg}`);
  } catch (e) { box.checked = !box.checked; m.textContent = e.message; }
  box.disabled = false;
}
/** Admin > Competition (and the archive's save-it-myself switch): the extras this league shows (all on unless off). */
function renderCxAdmin() {
  $('#cxlg').textContent = league;
  document.querySelectorAll('[data-cx]').forEach(b => { if (!b.disabled) b.checked = extra(b.dataset.cx); });
}
const CX_SAY = {crown: 'the week winner\'s crown', card: 'the winner card', gold: 'the gold column', streaks: 'weeks won in a row', race: 'the week race',
  lone: 'lone-wolf picks', awards: 'the weekly awards', hot: 'hot and cold', defend: 'the defending champion\'s trophy', hall: 'the Hall of Champions',
  autosave: 'saving the season automatically'};
async function saveCx(box) {
  const m = box.dataset.cx === 'autosave' ? $('#armsg') : $('#cxmsg'), lg = league, next = Object.fromEntries(EXTRAS.map(k => [k, extra(k)]));
  next[box.dataset.cx] = box.checked;
  m.classList.remove('ok'); m.textContent = 'Saving\u2026'; box.disabled = true;
  try {
    try { await dbCall('PUT', dbBase() + '/settings/extras', next); }
    catch (e) { throw new Error(e.status >= 400 && e.status < 500 ? 'The database refused the change. Install the latest database rules (Settings > Database rules), then try again.' : friendly(e), {cause: e}); }
    if (lg === league) { lgSettings = {...lgSettings, extras: next}; setlsl(lg, 'settings', lgSettings); render(); }
    m.classList.add('ok'); m.textContent = 'Saved.';
    adminLog(`${box.checked ? 'Turned on' : 'Turned off'} ${CX_SAY[box.dataset.cx] || box.dataset.cx} in ${lg}`);
  } catch (e) { box.checked = !box.checked; m.textContent = e.message; }
  box.disabled = false;
}
/** Sets a player aside (inactive) or brings them back. Their picks are kept either way. */
async function toggleInactive(name, undo = false) {
  const out = isOut(name), lg = league;
  if (!out && !undo && !await ask(`Set ${name} aside?`, "They'll be left off the Scorecard and Standings, won't get reminders or results, and can't pick until you bring them back. Their picks are kept.", {ok: 'Set aside'})) return;
  try {
    await dbCall(out ? 'DELETE' : 'PUT', dbBase() + '/settings/inactive/' + encodeURIComponent(name), out ? undefined : true);
    if (lg !== league) return;
    const ina = {...(lgSettings.inactive || {})};
    if (out) delete ina[name]; else ina[name] = true;
    lgSettings = {...lgSettings, inactive: ina}; setlsl(lg, 'settings', lgSettings);
    render(); renderAdmin();
    toast(out ? `${name} is back in the league` : `${name} is set aside`, null, {label: 'Undo', fn: () => toggleInactive(name, true)});
    adminLog(out ? `Brought ${name} back in ${lg}` : `Set ${name} aside (inactive) in ${lg}`);
  } catch (e) { toast(e.status >= 400 && e.status < 500 ? 'The database refused it. Install the latest database rules first.' : friendly(e)); }
}

// ---- Admin > Players > 🏈: make or change a player's picks for the week shown on Picks, until each game kicks off.
// The database rules allow it before kickoff only; each change goes in the Activity list.
let apFor = null;
async function openAdminPicks(name) {
  apFor = {name, key: wk(), label: period.label, theirs: null};
  openSheet(`${name}'s picks`, '<p class="muted">Loading\u2026</p>');
  try { apFor.theirs = (await dbCall('GET', dbBase() + `/picks/${apFor.key}/${encodeURIComponent(name)}`)) || {}; }
  catch (e) { apFor.theirs = Object.fromEntries(games.map(g => [g.id, picks[`${name}|${apFor.key}|${g.id}`]]).filter(x => x[1])); }
  renderAdminPicks();
}
function renderAdminPicks() {
  if (!apFor || !sheetOpen()) return;
  const {name, key, label, theirs} = apFor;
  if (key !== wk()) { $('#sheetbody').innerHTML = `<p class="muted">Go back to ${esc(label)} on Picks to change these picks.</p>`; return; }
  const btn = (g, side) => {
    const t = g[side], on = theirs[g.id] === t.abbr;
    return `<button type="button" class="apt${on ? ' on' : ''}" data-apg="${esc(g.id)}" data-apt="${esc(t.abbr)}" aria-pressed="${on}" style="--c:${esc(t.color)}">` +
      (t.logo ? `<img src="${esc(L(t.logo))}" alt="">` : '') + `<b>${esc(t.abbr)}</b></button>`;
  };
  const rows = games.map(g => pickable(g)
    ? `<div class="aprow"><span class="apk">${esc(shortKick(g))}</span>${btn(g, 'away')}<span class="at">@</span>${btn(g, 'home')}` +
      (theirs[g.id] ? `<button type="button" class="linkbtn" data-apclr="${esc(g.id)}">Clear</button>` : '<span></span>') + '</div>'
    : `<div class="aprow locked"><span class="apk">${esc(g.state === 'post' ? 'Final' : 'Started')}</span><span class="apl">${esc(g.away.abbr)} @ ${esc(g.home.abbr)}</span>` +
      `<span class="apl">${theirs[g.id] ? `Picked ${esc(theirs[g.id])}` : 'No pick'}</span></div>`).join('');
  $('#sheetbody').innerHTML = `<p class="muted" style="margin-top:0">${esc(label)}, the week shown on Picks. Tap a team to pick it for ${esc(name)}; each game locks at kickoff. Every change is listed under Activity.</p>` +
    (games.length ? `<div class="aplist">${rows}</div>` : '<p class="muted">No games this week.</p>');
}
function adminPick(gid, abbr) {
  if (!apFor || !isAdmin() || apFor.key !== wk()) return;
  const g = games.find(x => x.id === gid), {name, key, label, theirs} = apFor;
  if (!g) return;
  if (!pickable(g)) { toast('That game has kicked off'); renderAdminPicks(); return; }
  if (theirs[gid] === abbr) return;
  const k = `${name}|${key}|${gid}`, game = `${g.away.abbr} @ ${g.home.abbr}`;
  if (abbr) { theirs[gid] = abbr; picks[k] = abbr; delete hidden[k]; syncSend('PUT', `/picks/${key}/${encodeURIComponent(name)}/${gid}`, abbr); }
  else { delete theirs[gid]; delete picks[k]; delete hidden[k]; syncSend('DELETE', `/picks/${key}/${encodeURIComponent(name)}/${gid}`); }
  save(); render(); renderAdminPicks();
  adminLog(abbr ? `Picked ${abbr} for ${name}: ${game}, ${label}` : `Cleared ${name}'s pick for ${game}, ${label}`);
}
$('#sheetbody').addEventListener('click', e => {
  const go = e.target.closest('[data-bkgo]'); if (go) { if (!go.disabled) restoreBackup(go.dataset.bkgo, go); return; }
  if (e.target.closest('[data-bkno]')) { closeSheet(); return; }
  const t = e.target.closest('[data-apt]'); if (t) { adminPick(t.dataset.apg, t.dataset.apt); return; }
  const c = e.target.closest('[data-apclr]'); if (c) adminPick(c.dataset.apclr, null);
});
function showRankParts() { $('#rkjoin').classList.toggle('hide', !['pct', 'fill'].includes(rkMode())); }
function rankChanged(e) {
  rkEdit = league; $('#rkmsg').textContent = '';
  const opt = e.target.closest('.rkopt');                         // choosing a number picks that way of ranking too
  if (opt && e.target.tagName === 'SELECT') opt.querySelector('[name=rkmode]').checked = true;
  showRankParts();
  saveRankingSoon();
}
const saveRankingSoon = soon(() => saveRanking(), 600);
async function saveRanking() {
  const m = $('#rkmsg'), lg = league, b = $('#rksave');
  const rank = {mode: rkMode(), min: +$('#rkmin').value || RANK_DEFAULT.min, fill: $('#rkfill').value === 'low' ? 'low' : 'avg', drop: +$('#rkdrop').value || RANK_DEFAULT.drop};
  const start = {};                                 // this season's choices only: older ones no longer apply
  document.querySelectorAll('[data-join]').forEach(sel => { if (sel.value) start[sel.dataset.join] = sel.value; });
  const has = Object.keys(start).length;
  m.classList.remove('ok'); m.textContent = 'Saving\u2026'; b.disabled = true;
  try {
    try { await dbCall('PATCH', dbBase() + '/settings', {rank, start: has ? start : null}); }
    catch (e) { throw new Error(e.status >= 400 && e.status < 500 ? 'The database refused the change. Install the latest database rules (Settings > Database rules), then try again.' : friendly(e), {cause: e}); }
    const next = {...lgSettings, rank};
    if (has) next.start = start; else delete next.start;
    if (lg === league) { lgSettings = next; setlsl(lg, 'settings', next); }
    rkEdit = null;
    const how = rankShort(readRanking(next));
    m.classList.add('ok'); m.textContent = `Saved. ${how}.`;
    adminLog(`Changed how ${lg} ranks the standings: ${how}${has ? ` (join weeks set for ${Object.keys(start).join(', ')})` : ''}`);
    render(); renderRanking();
  } catch (e) { m.textContent = e.message; }
  b.disabled = false;
}
async function renamePlayer(from) {
  const r = await ask(`Rename ${from}`, 'Use their username, so the name is theirs to pick for. Their picks move to the new name.',
    {ok: 'Rename', field: {label: 'New name', value: from, check: v => !clean(v) ? 'Enter a name.' : profiles.some(n => n !== from && n.toLowerCase() === clean(v).toLowerCase()) ? `${clean(v)} is already on the list.` : ''}});
  const to = r ? clean(r.value) : '';
  if (!to || to === from) return;
  try {
    const j = await api('/api/admin-rename', {idToken: await idToken(), league, from, to});
    toast(`Renamed to ${to}${j.moved ? ` (${j.moved} picks moved)` : ''}`);
    await pull(); renderAdmin();
  } catch (e) { toast(e.message); }
}

// ---------------------------------------------------------------- administrator: email & notification settings
const NS_DEFAULTS = {paused: false, resultsEmail: true, resultsPush: true, resultsDelayMin: 0, remindEmail: true, remindPush: true,
  leads: '2', everyGameDay: false, gamePush: true, note: '', fromName: "NFL Pick'Em"};
const LEAD_CHOICES = [48, 24, 12, 6, 4, 2, 1, 0.5];
let ns = {...NS_DEFAULTS};
const leadName = h => h >= 24 ? `${h / 24} day${h === 24 ? '' : 's'}` : h >= 1 ? `${h} hour${h === 1 ? '' : 's'}` : `${h * 60} min`;
const leadSet = () => new Set(String(ns.leads).split(',').map(Number).filter(x => LEAD_CHOICES.includes(x)));
async function loadNotifySettings() {
  try { ns = {...NS_DEFAULTS, ...((await dbCall('GET', cfg.url + '/settings/notify')) || {})}; } catch (e) { ns = {...NS_DEFAULTS}; }
  renderNotify();
}
function renderNotify() {
  for (const k of ['paused', 'resultsEmail', 'resultsPush', 'remindEmail', 'remindPush', 'everyGameDay', 'gamePush']) $('#ns-' + k).checked = !!ns[k];
  $('#ns-delay').value = String(ns.resultsDelayMin || 0);
  if (document.activeElement !== $('#ns-fromName')) $('#ns-fromName').value = ns.fromName || '';
  if (document.activeElement !== $('#ns-note')) $('#ns-note').value = ns.note || '';
  const on = leadSet();
  $('#ns-leads').innerHTML = LEAD_CHOICES.map(h => `<button type="button" data-lead="${h}" class="${on.has(h) ? 'on' : ''}" aria-pressed="${on.has(h)}">${leadName(h)}</button>`).join('');
  $('#ns-next').textContent = nextReminderText();
  renderSetValues();
}
/** When the next reminder goes out, from the current week's schedule (Live tab data) and these settings. */
function nextReminderText() {
  if (ns.paused) return 'Paused: nothing will be sent.';
  if (!ns.remindEmail && !ns.remindPush) return 'Reminders are off.';
  const now = Date.now(), upcoming = live.games.filter(g => g.state === 'pre' && Date.parse(g.date) > now);
  if (!upcoming.length) return "The next reminder will be scheduled once next week's games are listed.";
  const firsts = [];
  if (ns.everyGameDay) {
    const by = {};
    for (const g of live.games) { const k = new Date(g.date).toLocaleDateString('en-CA', {timeZone: 'America/New_York'}); by[k] = Math.min(by[k] || Infinity, Date.parse(g.date)); }
    firsts.push(...Object.values(by));
  } else firsts.push(Math.min(...live.games.map(g => Date.parse(g.date))));
  let best = null;
  for (const f of firsts) for (const L of leadSet()) { const at = f - L * 3600e3; if (f > now && at > now - 15 * 60000 && (!best || at < best.at)) best = {at, L}; }
  if (!best) return 'No more reminders are due for the current games.';
  return `Next reminder: ${new Date(Math.max(best.at, now)).toLocaleString([], {weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'})} (${leadName(best.L)} before kickoff).`;
}
async function saveNotify() {
  const m = $('#ns-msg'); m.classList.remove('ok');
  const next = {...ns};
  for (const k of ['paused', 'resultsEmail', 'resultsPush', 'remindEmail', 'remindPush', 'everyGameDay', 'gamePush']) next[k] = $('#ns-' + k).checked;
  next.resultsDelayMin = +$('#ns-delay').value || 0;
  next.fromName = $('#ns-fromName').value.trim().replace(/["<>\\]/g, '').slice(0, 40) || NS_DEFAULTS.fromName;
  next.note = $('#ns-note').value.trim().slice(0, 400);
  next.leads = [...$('#ns-leads').querySelectorAll('.on')].map(b => b.dataset.lead).join(',');
  $('#ns-save').disabled = true; m.textContent = 'Saving…';
  try { await dbCall('PUT', cfg.url + '/settings/notify', next); ns = next; renderNotify(); m.classList.add('ok'); m.textContent = 'Saved. It applies within 15 minutes.'; adminLog('Changed the email & notification settings'); }
  catch (e) { m.textContent = friendly(e); }
  $('#ns-save').disabled = false;
}
async function sendReminderNow() {
  const m = $('#ns-nowmsg'); m.classList.remove('ok');
  if (!await ask('Send a reminder now?', 'Everyone who still has picks to make gets an email or a notification, the way they chose in Settings.', {ok: 'Send'})) return;
  $('#ns-now').disabled = true; m.textContent = 'Sending…';
  try {
    const j = await apiOnce('send', '/api/admin-send', {idToken: await idToken()});
    m.classList.add('ok');
    m.textContent = (j.repeat ? 'Already done from your last tap: ' : '') + (j.week ? `Sent ${j.emails} email${j.emails === 1 ? '' : 's'} and ${j.phones} notification${j.phones === 1 ? '' : 's'} for ${j.week}.` : 'There are no upcoming games to remind anyone about.');
  } catch (e) { m.textContent = e.message; }
  $('#ns-now').disabled = false;
}

// ---------------------------------------------------------------- administrator: database rules
async function checkRules(install) {
  const m = $('#rulesmsg'), b = $('#rulesbtn');
  m.classList.remove('ok'); b.disabled = true;
  if (install) m.textContent = 'Installing\u2026';
  try {
    const j = await api('/api/admin-rules', {idToken: await idToken(), install: !!install});
    m.classList.toggle('ok', j.upToDate); rulesState = !!j.upToDate;
    m.textContent = j.upToDate ? (install ? 'Installed. Your database rules are up to date.' : 'Up to date.')
      : 'Out of date: some features (emails, activity, pick locking, notifications, pick privacy, backups) need the latest rules. Tap Install.';
    b.classList.toggle('alt', j.upToDate);
    if (install && j.upToDate) {
      await idToken(true).catch(() => {});             // pick up the administrator mark the install gave this login
      loadEmails(); loadMailLog(); loadNotifySettings(); loadActivity(); loadBackups();
    }
  } catch (e) { m.textContent = e.message; }
  b.disabled = false;
  checkSignup();
}
/** Whether anyone can make a login (Firebase's public sign-up). It asks Firebase to sign up the mailer login, which
 *  already exists, with a one-letter password, so nothing can be created: Firebase answers "sign-up is off"
 *  (ADMIN_ONLY_OPERATION) or, when it's on, "that login exists" or "password too short". */
let signupState = null;                               // true: anyone can sign up; false: off; null: not known
async function checkSignup() {
  const m = $('#signupmsg');
  try {
    await authPost('https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=' + encodeURIComponent(cfg.key), {email: 'mailer' + DOMAIN, password: 'x', returnSecureToken: false});
    signupState = true;
  } catch (e) {
    const r = String(e.message);
    signupState = /ADMIN_ONLY_OPERATION|OPERATION_NOT_ALLOWED/.test(r) ? false : /EMAIL_EXISTS|WEAK_PASSWORD/.test(r) ? true : null;
  }
  m.classList.toggle('ok', signupState === false); m.classList.toggle('warnline', signupState === true);
  m.textContent = signupState === false ? "Public sign-up is off: only you can make logins."
    : signupState ? 'Public sign-up is on: anyone who finds the app can make a login. They see nothing until you add them to a league, but switch it off: in the Firebase console, Authentication > Settings > User actions, untick "Enable create (sign-up)". New players are then added from Add a player (it needs FIREBASE_SERVICE_ACCOUNT in Netlify).'
    : "Couldn't check whether public sign-up is on.";
  renderSetValues();
}

/** Administrator page: the players on this database. */
function renderAdmin() {
  if (!isAdmin()) return;
  $('#nulg').textContent = league; $('#nulg2').textContent = league; $('#dbcur').textContent = league; $('#pvlg').textContent = league;
  $('#nulg2').parentElement.classList.toggle('hide', leagues.length < 2);        // which league: only worth saying with more than one
  if (!$('#pv-hide').disabled) $('#pv-hide').checked = !!lgSettings.hidePicks;     // not while it's being saved
  renderRanking(); renderFxAdmin(); renderCxAdmin(); renderNamesAdmin();
  $('#plist').innerHTML = (profiles.length ? profiles.map(p =>
    `<li${isOut(p) ? ' class="out"' : ''}>${avHtml(p)}<span class="nm">${esc(p)}${mine(p) ? ' <span class="you">(you)</span>' : ''}${isOut(p) ? ' <span class="you">(set aside)</span>' : ''}</span>` +
    `<button type="button" class="more" data-pmenu="${esc(p)}" aria-label="${esc(p)}: picks, set aside, password, rename, remove">${ic('more')}</button></li>`).join('')
    : '<li class="muted">No players yet.</li>') +
    (profiles.length < 2 ? `<li><button type="button" class="btn alt full" data-open="add">${ic('userplus')} Add a player</button></li>` : '');
  renderEmails(); renderSetValues();
}
/** A player's actions (from the … beside their name on Players). */
function openPlayerMenu(p) {
  const pw = /^[a-z0-9_-]+$/.test(p.toLowerCase()) && !mine(p);
  const b = (act, icon, label, cls = '') => `<button type="button"${cls ? ` class="${cls}"` : ''} data-pact="${act}" data-p="${esc(p)}">${ic(icon)}<span>${label}</span></button>`;
  openSheet(p, `<div class="pmenu">${b('ap', 'picks', `Make or change their picks for ${esc(period.label)}`)}` +
    b('ina', isOut(p) ? 'play' : 'pause', isOut(p) ? 'Bring back into the league' : 'Set aside') +
    (pw ? b('pw', 'key', 'Set a new password') : '') + b('rn', 'edit', 'Rename') + b('del', 'trash', 'Remove from the league', 'danger') + '</div>');
}

function teamBtn(g, side) {
  const t = g[side], sel = picks[pk(profile, g.id)] === t.abbr, w = winner(g);
  let cls = 'team ' + side, tag = '';
  if (sel) {
    cls += ' sel'; tag = 'PICK';
    if (justPicked === g.id + '|' + t.abbr) { cls += ' pop'; justPicked = null; }
    if (g.state === 'post' && w !== 'TIE') { const ok = t.abbr === w; cls += (ok ? ' ok' : ' bad') + (landing.has(g.id) ? ' land' : ''); tag = ok ? '\u2713' : '\u2717'; }
  }
  return `<button type="button" class="${cls}" data-g="${esc(g.id)}" data-t="${esc(t.abbr)}" aria-pressed="${sel}" aria-label="${esc(spoken(t.abbr, nameOf(t).name, t.rec, sel && 'your pick', nameOf(t).real))}" style="--c:${esc(t.color)};--fg:${contrast(t.color)}">` +
    (t.logo ? `<img src="${esc(L(t.logo))}" alt="" loading="lazy">` : '') +
    `<span class="ab">${esc(t.abbr)}</span> ${nameHtml(t)} ` +
    (t.rec ? `<span class="rec">${esc(t.rec)}</span>` : '') + miniStats(g, t) +
    `<span class="tag">${tag}</span></button>`;
}
/** After kickoff: how the league picked this game, e.g. 3 of 4 picked KC. */
function leaguePicks(g) {
  if (g.state === 'pre' && !(Date.parse(g.date) <= Date.now())) return null;
  const all = profiles.map(p => picks[pk(p, g.id)]).filter(Boolean);
  if (!all.length) return null;
  const n = ab => all.filter(x => x === ab).length;
  return {total: all.length, away: n(g.away.abbr), home: n(g.home.abbr)};
}
function miniStats(g, t) {
  const lp = leaguePicks(g);
  if (lp) { const k = t === g.away ? lp.away : lp.home; return `<span class="mini lp">${Math.round(k / lp.total * 100)}% of picks<br>${k} of ${lp.total}</span>`; }
  const d = summaryOf(g), st = d && d.stats[t.abbr];
  if (!st || st.totalPointsPerGame === undefined) return '<span class="mini"></span>';
  return `<span class="mini">Scores ${esc(st.totalPointsPerGame)}<br>Allows ${esc(st.totalPointsPerGameAllowed)}</span>`;
}

// ---------------------------------------------------------------- one game at a time
// The One at a time | All games switch. Picks opens on One at a time while there are games left to pick, and on
// All games once they're all picked (finishing in One at a time switches over too). Switching by hand holds until
// you leave Picks or change weeks. Once everything is picked, One at a time shows your picks game by game.
let picksView = 'one', viewAuto = true;
const picksViewNow = () => !viewAuto ? picksView : mine(profile) && toPick().length ? 'one' : 'all';
const autoView = () => { viewAuto = true; };
let animateList = true, justPicked = null, lastWz = null;   // list entrance, pop on the team just picked, wizard slide-in
let wzPct = null, wzKey = null, wzBusy = false;        // the progress bar's last width and week; a pick being shown before the next game
let wzAt = null, wzDir = 1;                            // the game One at a time is showing, and which way it came in from
const landing = new Set();                             // games that just went final: right picks pulse green, wrong ones shake
const pickable = g => g.state === 'pre' && !(Date.parse(g.date) <= Date.now());
const toPick = () => games.filter(g => pickable(g) && !picks[pk(profile, g.id)]);
/** Back to the start: One at a time opens on the first game without a pick again. */
function resetWizard() { wzAt = null; }
const clearable = () => mine(profile) ? games.filter(g => pickable(g) && picks[pk(profile, g.id)]) : [];
const clearLink = () => clearable().length ? '<div class="clearrow"><button type="button" class="linkbtn danger" data-act="clear">Clear my picks for this week</button></div>' : '';
/** Removes your picks for this week on games that haven't kicked off. Started games keep theirs. */
function clearAll() {
  const list = clearable();
  if (!list.length) return;
  const locked = games.filter(g => !pickable(g) && picks[pk(profile, g.id)]).length;
  const who = profile, lg = league, key = wk(), was = list.map(g => ({g, k: pk(who, g.id), t: picks[pk(who, g.id)]}));
  for (const g of list) {
    delete picks[pk(profile, g.id)];
    syncSend('DELETE', `/picks/${wk()}/${encodeURIComponent(profile)}/${g.id}`);
  }
  save(); resetWizard(); autoView(); render(); showPicksTop();
  // Done straight away, with a way back (rather than asking first): Undo puts back every pick whose game hasn't started
  toast(`Cleared ${plural(list.length, 'pick')}` + (locked ? `. ${plural(locked, 'game')} already started and kept ${locked === 1 ? 'its pick' : 'theirs'}` : ''), null, {label: 'Undo', fn: () => {
    if (league !== lg || profile !== who) return;
    const back = was.filter(x => x.g.state === 'pre' && Date.parse(x.g.date) > Date.now() && !picks[x.k]);
    for (const x of back) {
      picks[x.k] = x.t;
      syncSend('PUT', `/picks/${key}/${encodeURIComponent(who)}/${x.g.id}`, x.t);
    }
    save(); autoView(); render();
    toast(back.length === was.length ? 'Picks are back' : `${plural(back.length, 'pick')} back. The rest have kicked off.`);
  }});
}
function kickoff(g) {
  const d = new Date(g.date);
  return isNaN(d) ? esc(g.detail) : esc(d.toLocaleString([], {weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'})) +
    (g.tv ? ' • ' + esc(g.tv) : '');
}
/** A big team button for picking one game; go is what its button says (PICK, or YOUR PICK once it's yours), mark an
 *  icon before it. */
function wzTeam(g, side, go = '', mark = '') {
  const t = g[side], sel = !!go, tag = go || 'PICK', sub = [side === 'home' ? 'Home' : 'Away', side === 'home' ? t.home : t.road].filter(Boolean).join(' ');
  return `<button type="button" class="wzteam${sel ? ' sel' : ''}" data-g="${esc(g.id)}" data-t="${esc(t.abbr)}" aria-label="${esc(spoken(t.abbr, nameOf(t).name, nameOf(t).real, t.rec, sub, tag.toLowerCase()))}" style="--c:${esc(t.color)};--fg:${contrast(t.color)}">` +
    (t.logo ? `<img src="${esc(L(t.logo))}" alt="">` : '') +
    `<span class="ab">${esc(t.abbr)}</span> ${nameHtml(t)} ` +
    `<span class="rec">${esc(t.rec || '–')}</span> <span class="sub">${esc(sub)}</span> <span class="go">${mark}${tag}</span></button>`;
}
function num(v) { const n = parseFloat(String(v).replace(/,/g, '')); return isNaN(n) ? null : n; }
function compareBox(g, d) {
  const a = d.stats[g.away.abbr], h = d.stats[g.home.abbr];
  if (!a || !h) return '';
  const rows = STATS.filter(([n]) => a[n] !== undefined && h[n] !== undefined).map(([n, label, high]) => {
    const x = num(a[n]), y = num(h[n]);
    const aBest = x !== null && y !== null && x !== y && (high ? x > y : x < y), hBest = x !== null && y !== null && x !== y && !aBest;
    return `<div class="l${aBest ? ' best' : ''}">${esc(a[n])}</div><div class="k">${label}</div><div class="r${hBest ? ' best' : ''}">${esc(h[n])}</div>`;
  }).join('');
  return `<div class="wzbox"><h4>Season averages per game</h4><div class="cmp">${rows}</div></div>`;
}
function leadersBox(g, d) {
  const a = d.leaders[g.away.abbr] || [], h = d.leaders[g.home.abbr] || [];
  const rows = LEADERS.map(([n, label]) => {
    const x = a.find(l => l.cat === n), y = h.find(l => l.cat === n);
    if (!x && !y) return '';
    const cell = l => l ? `<b>${esc(l.who)}</b>${esc(l.line)}` : '–';
    return `<div class="l">${cell(x)}</div><div class="k">${label}</div><div class="r">${cell(y)}</div>`;
  }).join('');
  return rows ? `<div class="wzbox"><h4>Season leaders</h4><div class="cmp ld">${rows}</div></div>` : '';
}
function oddsBox(g, d) {
  if (!d.odds) return '';
  return `<div class="wzbox"><h4>Betting line</h4><div class="odds">${d.odds.line ? `<span>${esc(d.odds.line)}</span>` : ''}` +
    `${d.odds.ou ? `<span>O/U ${esc(d.odds.ou)}</span>` : ''}${d.odds.by ? `<small>${esc(d.odds.by)}</small>` : ''}</div></div>`;
}
function injuryBox(g, d) {
  const a = (d.inj || {})[g.away.abbr] || [], h = (d.inj || {})[g.home.abbr] || [];
  if (!a.length && !h.length) return '';
  const cls = st => st === 'Questionable' ? 'q' : st === 'Doubtful' ? 'd' : 'o';
  const col = (list, r) => `<div class="col${r ? ' r' : ''}">${list.map(i => `<div><b>${esc(i.who)}</b> ${esc(i.pos)}<br><span class="st ${cls(i.st)}">${esc(i.st)}</span> ${esc(i.what)}</div>`).join('') || '<div class="muted">None listed</div>'}</div>`;
  return `<div class="wzbox"><h4>Injury report</h4><div class="inj">${col(a, false)}${col(h, true)}</div></div>`;
}
/** ESPN's chance of each team winning: the single most useful number, so it sits right under the teams. */
function probBox(g, d) {
  if (!d || !d.prob || !(d.prob.home || d.prob.away)) return '';
  const tot = d.prob.home + d.prob.away || 1, ap = d.prob.away / tot * 100;
  return `<div class="wzbox probbox"><h4>ESPN win chance</h4><div class="probt"><span>${esc(g.away.abbr)} ${d.prob.away.toFixed(0)}%</span><span>${d.prob.home.toFixed(0)}% ${esc(g.home.abbr)}</span></div>` +
    `<div class="prob" style="background:linear-gradient(90deg,${esc(g.away.color)} ${ap}%,${esc(g.home.color)} ${ap}%);background:linear-gradient(90deg in oklch,${esc(g.away.color)} ${Math.max(0, ap - 1.5)}%,${esc(g.home.color)} ${Math.min(100, ap + 1.5)}%)"></div></div>`;
}
function formBox(g, d) {
  const dots = abbr => (d.last5[abbr] || []).map(r => `<span class="${r === 'W' ? 'w' : r === 'L' ? 'x' : ''}">${esc(r)}</span>`).join(' ') || '–';
  if (!d.last5[g.away.abbr] && !d.last5[g.home.abbr]) return '';
  return `<div class="wzbox"><h4>Last 5 games</h4><div class="cmp"><div class="l dots">${dots(g.away.abbr)}</div><div class="k">old → new</div><div class="r dots">${dots(g.home.abbr)}</div></div></div>`;
}
const allStats = (g, d) => oddsBox(g, d) + compareBox(g, d) + leadersBox(g, d) + injuryBox(g, d) + formBox(g, d);
/** The rest of the stats, folded away until asked for (the choice is remembered). */
function moreStats(g, d) {
  const html = allStats(g, d);
  return html ? `<details class="more"${LS('moreStats') ? ' open' : ''}><summary>More stats</summary>${html}</details>` : '';
}
const statsWait = g => sumFail.has(g.id) ? `<div class="wzwait">Couldn't load stats from ESPN. Records are still shown above.</div>` : skel(2, 'sk-box', 'Loading stats');
/** One at a time while picking: every game you can still pick or change, in kickoff order. It opens on the first
 *  one without a pick; the arrows (or a swipe) go to the game before or after, and picking a team moves on to the
 *  next game without a pick. A game you've picked shows your pick, and tapping the other team changes it. */
const wzOpen = () => games.filter(pickable);
/** The next game without a pick after game i (going round to the start), not counting game i itself. */
function wzNextOpen(list, i) {
  for (let n = 1; n < list.length; n++) { const g = list[(i + n) % list.length]; if (!picks[pk(profile, g.id)]) return g.id; }
  return null;
}
function wzGo(step) {
  const list = wzOpen(), i = list.findIndex(g => g.id === wzAt), j = i + step;
  if (i < 0 || j < 0 || j >= list.length || wzBusy) return false;
  if (!seen('wznav')) markSeen('wznav');
  wzAt = list[j].id; wzDir = step;
  keepWizardPlace(() => renderPicks());
  return true;
}
function renderWizard(list) {
  if (!list.some(x => x.id === wzAt)) wzAt = (list.find(x => !picks[pk(profile, x.id)]) || list[0]).id;
  const i = list.findIndex(x => x.id === wzAt), g = list[i], total = list.length, done = list.filter(x => picks[pk(profile, x.id)]).length;
  const mineNow = picks[pk(profile, g.id)];
  const d = summaryOf(g);
  loadSummary(g);
  for (const n of [list[i + 1], list[i - 1]]) if (n) loadSummary(n);   // have the games either side ready
  $('#summary').replaceChildren();
  $('#games').classList.remove('stagger');
  const fresh = lastWz !== g.id; lastWz = g.id; animateList = true;
  if (wzKey !== wk()) { wzPct = null; wzKey = wk(); }                           // another week: no growing from the last one
  const pct = total ? done / total * 100 : 0, from = wzPct === null ? pct : wzPct;     // the bar grows from where it was
  wzPct = pct;
  const team = side => mineNow === g[side].abbr ? wzTeam(g, side, 'YOUR PICK', ic('check') + ' ') : wzTeam(g, side);
  // the hints show only until they've done their job: what to tap (until the first pick), that picks lock at kickoff
  // (until it's put away), and how to move between games (until the first swipe or arrow)
  const coach = !seen('coach') && !mineNow, tip = seen('coach') && !seen('locktip'), navHint = !seen('wznav') && total > 1 && !coach && !tip;
  $('#games').innerHTML = `<div class="wz${fresh ? ' enter' + (wzDir < 0 ? ' back' : '') : ''}">` +
    `<div class="wzhead wznav"><button type="button" class="iconbtn" data-wznav="-1" aria-label="Previous game"${i === 0 ? ' disabled' : ''}>${ic('chev-l')}</button>` +
    `<div><b>Game ${i + 1} of ${total}</b><span>${kickoff(g)}</span></div>` +
    `<button type="button" class="iconbtn" data-wznav="1" aria-label="Next game"${i === total - 1 ? ' disabled' : ''}>${ic('chev-r')}</button></div>` +
    `<progress class="wzbar" aria-label="Picked" max="${total || 1}" value="${from / 100 * total}"></progress>` +
    (tip ? `<div class="wztip">${ic('lock')}<span>Picks lock at kickoff. Until then, tap the other team to change one.</span><button type="button" class="iconbtn" data-tipx aria-label="Got it">${ic('x')}</button></div>` : '') +
    (navHint ? `<p class="wzcount">Swipe, or use \u2039 \u203A, to move between games</p>` : '') +
    (mineNow ? `<p class="wzhint">Your pick is in. Tap the other team to change it.</p>` : '') +
    (coach ? '<div class="coach" aria-hidden="true">Tap who you think wins</div>' : '') + `<div class="wzteams">${team('away')}<div class="wzat" aria-label="at">@</div>${team('home')}</div>` +
    (d ? probBox(g, d) + moreStats(g, d) : statsWait(g)) + '</div>' + clearLink();
  wzDir = 1;
  if (from !== pct) requestAnimationFrame(() => requestAnimationFrame(() => { const b = $('#games .wzbar'); if (b) b.value = done; }));
}
// ---------------------------------------------------------------- your picks, one game at a time (once they're all made)
// A card per game, in kickoff order, to swipe through: your team ringed in gold, a countdown (and the other team to
// switch to) before kickoff, the score while it's played, and a check or cross once it's final. It opens on the
// game being played, else the next one to kick off. The dots underneath show each game's result.
let rvAt = null, rvIds = [], rvTimer = 0, rvBusy = 0, rvTouch = false;
function rvTeam(g, side, ab) {
  const t = g[side], sel = ab === t.abbr, w = winner(g), can = pickable(g) && mine(profile);
  const res = sel && g.state === 'post' && w && w !== 'TIE' ? (t.abbr === w ? 'ok' : 'bad') : '';
  const tag = sel ? (res === 'ok' ? '\u2713 RIGHT' : res === 'bad' ? '\u2717 WRONG' : 'YOUR PICK') : can ? 'SWITCH' : '';
  const cls = 'wzteam rvteam' + (sel ? ' sel' : ab ? ' other' : '') + (res ? ' ' + res : '') + (can && !sel ? ' alt' : '') + (justPicked === g.id + '|' + t.abbr ? ' pop' : '');
  const tagName = can ? 'button' : 'div';
  return `<${tagName}${can ? ' type="button"' : ''} class="${cls}" data-g="${esc(g.id)}" data-t="${esc(t.abbr)}"` +
    (can ? ` aria-label="${esc(spoken(t.abbr, nameOf(t).name, nameOf(t).real, g.state === 'pre' ? t.rec : t.score, sel ? 'your pick' : 'switch your pick to them'))}"` : '') +
    ` style="--c:${esc(t.color)};--fg:${contrast(t.color)}">` +
    (t.logo ? `<img src="${esc(L(t.logo))}" alt="">` : '') + `<span class="ab">${esc(t.abbr)}</span> ${nameHtml(t)} ` +
    (g.state === 'pre' ? `<span class="rec">${esc(t.rec || '\u2013')}</span>` : `<span class="rvsc">${t.score}</span>`) +
    (tag ? ` <span class="go">${tag}</span>` : '') + `</${tagName}>`;
}
function rvCard(g) {
  const ab = picks[pk(profile, g.id)], d = g.state === 'pre' ? summaryOf(g) : null, t = Date.parse(g.date);
  const stat = g.state === 'in' ? `<span class="rvlive">${esc(g.detail || 'Live')}</span>${g.sit && g.sit.dd ? ` \u2022 ${esc(g.sit.dd)}` : ''}`
    : g.state === 'post' ? `<span class="rvfin">${esc(g.detail || 'Final')}</span>`
    : `${esc(shortKick(g))}${g.tv ? ' \u2022 ' + esc(g.tv) : ''}${t > Date.now() ? ' \u2022 <b data-count="' + t + '" data-in="1"></b>' : ''}`;
  const line = !ab ? `<p class="rvline">${pickable(g) ? 'No pick yet: tap a team.' : "You didn't pick this game."}</p>`
    : g.state === 'pre' ? `<p class="rvline">${pickable(g) && mine(profile) ? 'Tap the other team to switch. Your pick locks at kickoff.' : 'Locked in.'}</p>`
    : pickChip(g, ab);
  return `<div class="rvstat">${stat}</div><div class="wzteams rvteams">${rvTeam(g, 'away', ab)}<div class="wzat" aria-label="at">@</div>${rvTeam(g, 'home', ab)}</div>` +
    `<div class="rvfoot">${line}</div>` + (d ? probBox(g, d) : '') +
    (pickable(g) ? `<button type="button" class="matchup" data-matchup="${esc(g.id)}">Matchup &amp; stats \u203A</button>` : '');
}
function renderReview() {
  const list = [...games].sort(byDate), ids = list.map(g => g.id), box = $('#games');
  $('#summary').replaceChildren();
  box.classList.remove('stagger');
  let w = 0, l = 0, n = 0;
  for (const g of list) { const o = outcome(profile, g); if (o !== 'N') n++; if (o === 'W') w++; if (o === 'L') l++; }
  let rv = box.querySelector('.rv');
  const fresh = !rv || rv.dataset.ids !== ids.join(',');
  rvIds = ids;
  if (fresh) {
    if (!ids.includes(rvAt)) rvAt = (list.find(g => g.state === 'in') || list.find(g => g.state === 'pre') || list[0]).id;
    box.innerHTML = `<div class="rv" data-ids="${esc(ids.join(','))}"><div class="rvhead"><b>Your picks, game by game</b><span class="rvrec"></span></div>` +
      `<div class="rvnav"><button type="button" class="iconbtn" data-rv="-1" aria-label="Previous game">&#8249;</button><span class="rvpos" aria-live="polite"></span>` +
      `<button type="button" class="iconbtn" data-rv="1" aria-label="Next game">&#8250;</button></div>` +
      `<div class="rvtrack" tabindex="0" role="group" aria-label="Your picks, one game at a time. Swipe, or use the left and right arrow keys.">` +
      list.map(g => `<section class="rvcard" data-g="${esc(g.id)}" aria-label="${esc(g.away.name)} at ${esc(g.home.name)}"></section>`).join('') +
      `</div><div class="rvdots"></div></div><div class="rvclear"></div>`;
    rv = box.querySelector('.rv');
    const tr = rv.querySelector('.rvtrack');
    tr.addEventListener('scroll', () => { rvBusy = Date.now(); clearTimeout(rvTimer); rvTimer = setTimeout(rvSettled, 90); }, {passive: true});
    tr.addEventListener('touchstart', () => { rvTouch = true; }, {passive: true});
    tr.addEventListener('touchend', () => { rvTouch = false; }, {passive: true});
    tr.addEventListener('keydown', e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); rvGo(rvIds.indexOf(rvAt) + (e.key === 'ArrowLeft' ? -1 : 1)); } });
  }
  // fill in each card, or update only the ones that changed (so a swipe in progress isn't disturbed)
  rv.querySelectorAll('.rvcard').forEach((c, i) => { const h = rvCard(list[i]); if (c.rvHtml !== h) { c.innerHTML = h; c.rvHtml = h; } });
  rv.querySelector('.rvrec').textContent = `${n} of ${list.length} picked` + (w + l ? ` \u2022 ${w}-${l} so far` : '');
  rv.querySelector('.rvdots').innerHTML = list.map((g, i) => { const o = outcome(profile, g);
    return `<button type="button" class="rvdot${o === 'W' ? ' w' : o === 'L' ? ' l' : g.state === 'in' ? ' in' : ''}" data-rvdot="${i}" aria-label="Game ${i + 1}: ${esc(g.away.abbr)} at ${esc(g.home.abbr)}"></button>`; }).join('');
  box.querySelector('.rvclear').innerHTML = clearLink();
  if (fresh) { const tr = rv.querySelector('.rvtrack'); tr.scrollLeft = ids.indexOf(rvAt) * tr.clientWidth; } else rvSync();
  rvMark(); tickCounts();
  justPicked = null;
}
/** Puts the cards back on the game being shown (after the page was hidden, or the screen turned), unless you're swiping. */
function rvSync() {
  const tr = $('#games .rvtrack'), i = rvIds.indexOf(rvAt);
  if (!tr || !tr.clientWidth || i < 0 || rvTouch || Date.now() - rvBusy < 250) return;
  if (Math.abs(tr.scrollLeft - i * tr.clientWidth) > 2) tr.scrollLeft = i * tr.clientWidth;
}
addEventListener('resize', () => setTimeout(rvSync, 60));
/** After a swipe settles: which game is showing. */
function rvSettled() {
  const tr = $('#games .rvtrack');
  if (!tr || !tr.clientWidth) return;
  const i = Math.max(0, Math.min(rvIds.length - 1, Math.round(tr.scrollLeft / tr.clientWidth)));
  if (rvIds[i] !== rvAt) { rvAt = rvIds[i]; rvMark(); }
}
function rvGo(i) {
  const tr = $('#games .rvtrack');
  if (!tr || i < 0 || i >= rvIds.length) return;
  rvAt = rvIds[i]; rvMark();
  tr.scrollTo({left: i * tr.clientWidth, behavior: reduced() ? 'auto' : 'smooth'});
}
/** The position ("3 of 16"), the current dot, the arrows at either end, and stats for this game and its neighbors. */
function rvMark() {
  const i = rvIds.indexOf(rvAt), rv = $('#games .rv');
  if (!rv || i < 0) return;
  rv.querySelector('.rvpos').textContent = `${i + 1} of ${rvIds.length}`;
  rv.querySelectorAll('.rvdot').forEach((d, j) => { d.classList.toggle('on', j === i); d.setAttribute('aria-current', String(j === i)); });
  rv.querySelector('[data-rv="-1"]').disabled = i === 0; rv.querySelector('[data-rv="1"]').disabled = i === rvIds.length - 1;
  const card = rv.querySelectorAll('.rvcard')[i], tr = rv.querySelector('.rvtrack');   // as tall as the game showing
  if (card && card.offsetHeight) tr.style.height = card.offsetHeight + 'px';
  for (const j of [i, i + 1, i - 1]) { const g = games.find(x => x.id === rvIds[j]); if (g) loadSummary(g); }
}
/** One game's matchup and stats (from All games), with its teams to pick from. */
function matchupHtml(g) {
  const d = g.state === 'pre' ? summaryOf(g) : null, pick = picks[pk(profile, g.id)], canPick = mine(profile) && pickable(g);
  if (g.state === 'pre') loadSummary(g);
  const team = side => wzTeam(g, side, pick === g[side].abbr ? 'YOUR PICK' : '');
  return `<p class="muted" style="margin:0 2px 10px">${kickoff(g)}</p>` +
    (canPick ? `<div class="wzteams">${team('away')}<div class="wzat">@</div>${team('home')}</div>` : '') +
    (d ? probBox(g, d) + allStats(g, d) : g.state === 'pre' ? statsWait(g) : '<p class="muted">Stats before kickoff only.</p>');
}
let sheetGame = null;                                  // the game whose matchup is open in the sheet
function openMatchup(id) {
  const g = games.find(x => x.id === id);
  if (!g) return;
  sheetGame = id;
  openSheet(`${g.away.abbr} @ ${g.home.abbr}`, matchupHtml(g));
}
/** iPhone Duo: every game in a list on the left, the chosen game's matchup and stats on the right. */
function renderPicksDuo(hint) {
  if (!games.some(g => g.id === duoSel)) duoSel = (toPick()[0] || games[0] || {}).id || null;
  const g = games.find(x => x.id === duoSel);
  let made = 0, w = 0, l = 0;
  games.forEach(x => { const o = outcome(profile, x); if (o !== 'N') made++; if (o === 'W') w++; if (o === 'L') l++; });
  $('#summary').innerHTML = `<div class="stats"><span class="stat"><b>${made}</b>of ${games.length} picked</span>` +
    (w + l ? `<span class="stat w"><b>${w}</b>right</span><span class="stat l"><b>${l}</b>wrong</span>` : '') + '</div>';
  $('#games').classList.remove('stagger');
  if (!games.length) { $('#games').innerHTML = gamesBusy ? skel(6, 'sk-card', 'Loading games') : '<div class="empty"><b>No games this week</b>Pick another week from the top.</div>'; return; }
  const rows = games.map(x => {
    const pick = picks[pk(profile, x.id)], o = outcome(profile, x), open = mine(profile) && pickable(x) && !pick;
    const t = pick && (x.away.abbr === pick ? x.away : x.home);
    const right = x.state === 'pre' ? (open ? '<span class="dgo">PICK</span>' : '') : `<span class="dsc">${x.away.score}\u2013${x.home.score}</span>`;
    const chip = t ? `<span class="dpk ${o === 'W' ? 'ok' : o === 'L' ? 'bad' : ''}" style="--c:${esc(t.color)}">${esc(pick)}${o === 'W' ? ' \u2713' : o === 'L' ? ' \u2717' : ''}</span>` : '';
    const lg = tm => tm.logo ? `<img src="${esc(L(tm.logo))}" alt="" loading="lazy">` : '';
    return `<button type="button" class="drow${x.id === duoSel ? ' on' : ''}${open ? ' open' : ''}" data-dg="${esc(x.id)}">` +
      `<span class="dm">${lg(x.away)}<b>${esc(x.away.abbr)}</b><i>@</i>${lg(x.home)}<b>${esc(x.home.abbr)}</b></span>` +
      `<span class="dt">${x.state === 'in' ? '<span class="dlive">LIVE</span>' : x.state === 'pre' ? esc(new Date(x.date).toLocaleDateString([], {weekday: 'short'})) : ''}</span>${chip}${right}</button>`;
  }).join('');
  let pane = '';
  if (g) {
    const pick = picks[pk(profile, g.id)], canPick = mine(profile) && pickable(g);
    const d = g.state === 'pre' ? summaryOf(g) : null;
    if (g.state === 'pre') loadSummary(g);
    const team = side => wzTeam(g, side, pick === g[side].abbr ? 'PICKED' : '');
    pane = `<div class="wzhead"><b>${esc(g.away.abbr)} @ ${esc(g.home.abbr)}</b><span>${g.state === 'pre' ? kickoff(g) : esc(g.detail)}</span></div>` +
      (canPick ? `<p class="wzhint">${pick ? 'Tap the other team to change your pick.' : 'Tap the team you think will win.'}</p><div class="wzteams">${team('away')}<div class="wzat">@</div>${team('home')}</div>`
        : `<div class="card">${teamBtn(g, 'away')}${mid(g)}${teamBtn(g, 'home')}</div><p class="muted dhint">${g.state === 'pre' ? '' : 'This game has started, so picks are locked.'}</p>`) +
      (d ? probBox(g, d) + allStats(g, d) : g.state === 'pre' ? statsWait(g) : '');
  }
  const listTop = (document.querySelector('#games .dlist') || {}).scrollTop || 0;
  $('#games').innerHTML = `<div class="duo2"><div class="dlist">${rows}</div><div class="dpane">${pane}</div></div>` + clearLink();
  const dl = document.querySelector('#games .dlist'); if (dl) dl.scrollTop = listTop;
}
/** The middle of a game row: the score (or nothing before kickoff) and the time or status. Before kickoff it's a
 *  button for the matchup and stats. */
function mid(g) {
  const sc = g.state === 'pre' ? '' : `<span data-roll="m${esc(g.id)}a">${g.away.score}</span>\u2013<span data-roll="m${esc(g.id)}h">${g.home.score}</span>`;
  const st = g.state === 'in' ? `<div class="st live"><span class="dot"></span>${esc(g.detail || 'Live')}</div>`
    : g.state === 'post' ? `<div class="st fin">${esc(g.detail || 'Final')}</div>`
    : `<div class="st">${esc(shortKick(g))}${g.tv ? '<br>' + esc(g.tv) : ''}</div>`;            // the time where you are
  return pickable(g) ? `<button type="button" class="mid" data-matchup="${esc(g.id)}" aria-label="Matchup and stats: ${esc(g.away.abbr)} at ${esc(g.home.abbr)}, ${esc(shortKick(g) + (g.tv ? ' ' + g.tv : ''))}">${st}</button>`
    : `<div class="mid"><div class="sc">${sc}</div>${st}</div>`;
}

/** Where the game list is on screen, so a redraw can put the same game back in the same spot. */
let tapped = null;                                   // the game just tapped in the list
function listAnchor() {
  const cards = [...document.querySelectorAll('#games .card')];
  if (!cards.length || $('#picks').classList.contains('hide')) return null;
  const pickedCard = tapped && cards.find(c => c.querySelector(`[data-g="${CSS.escape(tapped)}"]`));
  const card = pickedCard || cards.find(c => c.getBoundingClientRect().bottom > 0);
  if (!card) return null;
  return {id: card.querySelector('[data-g]').dataset.g, top: card.getBoundingClientRect().top};
}
function restoreAnchor(a) {
  if (!a) return;
  const el = document.querySelector(`#games .card [data-g="${CSS.escape(a.id)}"]`);
  if (el) window.scrollBy(0, el.closest('.card').getBoundingClientRect().top - a.top);
}
/** Redraws with the one-at-a-time team cards kept at the same spot on screen, so the next game's
 *  teams appear right where the last ones were. */
function keepWizardPlace(update) {
  const el = document.querySelector('#games .wzteams'), top = el ? el.getBoundingClientRect().top : null;
  update();
  const now = document.querySelector('#games .wzteams');
  if (top !== null && now) window.scrollBy(0, now.getBoundingClientRect().top - top);
}
/** Brings the top of the Picks tab into view only if it has been scrolled past (never to the page top). */
function showPicksTop() {
  const t = $('#picks').getBoundingClientRect().top;
  if (t < 0) window.scrollBy(0, t);
}
function renderPicks() {
  const anchor = listAnchor(); tapped = null;
  renderHowto(); renderWeekBanner();
  if (!profile && !profilesKnown) {                    // the player list is still on its way: placeholders, not "you're not on it"
    $('#viewsw').classList.add('hide'); $('#allset').classList.add('hide'); $('#summary').replaceChildren();
    $('#games').innerHTML = skel(6, 'sk-card', 'Loading'); return;
  }
  if (!profile) {
    $('#viewsw').classList.add('hide'); $('#allset').classList.add('hide');
    $('#summary').innerHTML = isAdmin() ? "Your name isn't on this league's player list yet. Add yourself in <b>Settings > Add a player</b> (tap your picture at the top) to make picks."
      : "Your name isn't on this league's player list yet, so you can't make picks. Ask your league's administrator to add you.";
    $('#games').replaceChildren(); return;
  }
  const own = mine(profile), openNow = games.filter(pickable);
  const hint = own ? 'Tap the team you think will win. Tap the other team to change a pick. Each pick locks when its game kicks off.' +
      (lgSettings.hidePicks ? " Nobody else sees your picks until each game kicks off." : '')
    : myProfile() ? `You're looking at ${esc(profile)}'s picks. You can only pick for yourself.`
    : "Your name isn't on the list yet, so you can't make picks. Ask your league's administrator to add you.";
  const view = picksViewNow();
  $('#viewsw').classList.toggle('hide', !own || !games.length || isDuo);
  $('#viewsw').querySelectorAll('[data-view]').forEach(b => { const on = b.dataset.view === view; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
  renderAllSet();
  if (isDuo) { renderPicksDuo(hint); return; }
  if (own && view === 'one') {
    if (toPick().length) { renderWizard(games.filter(pickable)); return; }   // the games you can still pick or change
    if (games.length) { renderReview(); return; }                          // all picked: your picks, game by game
  }
  renderList(hint);
  restoreAnchor(anchor);
}
/** All games: the week as a list, open games first. Tapping a team picks it; Matchup & stats has the details. */
function renderList(hint) {
  let made = 0, w = 0, l = 0, pend = 0;
  games.forEach(g => { const o = outcome(profile, g); if (o !== 'N') made++; if (o === 'W') w++; if (o === 'L') l++; if (o === 'P') pend++; });
  const own = mine(profile);
  loadSummaries(games);
  $('#summary').innerHTML = !own ? `<small>${hint}</small>` : !games.length ? ''
    : `<div class="stats"><span class="stat"><b>${made}</b>of ${games.length} picked</span>` +
      (w + l ? `<span class="stat w"><b>${w}</b>right</span><span class="stat l"><b>${l}</b>wrong</span>` : '') + (pend && w + l ? `<span class="stat"><b>${pend}</b>to come</span>` : '') + '</div>';
  animateList = false;
  if (!games.length) { $('#games').innerHTML = gamesBusy ? skel(6, 'sk-card', 'Loading games') : '<div class="empty"><b>No games this week</b>Pick another week from the top.</div>'; return; }
  const openG = games.filter(pickable), locked = games.filter(g => !pickable(g)), both = openG.length && locked.length;
  const card = g => `<div class="card">${teamBtn(g, 'away')}${mid(g)}${teamBtn(g, 'home')}</div>`;
  $('#games').innerHTML = (openG.length ? (both ? `<h2 class="grp">Open (${openG.length})</h2>` : '') + openG.map(card).join('') : '') +
    (locked.length ? (both ? `<h2 class="grp">Started or final (${locked.length})</h2>` : '') + locked.map(card).join('') : '') + clearLink();
  rollAll($('#games'));
}
/** "You're all set" once every open game this week is picked, and (below the games) a one-time offer of reminders. */
function renderAllSet() {
  const box = $('#allset'), own = mine(profile), openNow = games.filter(pickable);
  let html = '';
  if (own && openNow.length && !toPick().length)
    html += `<div class="allset">${ic('check')}<div><b>You're all set for ${esc(period.label)}</b><span>All ${openNow.length} open game${openNow.length === 1 ? ' is' : 's are'} picked. You can change a pick until its game kicks off.</span></div></div>`;
  box.innerHTML = html; box.classList.toggle('hide', !html);
  const offer = emailOffer() || remindOffer();          // below the games, so it never sits between you and your picks
  $('#offer').innerHTML = offer; $('#offer').classList.toggle('hide', !offer);
}
function renderScore() {
  // your column first, then everyone who picked this week, then the players who haven't (dimmed). A player the
  // administrator set aside only shows in a week they picked.
  const me = myProfile(), picked = p => games.some(g => picks[pk(p, g.id)] || hidden[pk(p, g.id)]);
  const others = profiles.filter(p => p !== me), idle = new Set(others.filter(p => !picked(p) && !isOut(p)));
  const cols = [...(me ? [me] : []), ...others.filter(picked), ...idle];
  const n = cols.length, W = Array(n).fill(0), L = Array(n).fill(0), P = Array(n).fill(0), N = Array(n).fill(0);
  const complete = isComplete(), pickOf = (p, id) => picks[pk(p, id)];
  // the most correct picks; from Week 12 of 2026 a tie goes to +/- for the week (pickem-core.js weekWinners)
  const w = weekWinners(wk(), games, cols, pickOf), pm = d => fmtDiff({d});
  const gold = new Set(complete && extra('gold') ? w.names : []);            // the week's winner: a gold column
  const lone = extra('lone') ? lonePicks(games.filter(g => !hiddenIn(g)), cols, pickOf) : {};   // a team only one player picked
  const cc = (p, base = '') => [base, idle.has(p) ? 'np' : '', gold.has(p) ? 'wcol' : ''].filter(Boolean).join(' ');
  if (games.length && !cols.some(picked)) {           // nobody has picked yet: the week's games, not a table of zeros
    $('#sctable').innerHTML = `<thead><tr><th>Game</th></tr></thead><tbody>${games.map(g => `<tr><td class="gm">${gameCell(g)}</td></tr>`).join('')}</tbody>`;
    $('#sctitle').innerHTML = `<h1>${esc(period.label)}</h1><span class="chip">No picks yet</span>`;
    $('#leader').replaceChildren();
    $('#scnote').innerHTML = 'Picks show up here as people make them.'; $('#scextra').replaceChildren();
    return;
  }
  let rows = '';
  for (const g of games) {
    let cells = '';
    cols.forEach((p, i) => {
      const o = outcome(p, g), ab = picks[pk(p, g.id)];
      if (o === 'N' && hidden[pk(p, g.id)]) { cells += `<td class="${cc(p, 'none')}" title="Picked. Hidden until kickoff"><span aria-hidden="true">&#128274;</span><span class="sr">Picked, hidden until kickoff</span></td>`; P[i]++; return; }
      if (o === 'N') { cells += `<td class="${cc(p, 'none')}"><span aria-hidden="true">\u2014</span><span class="sr">No pick</span></td>`; N[i]++; return; }
      if (o === 'P') P[i]++; else if (o === 'W') W[i]++; else if (o === 'L') L[i]++;
      cells += pickCell(g, ab, o, cc(p), lone[g.id] === p);
    });
    rows += `<tr><td class="gm" role="rowheader">${gameCell(g)}</td>${cells}</tr>`;
  }
  const sum = (cls, label, arr) => `<tr class="sum ${cls}"><td role="rowheader">${label}</td>${arr.map((v, i) => `<td class="${cc(cols[i])}"><span data-roll="s${cls}${esc(cols[i])}">${v}</span></td>`).join('')}</tr>`;
  rows += sum('c', 'Right', W) + sum('w', 'Wrong', L) + sum('p', 'To come', P) + sum('n', 'No pick', N);
  // the names stay at the top while the table scrolls; tap one to compare their picks with yours
  $('#sctable').innerHTML = `<thead><tr><th>Game</th>${cols.map(p => `<th class="${cc(p)}"${gold.has(p) ? ` title="Won ${esc(period.label)}"` : ''}>${badges(p)}` + (p === me ? esc(p)
    : `<button type="button" class="thbtn" data-cmp="${esc(p)}" aria-label="Compare ${esc(p)}'s picks with yours">${esc(p)}</button>`) + '</th>').join('')}</tr></thead><tbody>${rows}</tbody>`;

  const done = games.filter(g => g.state === 'post').length, liveN = games.filter(g => g.state === 'in').length;
  $('#sctitle').innerHTML = `<h1>${esc(period.label)}</h1>` + (!games.length ? '<span class="chip">No games</span>' : complete ? '<span class="chip ok">Final</span>'
    : `<span class="chip${liveN ? ' live' : ''}">${liveN ? `${liveN} live \u00B7 ` : ''}${done} of ${games.length} final</span>`);
  const lost = w.tied.filter(p => !w.names.includes(p)), usedTb = Object.keys(w.diff).length > 0;
  $('#leader').innerHTML = !w.best ? 'No correct picks yet'
    : (complete ? 'Week winner: ' : 'Leading: ') + `<b>${w.names.map(esc).join(', ')}</b> (${w.best} correct${usedTb ? `, ${pm(w.diff[w.names[0]])}${w.names.length > 1 ? ' each' : ''}` : ''})` +
      (lost.length ? `<small>Also ${w.best} correct: ${lost.map(p => `${esc(p)} (${pm(w.diff[p])})`).join(', ')}. +/\u2212 breaks the tie.</small>`
        : usedTb && w.names.length > 1 ? '<small>Tied on correct picks and on +/\u2212 too, so they share it.</small>' : '');
  $('#scnote').innerHTML = lgSettings.hidePicks && games.some(g => !(Date.parse(g.date) <= Date.now()))
    ? `${ic('lock')} Everyone's picks stay hidden until each game kicks off.` : '';
  const named = cols.filter(p => picked(p)), extraHtml = raceHtml(named) + awardsHtml(named);
  $('#scextra').innerHTML = extraHtml ? `<details class="more thisweek"${LS('thisWeek') === false ? '' : ' open'}><summary>This week</summary>${extraHtml}</details>` : '';
  rollAll($('#sctable'));
}
/** The Scorecard's game column: both teams with their scores (the winner bright), then the time or the status. */
function gameCell(g) {
  const w = winner(g), line = t => `<div class="gl${w && w !== 'TIE' && w !== t.abbr ? ' lost' : ''}">${t.logo ? `<img src="${esc(L(t.logo))}" alt="" loading="lazy">` : '<i></i>'}` +
    `<span>${esc(t.abbr)}</span>${g.state === 'pre' ? '' : `<b data-roll="c${esc(g.id)}${esc(t.abbr)}">${t.score}</b>`}</div>`;
  const when = g.state === 'in' ? `<small class="lv"><span class="sclive"></span>${esc(g.detail)}</small>`
    : g.state === 'post' ? `<small>${esc(g.detail || 'Final')}</small>` : `<small>${esc(shortKick(g))}</small>`;
  return line(g.away) + line(g.home) + when;
}
/** "Sun 1:00 PM" for a game this week, "Dec 7 1:00 PM" further out. */
function shortKick(g) {
  const d = new Date(g.date);
  if (isNaN(d)) return g.detail || '';
  const soon = Math.abs(d - Date.now()) < 6 * 86400e3;
  return d.toLocaleString([], soon ? {weekday: 'short', hour: 'numeric', minute: '2-digit'} : {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});
}
/** A scorecard cell in the picked team's colors, with its logo (or name) and a check or cross once the game is final. */
function pickCell(g, ab, o, more = '', lone = false) {
  const t = g.away.abbr === ab ? g.away : g.home.abbr === ab ? g.home : {color: '#334155', logo: ''};
  const res = o === 'W' ? '<span class="res">\u2713</span>' : o === 'L' ? '<span class="res">\u2717</span>' : o === 'T' ? '<span class="res">=</span>' : '';
  const say = ({W: ', right', L: ', wrong', T: ', a tie'}[o] || '') + (lone ? ', the only one to pick it' : '');
  return `<td class="pk${o === 'W' ? ' ok' : o === 'L' ? ' bad' : ''}${o && landing.has(g.id) ? ' land' : ''}${lone ? ' lone' : ''}${more ? ' ' + more : ''}" style="--c:${esc(t.color)};--fg:${contrast(t.color)}">` +
    (lone ? `<span class="wolf" title="Lone wolf: nobody else picked ${esc(ab)}" aria-hidden="true">\u26A1</span>` : '') +
    `<span class="in" aria-hidden="true">${t.logo ? `<img src="${esc(lightLogo(t.logo))}" alt="" loading="lazy">` : `<b>${esc(ab)}</b>`}${res}</span><span class="sr">${esc(ab + say)}</span></td>`;
}
function renderNote() {
  const t = mine(profile) && isOut(profile) ? "<b>You're set aside in this league.</b> Your picks are kept, but you can't make new ones until the administrator brings you back."
    : offseason ? "<b>Offseason.</b> The new season starts in September. Here's how last season ended."
    : period.pre ? '<b>Preseason.</b> These picks count only toward the preseason rankings on Standings, not the season.' : '';
  $('#pnote').innerHTML = t; $('#pnote').classList.toggle('hide', !t);
}
function render() { seasonNow(); renderNote(); renderWinCard(); renderPicks(); renderScore(); renderStandings(); updatePicksLeft(); updateNamesChip(); edges(); }
/** A soft fade on the edges of anything that scrolls sideways (tables, the bracket, rows of chips), on the side
 *  where there's more to see. */
function edges(root = document) {
  root.querySelectorAll('.tw, .edgy').forEach(t => {
    t.classList.toggle('more-r', t.scrollWidth - t.clientWidth - t.scrollLeft > 4);
    t.classList.toggle('more-l', t.scrollLeft > 4);
  });
}
document.addEventListener('scroll', e => { const t = e.target; if (t.classList && (t.classList.contains('tw') || t.classList.contains('edgy'))) edges(t.parentNode); }, true);
addEventListener('resize', () => edges());

// ---------------------------------------------------------------- season standings
let standSeason = null;                              // season shown on Standings (null = the current one)
const allSeasons = () => [...new Set(Object.keys(picks).map(k => +k.split('|')[1].split('-')[0]))].filter(Boolean).sort((a, b) => b - a);
const allWeeks = () => [...new Set(Object.keys(picks).map(k => k.split('|')[1]))]
  .filter(w => w.startsWith((standSeason || season) + '-')).sort((a, b) => weekOrder(a) - weekOrder(b));
const seasonWeeks = () => allWeeks().filter(w => !isPre(w));   // the preseason has its own rankings
const preWeeks = () => allWeeks().filter(isPre);
let seasonBusy = false, lastSeason = 0;

const diffCls = s => s.d > 0 ? 'pos' : s.d < 0 ? 'neg' : '';

/** Season standings from the picks and each week's results, in rank order: ranked the way this league chose
 *  (Admin > Standings; the rules are in pickem-core.js). The preseason always ranks by correct picks. */
const weekGames = key => key === wk() ? games : (LS('games.' + key) || []);
const ranking = () => readRanking(lgSettings);
const computeStandings = (weeks, rk = ranking()) => standingsOf(profiles, weeks, weekGames, (p, key, id) => picks[`${p}|${key}|${id}`], rk);
/** The ranking with every player's join week fixed to the one the whole season gives, for standings part way through
 *  the season (the arrows and the race), so a player who joins later is treated the same way all along. */
const pinned = (rk, st) => ({...rk, start: {...rk.start, ...Object.fromEntries(st.filter(s => s.join).map(s => [s.p, s.join]))}});
/** Each player's place before the latest week with results: {name: rank}, and that week's key (for the arrows). */
function placesBefore(weeks, rk) {
  const latest = weeks.filter(k => weekGames(k).some(g => g.state === 'post')).at(-1), i = weeks.indexOf(latest);
  if (i < 1) return null;
  const before = computeStandings(weeks.slice(0, i), rk).st.filter(s => !isOut(s.p));
  if (!before.some(s => s.c + s.l)) return null;
  const r = ranks(before), out = {};
  before.forEach((s, j) => { if (s.c + s.l && r[j]) out[s.p] = r[j]; });
  return {key: latest, rank: out};
}
/** How each ranking is explained (Standings, How it works, Admin, the archive and the CSV). */
const fillWord = rk => rk.fill === 'low' ? 'lowest score' : 'league average';
const dropWord = rk => `${rk.drop} worst week${rk.drop === 1 ? '' : 's'}`;
const rankShort = rk => ({pct: 'Ranked by Pct since joining', fill: `Ranked by points, with weeks before joining filled in at that week's ${fillWord(rk)}`,
  drop: `Ranked by points, leaving out each player's ${dropWord(rk)}`}[rk.mode] || 'Ranked by correct picks');
function rankNote(rk, need) {
  if (rk.mode === 'pct') return 'Ranked by Pct since joining: correct picks \u00F7 games played since each player\'s first week. Skipped games count as misses, and \u2014 marks weeks before a player joined.' +
    (need > 1 ? ` Players need ${need} weeks to be ranked.` : '');
  if (rk.mode === 'fill') return `Ranked by points: correct picks, with each week before a player joined filled in (in italics) at that week's ${fillWord(rk)}.`;
  if (rk.mode === 'drop') return `Ranked by points: correct picks, leaving out each player's ${dropWord(rk)} (crossed out).`;
  return 'Ranked by correct picks. The week columns show each week\'s correct picks.';
}
/** One sentence for the How to play card. */
const seasonRule = rk => ({pct: 'The season goes to the best Pct: the share of games you get right from the week you join.',
  fill: `The season goes to the most points. Weeks before you joined count as that week's ${fillWord(rk)}.`,
  drop: `The season goes to the most points, leaving out your ${dropWord(rk)}.`}[rk.mode] || 'The season goes to the most points.');
function rankHelp(rk) {
  const tie = 'A tie goes to +/\u2212: each pick adds the points its team won by, or subtracts the points it lost by.';
  if (rk.mode === 'pct') return `Players are ranked by Pct since joining: correct picks divided by the games played since their first week, so joining late doesn't hurt. A game you skip, or a week you forget, counts as a miss. You need ${rk.min} week${rk.min === 1 ? '' : 's'} to be ranked (fewer early in the season). ${tie.replace('+/\u2212', '+/\u2212 per game')}`;
  if (rk.mode === 'fill') return `Players are ranked by points: one for each correct pick. Each week before you joined counts as that week's ${fillWord(rk)}, so joining late doesn't hurt much. A week you forget after joining counts as 0. ${tie} Then Pct.`;
  if (rk.mode === 'drop') return `Players are ranked by points: one for each correct pick, leaving out your ${dropWord(rk)}. A missed week counts as 0, so it's left out first. ${tie} Then Pct.`;
  return `Players are ranked by correct picks for the season. A missed week counts as 0. ${tie} Then Pct, the share of your picks that were right.`;
}
/** A week's cell on Standings: the correct picks, or how the ranking treated that week. */
function weekCell(s, i, rk) {
  const v = s.by[i], t = s.tag[i];
  if (v === null) return '<td>\u2014</td>';
  if (t === 'out') return `<td class="wout" title="Before joining: not counted">\u2014<span class="sr">before joining, not counted</span></td>`;
  if (t === 'fill') return `<td class="wfill" title="Filled in: that week's ${esc(fillWord(rk))}">${s.wk[i]}<span class="sr"> filled in</span></td>`;
  if (t === 'drop') return `<td class="wdrop" title="Left out: one of the worst weeks"><s>${v}</s><span class="sr"> left out</span></td>`;
  return `<td>${v}</td>`;
}
// ---------------------------------------------------------------- competition extras (Admin > Competition)
// The crown for the latest week's winner, the defending champion's trophy, hot and cold, lone-wolf picks, the week
// race, the weekly awards, the winner card on Picks and the Hall of Champions (the rules are in pickem-core.js). Each
// league switches them on or off (settings/extras); all are on until switched off. Players the administrator has set
// aside (settings/inactive) are left off the Scorecard (unless they picked that week) and Standings.
const extra = k => extraOn(lgSettings, k);
const isOut = p => inactiveIn(lgSettings).has(p);
/** This season's weeks with picks (not the preseason), whichever season Standings is showing. */
const curWeeks = () => [...new Set(Object.keys(picks).map(k => k.split('|')[1]))]
  .filter(w => w.startsWith(season + '-') && !isPre(w)).sort((a, b) => weekOrder(a) - weekOrder(b));
/** A season's Super Bowl games (playoff week 5 until 2026, then week 4), and whether the season is over. */
const sbGames = yr => [5, 4].map(w => weekGames(`${yr}-3-${w}`)).find(l => l && l.length) || [];
const seasonOver = yr => weekIsFinal(sbGames(yr));
/** The current season so far, for the crown and the champion; redone with every redraw. Every player counts here,
 *  inactive or not, so each week keeps the winner it really had. */
let reign = {names: [], key: null, w: null, st: [], winners: [], champs: [], champYr: 0};
function seasonNow() {
  const {st, winners} = computeStandings(curWeeks(), ranking()), w = winners.at(-1) || null;
  reign = {names: w ? w.names : [], key: w ? w.key : null, w, st: st.filter(s => !isOut(s.p)), winners};
  reign.champYr = champYear(); reign.champs = defending();
}
/** The defending champion(s): this season's once the Super Bowl is final, else last season's from the season archive. */
const champYear = () => seasonOver(season) ? season : season - 1;
function defending() {
  const a = archives[champYear()];
  if (a) return a.champs || (a.champ ? [a.champ] : []);
  return seasonOver(season) && curWeeks().every(k => weekIsFinal(weekGames(k))) ? champions(reign.st) : [];
}
/** 🏆 for the defending champion and 👑 for the latest week's winner, after (or before) a player's name. */
function badges(p) {
  let h = '';
  if (extra('defend') && reign.champs.includes(p)) h += `<span class="bdg" title="${reign.champYr} champion" aria-label="${reign.champYr} champion">\u{1F3C6}</span>`;
  if (extra('crown') && reign.names.includes(p)) h += `<span class="bdg" title="Won ${esc(labelOf(reign.key))}" aria-label="won ${esc(labelOf(reign.key))}">\u{1F451}</span>`;
  return h;
}
/** "you" for your own name in a sentence. */
const who = p => p === myProfile() ? 'you' : p;
const Who = p => p === myProfile() ? 'You' : p;
const andList = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1);
/** A game with picks still hidden until kickoff (pick privacy): its picks can't be counted yet. */
const hiddenIn = g => profiles.some(p => hidden[pk(p, g.id)]);
/** The race for the week (Scorecard): weekRace() is only redone when a score, a game's state or a pick changes. */
let raceMemo = {sig: '', r: null};
function raceHtml(names) {
  if (!extra('race') || isComplete() || names.length < 2 || !games.some(g => g.state !== 'pre')) return '';
  const pickOf = (p, id) => picks[pk(p, id)];
  const sig = wk() + '|' + games.map(g => `${g.id}${g.state}${g.away.score}-${g.home.score}`).join() + '|' + names.map(p => p + ':' + games.map(g => pickOf(p, g.id) || '').join()).join(';');
  if (raceMemo.sig !== sig) raceMemo = {sig, r: weekRace(wk(), games, names, pickOf)};
  const r = raceMemo.r, lines = [], unknown = games.some(g => g.state !== 'post' && hiddenIn(g));
  if (r.now && r.now.best) {
    const tb = r.now.names.length < r.now.tied.length ? `, then ${fmtDiff({d: r.now.diff[r.now.names[0]]})} on +/\u2212` : '';
    lines.push(`<b>If these finish now:</b> ${esc(andList(r.now.names.map(Who)))} ${r.now.names.length > 1 ? 'share' : r.now.names[0] === myProfile() ? 'win' : 'wins'} the week (${r.now.best} correct${tb}).`);
  }
  if (unknown) lines.push('<span class="muted">Who can still win shows once every game has kicked off (picks are hidden until then).</span>');
  else if (r.clinched) lines.push(`<b>${esc(Who(r.clinched))}</b> ${r.clinched === myProfile() ? 'have' : 'has'} clinched the week.`);
  else if (r.left <= 16) {
    lines.push(r.out.length ? `<b>Can still win:</b> ${esc(andList(r.alive.map(who)))}. <b>Out:</b> ${esc(andList(r.out.map(who)))}.` : 'Everyone can still win the week.');
    const me = myProfile(), need = Object.keys(r.needs).sort((a, b) => (b === me) - (a === me));
    for (const p of need) lines.push(`${esc(Who(p))} ${p === me ? 'need' : 'needs'} ${esc(andList(r.needs[p]))} to win.`);
  }
  return lines.length ? `<div class="scx race2"><h4>Week race</h4>${lines.map(l => `<p>${l}</p>`).join('')}</div>` : '';
}
/** The week's awards (Scorecard), once every game is final. */
function awardsHtml(names) {
  if (!extra('awards') || !isComplete()) return '';
  const a = weekAwards(games, names, (p, id) => picks[pk(p, id)]), g = id => games.find(x => x.id === id);
  const beat = (x, w) => { const W = x.away.abbr === w ? x.away : x.home, L = W === x.away ? x.home : x.away; return `${W.abbr} beat ${L.abbr} ${W.score}-${L.score}`; };
  const lines = [];
  if (a.upset) { const x = g(a.upset.id), n = a.upset.names;
    lines.push(`<span class="aw">\u{1F3AF}</span><span><b>Upset of the week:</b> ${esc(andList(n.map(Who)))} ${n.length === 1 ? 'alone ' : ''}picked ${esc(a.upset.team)}${n.length > 1 ? ` (${n.length} of ${a.upset.of})` : ''}. ${esc(beat(x, a.upset.team))}.</span>`); }
  if (a.ouch) { const x = g(a.ouch.id);
    lines.push(`<span class="aw">\u{1F62C}</span><span><b>Ouch:</b> ${a.ouch.wrong === a.ouch.of ? 'everyone' : `${a.ouch.wrong} of ${a.ouch.of}`} picked ${esc(a.ouch.team)}. ${esc(beat(x, a.ouch.winner))}.</span>`); }
  return lines.length ? `<div class="scx awards"><h4>Weekly awards</h4>${lines.map(l => `<p>${l}</p>`).join('')}</div>` : '';
}
/** The best call of a week's winner: their right pick the fewest others made (under half of those who picked it). */
function bestCall(p, key) {
  const list = weekGames(key), all = profiles.filter(q => !isOut(q) || list.some(g => picks[`${q}|${key}|${g.id}`]));
  let best = null;
  for (const g of list) {
    const w = winner(g), mineP = picks[`${p}|${key}|${g.id}`];
    if (!w || w === 'TIE' || mineP !== w) continue;
    const by = all.filter(q => picks[`${q}|${key}|${g.id}`]), same = by.filter(q => picks[`${q}|${key}|${g.id}`] === w).length;
    if (by.length < 3 || same / by.length >= 0.5) continue;
    if (!best || same / by.length < best.share) best = {share: same / by.length, same, of: by.length, team: w, opp: g.away.abbr === w ? g.home.abbr : g.away.abbr};
  }
  return best;
}
/** The winner card at the top of Picks: who won the latest week, for the first four days after it (until dismissed). */
function renderWinCard() {
  const box = $('#wincard'), w = reign.w, me = myProfile();
  const show = extra('card') && w && mode === 'nfl' && wk() !== w.key && weekOrder(wk()) > weekOrder(w.key) && wk().startsWith(season + '-') && !seen('wincard.' + w.key);
  const list = show ? weekGames(w.key) : [], end = Math.max(0, ...list.map(g => Date.parse(g.date) || 0));
  if (!show || Date.now() - end > 4 * 86400e3) { box.replaceChildren(); box.classList.add('hide'); return; }
  const label = labelOf(w.key), one = w.names.length === 1 ? w.names[0] : null, n = list.filter(g => winner(g) && winner(g) !== 'TIE').length;
  const title = one ? (one === me ? `You won ${label}!` : `${one} won ${label}`) : `${andList(w.names.map(Who))} shared ${label}`;
  const run = one && extra('streaks') ? winStreaks(reign.winners).now[one] : 0, call = one ? bestCall(one, w.key) : null;
  box.innerHTML = `<div class="wincard"><span class="wci" aria-hidden="true">\u{1F451}</span><div class="wct"><b>${esc(title)}</b>` +
    `<span>${w.best} of ${n} right${w.diff !== undefined ? `, ${esc(fmtDiff({d: w.diff}))} on the tiebreaker` : ''}${run ? ` \u2022 ${run} weeks in a row` : ''}</span>` +
    (call ? `<span>Best call: ${esc(call.team)} over ${esc(call.opp)}, ${call.same === 1 ? `the only one to pick ${esc(call.team)}` : `picked by ${call.same} of ${call.of}`}</span>` : '') +
    `<button type="button" class="linkbtn" data-wc="see">See the week</button></div>` +
    `<button type="button" class="iconbtn wcx" data-wc="ok" aria-label="Dismiss">&times;</button></div>`;
  box.classList.remove('hide');
}
$('#wincard').addEventListener('click', e => {
  const b = e.target.closest('[data-wc]'); if (!b || !reign.w) return;
  const key = reign.w.key;
  if (b.dataset.wc === 'ok') { markSeen('wincard.' + key); renderWinCard(); return; }
  const i = PERIODS.findIndex(p => `${season}-${p.type}-${p.week}` === key);
  if (i >= 0) { setPeriod(i, -1); showTab('score'); }
});

function renderStandings() {
  const rk = ranking(), weeks = seasonWeeks(), all = computeStandings(weeks, rk), {winners, finals, need} = all, me = myProfile();
  const st = all.st.filter(s => !isOut(s.p)), now = !standSeason;           // players set aside are left off
  const pin = pinned(rk, st), was = placesBefore(weeks, pin), rn = ranks(st), pct = rk.mode === 'pct';
  const hc = now && extra('hot') ? hotCold(st.map(s => s.p), weeks, weekGames, (p, k, id) => picks[`${p}|${k}|${id}`]) : {};
  const heat = p => { const h = hc[p]; return h ? `<span class="heat ${h.t}" title="${h.t === 'hot' ? 'Hot' : 'Cold'}: ${Math.round(h.pct * 100)}% right over the last 3 weeks (league ${Math.round(h.league * 100)}%)">${h.t === 'hot' ? '\u{1F525}' : '\u{1F9CA}'}<span class="sr"> ${h.t}</span></span>` : ''; };
  // the ranking's own number comes first; Pct since joining shows the games it counts instead of wrong picks
  const head = pct ? ['Pct', 'Correct', 'Games', '+/\u2212', 'Weeks Won'] : rk.mode === 'total' ? ['Correct', 'Wrong', '+/\u2212', 'Pct', 'Weeks Won']
    : ['Points', 'Correct', 'Wrong', '+/\u2212', 'Pct', 'Weeks Won'];
  const rows = st.map((s, i) => {
    const rank = rn[i], tot = s.c + s.l, old = was && was.rank[s.p], mv = tot && old && rank ? old - rank : 0;
    const arrow = !was || !tot || !rank ? '' : !old ? '<span class="rkmv nw" title="New">NEW</span>'
      : mv ? `<span class="rkmv ${mv > 0 ? 'up' : 'dn'}" title="${mv > 0 ? 'Up' : 'Down'} ${Math.abs(mv)} since ${esc(weekLabel(was.key))}">${mv > 0 ? '\u25B2' : '\u25BC'}${Math.abs(mv)}</span>` : '';
    const name = s.p !== me && me ? `<button type="button" class="thbtn" data-cmp="${esc(s.p)}" aria-label="Compare ${esc(s.p)}'s picks with yours">${esc(s.p)}</button>` : esc(s.p);
    const rkCell = rank ? `<span class="rk${tot && rank <= 3 ? ' r' + rank : ''}">${rank}</span>`
      : `<span class="rk un" title="${tot ? `Not ranked yet: needs ${need} weeks` : 'No picks yet'}">\u2013</span>`;
    const diff = `<td class="${diffCls(s)}">${tot ? fmtDiff(s) : '\u2014'}</td>`;
    const cells = pct ? `<td class="key">${fmtScore(s, 'pct')}</td><td>${s.cnt}</td><td>${s.of}</td>${diff}<td>${s.won}</td>`
      : (rk.mode === 'total' ? '' : `<td class="key">${s.score}</td>`) + `<td${rk.mode === 'total' ? ' class="key"' : ''}>${s.c}</td><td>${s.l}</td>${diff}<td>${fmtPct(s)}</td><td>${s.won}</td>`;
    return `<tr data-key="${esc(s.p)}" class="${rank === 1 && tot ? 'lead' : ''}${rank ? '' : ' unr'}${s.join || tot ? '' : ' np'}"><td>${rkCell}${name}${now ? badges(s.p) : ''}${heat(s.p)}${arrow}</td>` + cells +
      s.by.map((v, j) => weekCell(s, j, rk)).join('') + '</tr>';
  });
  // rows slide to their new places when the order changes (a game just finished, say)
  flip($('#sttable'), 'tr[data-key]', () => { $('#sttable').innerHTML = '<tr><th>Player</th>' + head.map((h, i) => `<th${i === 0 ? ' class="key"' : ''}>${h}</th>`).join('') +
    weeks.map(k => `<th>${esc(weekLabel(k))}</th>`).join('') + '</tr>' + rows.join(''); });
  const shown = standSeason || season, seasons = allSeasons();
  if (document.activeElement && document.activeElement.id === 'stseason') { /* being chosen: don't rebuild it */ } else
  $('#sttitle').innerHTML = `<h1>${esc(shown)} season</h1>` + (weeks.length ? `<span class="chip">${finals} week${finals === 1 ? '' : 's'} final</span>` : '') +
    (seasons.length > 1 ? `<select id="stseason" aria-label="Season">${seasons.map(y => `<option value="${y}"${y === shown ? ' selected' : ''}>${y}</option>`).join('')}</select>` : '');
  renderRace(weeks, st, pin);
  renderPreseason();
  renderTrophies(st, winners, shown);
  renderMyStats(weeks, st.find(s => s.p === me), rk);
  renderPastSeasons();
  standArrival();
  seasonFx();
  weekFx(winners);
  // how the league ranks, as a chip that opens the explanation (the long version lives in How it works)
  if (seasonBusy) $('#stnote').innerHTML = `<span class="chip">${ic('clock')} Loading earlier weeks\u2026</span>`;
  else $('#stnote').innerHTML = weeks.length
    ? `<button type="button" class="chip" data-help="rank">${esc(rankShort(rk).replace(/^Ranked by /, '').replace(/^./, c => c.toUpperCase()))} ${ic('info')}</button>`
    : `<div class="empty"><b>${preWeeks().length ? 'The season starts with Week 1' : 'Standings start after Week 1'}</b>` +
      (preWeeks().length ? 'Preseason picks are ranked separately below.' : 'Once a week is played, everyone shows up here.') + '</div>';
  $('#sttable').closest('.tw').classList.toggle('hide', !weeks.length);
}

// ---- the season race: everyone's ranking number week by week (correct picks or points added up, or Pct since
// joining). You (blue) and the leader (orange; the runner-up when you lead) stand out and the rest are gray. Tap or
// hover (or use the arrow keys) for every player's number at a week; the standings table above has each week's.
function niceStep(raw) { const p = 10 ** Math.floor(Math.log10(raw || 1)); return [1, 2, 5, 10].map(m => m * p).find(x => x >= raw) || 10 * p; }
/** The race in words, for screen readers: who leads, and where you are. */
function raceSay(ranked, me, fmtV, pct) {
  const val = x => fmtV(pct ? (x.of ? x.score : null) : x.score), first = ranked[0], mi = ranked.findIndex(x => x.p === me);
  if (!first) return '';
  const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  return ` ${esc(first.p)} leads with ${esc(val(first))}.` + (mi > 0 ? ` You're ${ord(mi + 1)} with ${esc(val(ranked[mi]))}.` : mi === 0 ? ' That\'s you.' : '');
}
function renderRace(weeks, st, rk) {
  const box = $('#race'), me = myProfile(), pct = rk.mode === 'pct';
  const cols = weeks.map((k, i) => ({k, i})).filter(({k}) => weekGames(k).some(g => g.state === 'post'));
  const ranked = st.filter(s => s.c + s.l);
  if (cols.length < 2 || ranked.length < 2) { box.replaceChildren(); box.raceHtml = ''; return; }
  // each player's number after each week: the standings up to that week (null before a pct player's first week)
  const after = cols.map(({i}) => new Map(computeStandings(weeks.slice(0, i + 1), rk).st.map(s => [s.p, pct ? (s.of ? s.score : null) : s.score])));
  const series = ranked.map(s => ({p: s.p, v: after.map(m => m.get(s.p) ?? null)}));
  const last = sr => sr.v.at(-1), you = series.find(x => x.p === me), other = series.find(x => x !== you);   // the leader, or the runner-up if you lead
  const role = x => x === you ? 'you' : x === other ? 'lead' : 'oth';
  const W = 340, H = 196, L = 30, R = 70, T = 12, B = 22, vals = series.flatMap(sr => sr.v).filter(v => v !== null);
  let lo = 0, top, step;
  if (pct) {                                                   // Pct: from just under the lowest to just over the highest
    lo = Math.max(0, Math.floor(Math.min(...vals) * 10) / 10); top = Math.min(1, Math.ceil(Math.max(...vals) * 10) / 10);
    if (top - lo < .2) { if (top < 1) top = Math.min(1, lo + .2); else lo = .8; }
    step = top - lo > .6 ? .2 : .1;
  } else { const max = Math.max(1, ...vals); step = niceStep(max / 3); top = Math.ceil(max / step) * step; }
  const fmtV = v => v === null ? '\u2014' : pct ? fmtScore({score: v, of: 1}, 'pct') : String(v);
  const x = i => L + i * (W - L - R) / (cols.length - 1), y = v => T + (1 - (v - lo) / (top - lo)) * (H - T - B);
  const ticks = Array.from({length: Math.round((top - lo) / step) + 1}, (_, i) => lo + i * step);
  const every = Math.ceil(cols.length / 7);                     // x labels that fit side by side
  const path = sr => sr.v.map((v, i) => v === null ? '' : `${i && sr.v[i - 1] !== null ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const order = [...series.filter(sr => role(sr) === 'oth'), other, you].filter(Boolean);   // highlighted lines on top
  const end = sr => ({sr, yy: y(last(sr))}), ends = [you, other].filter(sr => sr && last(sr) !== null).map(end);
  const labelOk = ends.length < 2 || Math.abs(ends[0].yy - ends[1].yy) >= 13;   // close together: the legend and readout carry them
  const nameOf = sr => sr === you ? 'You' : sr.p;
  const what = pct ? 'Pct since joining' : rk.mode === 'total' ? 'Correct picks added up' : 'Points added up';
  const html = `<div class="wzbox race"><h4>Season race</h4>` +
    `<div class="legend">${you ? '<span><i class="k you"></i>You</span>' : ''}${other ? `<span><i class="k lead"></i>${esc(other.p)}${you && other.p === ranked[1].p && you.p === ranked[0].p ? ' (2nd)' : ' (leader)'}</span>` : ''}` +
    `${series.length > 2 || !you ? '<span><i class="k oth"></i>Everyone else</span>' : ''}</div>` +
    `<div class="racewrap"><svg viewBox="0 0 ${W} ${H}" tabindex="0" role="img" aria-label="Season race: ${what} by week.${raceSay(ranked, me, fmtV, pct)} Use the left and right arrow keys to read each week.">` +
    ticks.map(v => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"></line><text class="ax" x="${L - 6}" y="${y(v) + 3}" text-anchor="end">${pct ? Math.round(v * 100) + '%' : v}</text>`).join('') +
    cols.map(({k}, i) => (i % every === 0 || i === cols.length - 1) && !(i !== cols.length - 1 && cols.length - 1 - i < every)
      ? `<text class="ax" x="${x(i)}" y="${H - 6}" text-anchor="middle">${esc(weekLabel(k))}</text>` : '').join('') +
    order.map(sr => `<path class="rline ${role(sr)}" d="${path(sr)}"></path>`).join('') +
    ends.map(({sr, yy}) => `<circle class="rdot ${role(sr)}" cx="${x(cols.length - 1)}" cy="${yy}" r="4"></circle>` +
      (labelOk ? `<text class="rlab" x="${x(cols.length - 1) + 9}" y="${yy + 4}">${esc(nameOf(sr))} ${fmtV(last(sr))}</text>` : '')).join('') +
    `<line class="xh hide" y1="${T}" y2="${H - B}"></line></svg><div class="racetip hide" role="status"></div></div></div>`;
  if (box.raceHtml === html) return;                            // nothing changed: leave it (and any line still drawing in) alone
  box.innerHTML = html; box.raceHtml = html;
  if (Date.now() < raceDrawUntil) drawRace();
  const svg = box.querySelector('svg'), xh = svg.querySelector('.xh'), tip = box.querySelector('.racetip');
  let at = -1;
  const show = i => {
    at = Math.max(0, Math.min(cols.length - 1, i));
    xh.setAttribute('x1', x(at)); xh.setAttribute('x2', x(at)); xh.classList.remove('hide');
    tip.replaceChildren();                                      // names are players' own text: built with textContent
    const head = document.createElement('div'); head.className = 'th';
    head.textContent = `${pct ? 'Pct' : rk.mode === 'total' ? 'Total correct' : 'Points'} after ${weekLabel(cols[at].k)}`;
    tip.append(head);
    for (const sr of [...series].sort((a, b) => (b.v[at] ?? -1) - (a.v[at] ?? -1))) {
      const row = document.createElement('div'), k = document.createElement('i'), v = document.createElement('b'), n = document.createElement('span');
      k.className = 'k ' + role(sr); v.textContent = fmtV(sr.v[at]); n.textContent = nameOf(sr);
      row.append(k, v, n); tip.append(row);
    }
    tip.classList.remove('hide');
    tip.style.left = (x(at) / W > .55 ? 0 : 50) + '%';         // keep it beside the crosshair, inside the card
  };
  const hide = () => { xh.classList.add('hide'); tip.classList.add('hide'); at = -1; };
  const pick = e => { const r = svg.getBoundingClientRect(), sx = (e.clientX - r.left) / r.width * W; show(Math.round((sx - L) / ((W - L - R) / (cols.length - 1)))); };
  svg.addEventListener('pointermove', pick);
  svg.addEventListener('pointerdown', pick);
  svg.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); });
  svg.addEventListener('focus', () => show(cols.length - 1));
  svg.addEventListener('blur', hide);
  svg.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); show((at < 0 ? cols.length - 1 : at) + (e.key === 'ArrowLeft' ? -1 : 1)); }
    if (e.key === 'Escape') hide();
  });
}

/** Preseason rankings: preseason picks only, ranked like the season (correct picks, then +/-, then Pct). */
function renderPreseason() {
  const box = $('#preseason'), weeks = preWeeks();
  const ranked = computeStandings(weeks, {mode: 'total'}).st.filter(s => s.c + s.l);     // already in rank order
  if (!ranked.length) {
    box.innerHTML = weeks.length ? '<div class="wzbox" style="margin:0 12px 12px"><h4>Preseason rankings</h4><div class="muted">Results show here once preseason games finish. They don\'t count toward the season.</div></div>' : '';
    return;
  }
  const rn = ranks(ranked);
  const rows = ranked.map((s, i) => {
    const rank = rn[i];
    return `<tr${rank === 1 ? ' class="lead"' : ''}><td><span class="rk${rank <= 3 ? ' r' + rank : ''}">${rank}</span>${esc(s.p)}</td><td>${s.c}</td><td>${s.l}</td>` +
      `<td class="${diffCls(s)}">${fmtDiff(s)}</td><td>${fmtPct(s)}</td></tr>`;
  }).join('');
  box.innerHTML = `<div class="wzbox" style="margin:0 12px 12px"><h4>Preseason rankings</h4><div class="tw"><table class="pretable">` +
    `<tr><th>Player</th><th>Correct</th><th>Wrong</th><th>+/\u2212</th><th>Pct</th></tr>${rows}</table></div>` +
    `<div class="muted" style="font-size:12px;margin-top:6px">Just for fun: preseason picks don't count toward the season standings.</div></div>`;
}

// ---- Season archive (/leagues/<db>/archive/<season>): final standings kept for good, plus a CSV download
let archives = {}, archLoaded = '';                  // archLoaded: the league whose archive was read from the database
async function loadArchives() {
  const lg = league;
  try { const a = (await dbCall('GET', dbBase() + '/archive')) || {}; if (lg !== league) return; archives = a; setlsl(lg, 'archive', a); archLoaded = lg; }
  catch (e) { /* offline or older rules */ }
  render(); renderArchiveAdmin();
  autoArchive();
}
const champsOf = a => a ? (a.champs || (a.champ ? [a.champ] : [])) : [];
const fmtPct3 = (c, l) => c + l ? (c / (c + l)).toFixed(3).replace(/^0/, '') : '\u2014';
/** Hall of Champions: each saved season's champion, CFP bracket winner and most weeks won, newest first. */
function hallHtml(yrs) {
  const rows = yrs.filter(y => champsOf(archives[y]).length).map(y => {
    const a = archives[y], won = Math.max(0, ...(a.rows || []).map(r => r.won || 0)), most = (a.rows || []).filter(r => won && r.won === won).map(r => r.p);
    return `<div class="hrow"><b class="hy">${esc(y)}</b><div><span class="hc">\u{1F3C6} ${esc(andList(champsOf(a)))}</span>` +
      (a.cfpWinner ? `<span>\u{1F3C8} CFP bracket: ${esc(a.cfpWinner)}</span>` : '') +
      (most.length ? `<span>\u{1F451} Most weeks won: ${esc(andList(most))} (${won})</span>` : '') + '</div></div>';
  });
  return rows.length ? `<div class="wzbox hall" style="margin:0 12px 12px"><h4>Hall of Champions</h4>${rows.join('')}</div>` : '';
}
function renderPastSeasons() {
  const box = $('#pastseasons'), yrs = Object.keys(archives).sort((a, b) => b - a);
  if (!yrs.length) { box.replaceChildren(); return; }
  box.innerHTML = (extra('hall') ? hallHtml(yrs) : '') + '<div class="wzbox" style="margin:0 12px 12px"><h4>Past seasons</h4>' + yrs.map(y => {
    const a = archives[y] || {}, rows = a.rows || [], top = rows[0], rk = readRanking({rank: a.rank || {mode: 'total'}}), ch = champsOf(a);
    const head = `<b>${esc(y)}</b> ${ch.length ? `\u{1F3C6} ${esc(andList(ch))}` : top ? `Leader: ${esc(top.p)}` : ''}${a.cfpWinner ? ` \u2022 CFP bracket: ${esc(a.cfpWinner)}` : ''}`;
    // rows are kept in the order they were ranked when the season was saved, with their rank (n) and number (s) since 2026
    const pts = rk.mode === 'fill' || rk.mode === 'drop', has = v => typeof v === 'number';
    const body = rows.map((r, i) => {
      const n = 'n' in r ? r.n : i + 1;
      const pct = rk.mode === 'pct' && has(r.s) ? fmtScore({score: r.s, of: 1}, 'pct') : fmtPct3(r.c, r.l);
      return `<tr><td><span class="rk${n && n <= 3 ? ' r' + n : n ? '' : ' un'}">${n || '\u2013'}</span>${esc(r.p)}</td>${pts ? `<td>${has(r.s) ? r.s : r.c}</td>` : ''}<td>${r.c}-${r.l}</td>` +
        `<td class="${diffCls(r)}">${fmtDiff(r)}</td><td>${pct}</td><td>${r.won || 0}</td></tr>`;
    }).join('');
    return `<details class="past"><summary>${head}<small>${a.weeks || 0} weeks</small></summary><div class="tw" style="margin:8px 0 0"><table>` +
      `<tr><th>Player</th>${pts ? '<th>Points</th>' : ''}<th>W-L</th><th>+/\u2212</th><th>${rk.mode === 'pct' ? 'Pct since joining' : 'Pct'}</th><th>Weeks won</th></tr>${body}</table></div>` +
      (a.rank ? `<div class="muted" style="font-size:12px;margin-top:6px">${esc(rankShort(rk))}.</div>` : '') + '</details>';
  }).join('') + '</div>';
}
function renderArchiveAdmin() {
  if (!isAdmin()) return;
  const sel = $('#arseason'), cur = sel.value, yrs = [...new Set([season, ...allSeasons(), ...Object.keys(archives).map(Number)])].filter(Boolean).sort((a, b) => b - a);
  sel.innerHTML = yrs.map(y => `<option value="${y}"${String(y) === cur ? ' selected' : ''}>${y}</option>`).join('');
  const a = archives[sel.value];
  $('#arstate').textContent = a ? `Saved ${new Date(a.at).toLocaleDateString([], {month: 'short', day: 'numeric', year: 'numeric'})}: ${(a.rows || []).length} players, ${a.weeks || 0} weeks.` : 'Not saved yet.';
}
/** Standings for one season, with every week's results loaded first (players set aside are left off). */
async function seasonStandings(yr) {
  const was = standSeason;
  standSeason = yr === season ? null : yr;
  try { await loadSeason(true); const r = computeStandings(seasonWeeks()); return {...r, st: r.st.filter(s => !isOut(s.p)), weeks: seasonWeeks()}; }
  finally { standSeason = was; renderStandings(); }
}
/** Saves a season's final standings to the archive (with its champion once the Super Bowl is final). */
async function archiveSeason(yr) {
  const {st, finals, weeks} = await seasonStandings(yr), rk = ranking(), rn = ranks(st);
  const rec = {at: Date.now(), weeks: finals, rank: {mode: rk.mode, min: rk.min, fill: rk.fill, drop: rk.drop},
    rows: st.map((r, i) => ({r, n: rn[i]})).filter(({r}) => r.c + r.l)
      .map(({r, n}) => ({p: r.p, n: n || 0, s: r.score, c: r.c, l: r.l, d: r.d, won: r.won, perfect: r.perfect, best: r.best}))};
  if (seasonOver(yr) && rec.rows.length && rec.rows[0].n) { rec.champs = champions(st); rec.champ = rec.champs.join(', '); }
  if (K && cfp.season === yr && cfp.br && cfp.br.finalTotal !== null && cfp.all) {          // the CFP bracket winner, once the title game is final
    const lb = K.leaderboard(cfp.br, cfp.all, cfp.s.scoring);
    if (lb.length) rec.cfpWinner = lb.filter(r => r.rank === 1).map(r => r.name).join(', ');
  }
  if (!rec.rows.length) throw new Error(`No finished games with picks in ${yr}.`);
  await dbCall('PUT', dbBase() + '/archive/' + yr, rec);
  archives[yr] = rec; setlsl(league, 'archive', archives); render(); renderArchiveAdmin();
  return {rec, weeks};
}
async function saveArchive() {
  const m = $('#armsg'), yr = +$('#arseason').value; m.classList.remove('ok');
  if (archives[yr] && !await ask(`Replace the saved ${yr} standings?`, `The ${yr} standings saved before are replaced by the standings as they are now.`, {ok: 'Replace'})) return;
  $('#arsave').disabled = true; m.textContent = 'Working\u2026';
  try {
    const {weeks} = await archiveSeason(yr);
    m.classList.add('ok'); m.textContent = `Saved the ${yr} standings (${weeks.length} weeks).`; adminLog(`Saved the ${yr} season standings`);
  } catch (e) { m.textContent = e.status ? friendly(e) : e.message; }
  $('#arsave').disabled = false;
}
/** Once the Super Bowl is final, the season saves itself the next time an administrator opens the app (Admin >
 *  Season archive can switch this off). Tried once per visit; the CFP bracket winner goes in if the page has it. */
let autoTried = '';
async function autoArchive() {
  const tag = league + season;
  if (autoTried === tag || archLoaded !== league || !isAdmin() || !extra('autosave') || archives[season] || !seasonOver(season)) return;
  autoTried = tag;
  try {
    if (cfp.s && cfp.s.on && !(cfp.season === season && cfp.all)) await loadCfp(true).catch(() => {});
    const {rec} = await archiveSeason(season);
    adminLog(`Saved the ${season} season standings automatically (the Super Bowl is final)${rec.champ ? `: ${rec.champ} is the champion` : ''}`);
    toast(`The ${season} season is saved under Past seasons`);
  } catch (e) { /* offline or older rules: the Save button still works */ }
}
async function downloadCsv() {
  const m = $('#armsg'), yr = +$('#arseason').value; m.classList.remove('ok'); m.textContent = 'Working\u2026';
  try {
    const {st, weeks} = await seasonStandings(yr), rk = ranking(), rn = ranks(st);
    const q = v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
    const extra = rk.mode === 'total' ? [] : [rk.mode === 'pct' ? 'Pct since joining' : 'Points'];
    // week columns: each week's correct picks, as the ranking counted them (filled in, left out, or before joining)
    const cell = (r, i) => r.by[i] === null ? '' : r.tag[i] === 'out' ? 'before joining' : r.tag[i] === 'fill' ? `${r.wk[i]} (filled in)` : r.tag[i] === 'drop' ? `${r.by[i]} (left out)` : r.by[i];
    const lines = [['Rank', 'Player', ...extra, 'Correct', 'Wrong', '+/-', 'Pct', 'Weeks won', 'Perfect weeks', 'Joined', ...weeks.map(weekLabel)].map(q).join(',')];
    st.forEach((r, i) => lines.push([rn[i] || '', r.p, ...(extra.length ? [fmtScore(r, rk.mode)] : []), r.c, r.l, r.d, fmtPct3(r.c, r.l), r.won, r.perfect,
      r.join ? weekLabel(r.join) : '', ...weeks.map((_, j) => cell(r, j))].map(q).join(',')));
    lines.push('', q(rankNote(rk, 0)));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lines.join('\r\n') + '\r\n'], {type: 'text/csv'}));
    a.download = `pickem-${league}-${yr}-standings.csv`.replace(/[^\w.-]+/g, '-');
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    m.classList.add('ok'); m.textContent = 'Downloaded.';
  } catch (e) { m.textContent = e.message; }
}

/** Trophy case: weekly wins, perfect weeks, the season's longest streak, the champion, and each week's winner. */
function renderTrophies(st, winners, yr) {
  const box = $('#trophies');
  if (!winners.length) { box.replaceChildren(); return; }
  const streak = Math.max(0, ...st.map(s => s.best)), champ = new Set(seasonOver(yr) ? champions(st) : []);   // standings are already in rank order
  const runs = extra('streaks') ? winStreaks(winners).best : {};
  const rows = st.filter(s => s.won || s.perfect || (streak && s.best === streak)).map(s => `<div class="tr"><b>${esc(s.p)}</b><span>` +
    [champ.has(s.p) && '\u{1F3C6} Champion', s.won && `\u{1F451} ${s.won}`, runs[s.p] && `${runs[s.p]} in a row`, s.perfect && `\u{1F4AF} ${s.perfect}`,
      streak > 2 && s.best === streak && `\u{1F525} ${streak} straight`].filter(Boolean).map(x => `<i>${x}</i>`).join('') + '</span></div>').join('');
  box.innerHTML = `<div class="wzbox"><h4>Trophy case</h4><p class="muted small">\u{1F451} weeks won \u00B7 \u{1F4AF} perfect weeks \u00B7 \u{1F525} longest run of right picks</p>${rows}` +
    `<details class="more"><summary>Week by week</summary><div class="wkw">${winners.slice().reverse().map(w => `<span>${esc(weekLabel(w.key))}: <b>${w.names.map(esc).join(', ')}</b> (${w.best}${w.diff !== undefined ? `, ${fmtDiff({d: w.diff})}` : ''})</span>`).join('')}</div></details></div>`;
}

/** "Your season": weekly correct picks as a bar chart, streaks, and the teams you pick best and worst. */
function renderMyStats(weeks, row, rk) {
  const me = myProfile(), box = $('#mystats');
  if (!me || !weeks.length) { box.replaceChildren(); return; }
  const perWeek = [], seq = [], teams = {};
  let c = 0, l = 0;
  for (const key of weeks) {
    const list = key === wk() ? games : (LS('games.' + key) || []);
    let wc = 0, wl = 0;
    for (const g of [...list].sort(byDate)) {
      const p = picks[`${me}|${key}|${g.id}`];
      if (!p || g.state !== 'post') continue;
      const w = winner(g); if (w === 'TIE') continue;
      const right = p === w, t = g.away.abbr === p ? g.away : g.home;
      if (right) { wc++; c++; } else { wl++; l++; }
      seq.push(right);
      const e = teams[p] || (teams[p] = {abbr: p, logo: t.logo, c: 0, l: 0}); if (right) e.c++; else e.l++;
    }
    perWeek.push({key, label: weekLabel(key), c: wc, n: wc + wl});
  }
  if (!c && !l) { box.replaceChildren(); return; }
  let cur = 0, best = 0, run = 0;
  for (const r of seq) { run = r ? run + 1 : 0; best = Math.max(best, run); }
  for (let i = seq.length - 1; i >= 0 && seq[i] === seq[seq.length - 1]; i--) cur++;
  const curTxt = seq[seq.length - 1] ? `${cur} right` : `${cur} wrong`;
  // bar chart: one series, so no legend; values on tap
  const W = 320, Hh = 120, pad = 18, max = Math.max(1, ...perWeek.map(w => w.n)), bw = Math.min(26, (W - 8) / perWeek.length - 2);
  const x = i => 4 + i * ((W - 8) / perWeek.length) + ((W - 8) / perWeek.length - bw) / 2, y = v => Hh - pad - (v / max) * (Hh - pad - 8);
  const top = perWeek.reduce((a, b) => (b.c > a.c ? b : a), perWeek[0]);
  const bars = perWeek.map((w, i) => {
    const h = Math.max(0, y(0) - y(w.c)), r = Math.min(4, h / 2, bw / 2);
    const path = h > 0 ? `M${x(i)},${y(0)} V${y(w.c) + r} Q${x(i)},${y(w.c)} ${x(i) + r},${y(w.c)} H${x(i) + bw - r} Q${x(i) + bw},${y(w.c)} ${x(i) + bw},${y(w.c) + r} V${y(0)} Z` : '';
    return `<g data-wk="${i}">${path ? `<path class="bar${w === top && w.c ? ' best' : ''}" d="${path}"><title>${esc(w.label)}: ${w.c} of ${w.n} correct</title></path>` : ''}` +
      `<rect class="hit" x="${x(i) - 1}" y="0" width="${bw + 2}" height="${Hh}"></rect>` +
      `<text x="${x(i) + bw / 2}" y="${Hh - 4}" text-anchor="middle">${esc(w.label)}</text>` +
      (w === top && w.c ? `<text x="${x(i) + bw / 2}" y="${y(w.c) - 4}" text-anchor="middle" class="best">${w.c}</text>` : '') + '</g>';
  }).join('');
  let ranked = Object.values(teams).filter(t => t.c + t.l >= 2);
  if (ranked.length < 3) ranked = Object.values(teams);              // early in the season, use every team picked
  const pct = t => t.c / (t.c + t.l);
  const bestT = [...ranked].sort((a, b) => pct(b) - pct(a) || b.c - a.c).slice(0, 3);
  const worstT = [...ranked].sort((a, b) => pct(a) - pct(b) || b.l - a.l).filter(t => !bestT.includes(t)).slice(0, 3);
  const trow = t => `<div class="t">${t.logo ? `<img src="${esc(L(t.logo))}" alt="">` : ''}<b>${esc(t.abbr)}</b><span class="rec">${t.c}-${t.l}</span></div>`;
  const best1 = perWeek.find(w => w === top && w.c);
  box.innerHTML = `<div class="wzbox"><h4>Your season</h4><div class="mysum">` +
    `<div><b>${c}-${l}</b><span>Record</span></div>` + (rk.mode === 'pct' && row && row.of   // the Pct the standings rank by
      ? `<div><b>${fmtScore(row, 'pct')}</b><span>Pct since joining</span></div>`
      : `<div><b>${(c / (c + l)).toFixed(3).replace(/^0/, '')}</b><span>Pct</span></div>`) +
    `<div><b>${esc(curTxt)}</b><span>Streak now</span></div><div><b>${best}</b><span>Best run</span></div></div></div>` +
    `<div class="wzbox"><h4>Right picks by week</h4><div class="wkchart"><svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Right picks by week: ${esc(perWeek.map(w => `${w.label} ${w.c} of ${w.n}`).join(', '))}">` +
    `<line class="grid" x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}"></line>${bars}</svg></div>` +
    `<div class="wkcap" id="wkcap">${best1 ? `Best: <b>${esc(best1.label)}</b>, ${best1.c} of ${best1.n}` : ''}</div></div>` +
    (ranked.length ? `<div class="wzbox"><h4>Teams you pick</h4><div class="tlist"><div><h5>Best</h5>${bestT.map(trow).join('')}</div>` +
      `<div><h5>Worst</h5>${worstT.map(trow).join('') || '<div class="muted">Not enough picks yet</div>'}</div></div></div>` : '');
  box.querySelectorAll('[data-wk]').forEach(gEl => gEl.addEventListener('click', () => {
    const w = perWeek[+gEl.dataset.wk];
    box.querySelectorAll('.bar').forEach(b => b.classList.remove('on'));
    const b = gEl.querySelector('.bar'); if (b) b.classList.add('on');
    $('#wkcap').innerHTML = `<b>${esc(w.label)}</b>: ${w.c} of ${w.n} correct`;
  }));
}

/** Loads results for earlier weeks that have picks but are not fully final in the saved copy. */
async function loadSeason(force) {
  if (seasonBusy || (!force && Date.now() - lastSeason < 120000)) return;
  const todo = allWeeks().filter(key => key !== wk() && !weekIsFinal(LS('games.' + key) || []));
  lastSeason = Date.now();
  if (!todo.length) { renderStandings(); return; }
  seasonBusy = true;
  $('#stnote').textContent = `Loading results for ${todo.length} week${todo.length === 1 ? '' : 's'}\u2026`;
  for (const key of todo) {
    const [yr, type, week] = key.split('-');
    try {
      const r = await fetch(`${ESPN}?limit=100&dates=${yr}&seasontype=${type}&week=${week}`);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      setLS('games.' + key, (j.events || []).map(parseGame).sort(byDate));
    } catch (e) { /* offline: keep what is saved */ }
  }
  seasonBusy = false;
  render();                                            // the crown, the winner card and the champion use these results too
}

const TABS = ['live', 'picks', 'score', 'stand', 'prof', 'admin'];   // tab bar order, left to right (Profile and Admin open from your name)
/** Arriving on Standings: numbers count up, the race lines draw in, the weekly bars grow and the trophies pop in
 *  (once, on the first look with something to show; not each time the page refreshes). */
let standArrive = false, raceDrawUntil = 0;
/** The race lines draw themselves in (on arriving, or when the chart is redone as results arrive right after). */
function drawRace() {
  document.querySelectorAll('#race .rline').forEach(p => { const n = Math.ceil(p.getTotalLength ? p.getTotalLength() : 0); if (n) { p.style.setProperty('--len', n); p.classList.add('draw'); } });
}
/** Arriving on Standings: the race lines draw themselves in (one moment, so it stands out; numbers just appear). */
function standArrival() {
  if (!standArrive || $('#stand').classList.contains('hide') || !$('#sttable td.key')) return;
  standArrive = false;
  raceDrawUntil = Date.now() + 2000; drawRace();
}
/** The Scorecard and Standings tables fade in row by row when you arrive (not each time the scores refresh). */
function animTables() {
  for (const id of ['#sttable', '#sctable']) { const t = $(id); t.classList.add('anim'); clearTimeout(t.animH); t.animH = setTimeout(() => t.classList.remove('anim'), 900); }
}
function showTab(t) {
  if (t === 'admin' && !isAdmin()) t = 'picks';
  const from = TABS.findIndex(n => !$('#' + n).classList.contains('hide')), to = TABS.indexOf(t);
  for (const n of TABS) {
    const sec = $('#' + n), was = !sec.classList.contains('hide');
    sec.classList.toggle('hide', n !== t);
    if ($('#t-' + n)) { $('#t-' + n).classList.toggle('on', n === t); $('#t-' + n).setAttribute('aria-selected', String(n === t)); }
    if (n === t && !was) {                            // slide in from the side you're moving toward
      sec.classList.remove('view', 'from-r', 'from-l'); void sec.offsetWidth;
      sec.classList.add('view', from < 0 || to === from ? 'view' : to > from ? 'from-r' : 'from-l');
    }
  }
  if (t !== 'prof' && t !== 'admin') lastTab = t;
  if (to !== from && from >= 0) scrollToContent();                   // a new tab starts at its top
  renderWeekBanner();
  if (t !== 'prof' && t !== 'admin') { setPage = null; $('#sethead').classList.add('hide'); }
  else if (t === 'admin' && !ADMIN_PAGES.has(setPage)) { setPage = 'players'; showSetPage(); }
  updateBar(); setTitle();
  moveTabIndicator();
  if (t === 'stand' || t === 'score') animTables();
  if (t === 'picks') requestAnimationFrame(rvSync);
  if (t === 'stand') { standArrive = true; setTimeout(standArrival); }
  if (t !== 'prof' && t !== 'admin') $('#' + t).setAttribute('tabindex', '-1');
  if (t === 'stand') { loadSeason(false); loadArchives(); }
  if (t === 'admin') { if (!$('#nupass').value) $('#nupass').value = newPassword(); renderAdmin(); loadCfpAdmin(); loadArchives(); checkRules(false); loadEmails(); loadMailLog(); loadNotifySettings(); loadActivity(); loadBackups(); if (Date.now() - live.at > 60000) loadLive(); }
  if (t === 'live') { renderLive(); if (Date.now() - live.at > 15000) loadLive(); if (liveGame) loadGameSummary(liveGame); }
  syncBack();
}
/** Scrolls up to the top of the page's content. */
function scrollToContent() {
  if (window.scrollY > 0) window.scrollTo(0, 0);
}
function moveTabIndicator() {
  const vis = TABS.filter(n => $('#t-' + n) && !$('#t-' + n).classList.contains('hide')), i = vis.findIndex(n => $('#t-' + n).classList.contains('on'));
  $('#tabind').style.opacity = i < 0 ? '0' : '1';           // the Profile page has no tab
  $('#tabind').style.transform = `translateX(${Math.max(0, i) * 100}%)`;
}

// ---------------------------------------------------------------- College Football Playoff page
// Top 25 (the committee's CFP ranking during the season, the AP poll otherwise), then a bracket challenge
// once the playoff field is set. The bracket logic lives in cfp-core.js (shared with the email job).
const CFP_DEFAULTS = {on: true, scoring: 'A', remind: true, rounds: true};
const cfp = {tab: 'top', chosen: false, season: 0, polls: null, br: null, mine: null, all: null, draft: null,
  sub: null, focus: null, back: null, skipped: new Set(), who: null,          // Bracket tab: Pick / Full bracket, the game shown, whose bracket
  proj: {polls: {}, type: null, week: 0, latest: 0, confs: null, leaders: null},   // projected bracket, by ranking week
  s: {...CFP_DEFAULTS}, at: 0, busy: false, saveMsg: '', saveTimer: null, waited: false};
let K = null;                                        // cfp-core.js, loaded the first time the CFP page opens
const cfpCore = async () => K || (K = await import('./cfp-core.js'));
const cfpLocked = () => !!(cfp.br && cfp.br.lock && Date.now() >= cfp.br.lock);
const fmtWhen = t => new Date(t).toLocaleString([], {weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});
const fmtDay = t => new Date(t).toLocaleDateString([], {weekday: 'short', month: 'short', day: 'numeric'});

async function loadCfpSettings() {
  try { cfp.s = {...CFP_DEFAULTS, ...((await dbCall('GET', cfg.url + '/settings/cfp')) || {})}; } catch (e) { /* offline or old rules: keep defaults */ }
  updateModeSwitch();
  if (wantCfp && screen === 'app' && (cfp.s.on || isAdmin())) { wantCfp = false; setMode('cfp'); }
}
/** The NFL | CFP switch replaces the "Pick'Em" title once you're in (the administrator sees it even when the page is off). */
function updateModeSwitch() {
  const on = screen === 'app' && (cfp.s.on || isAdmin());
  $('#lsw').classList.toggle('hide', !on); $('#brandtxt').classList.toggle('hide', on);
  if (!on && mode === 'cfp') setMode('nfl');
}
function setMode(m) {
  if (m === mode) return;
  mode = m;
  $('#m-nfl').classList.toggle('on', m === 'nfl'); $('#m-cfp').classList.toggle('on', m === 'cfp');
  $('#m-nfl').setAttribute('aria-selected', String(m === 'nfl')); $('#m-cfp').setAttribute('aria-selected', String(m === 'cfp'));
  $('#tabs').classList.toggle('hide', m === 'cfp'); $('#cfptabs').classList.toggle('hide', m !== 'cfp');
  if (m === 'cfp') {
    for (const n of TABS) $('#' + n).classList.add('hide');
    setPage = null; $('#sethead').classList.add('hide');        // leaving Settings
    const sec = $('#cfp'); sec.classList.remove('hide', 'view'); void sec.offsetWidth; sec.classList.add('view');
    showNet(); renderWeekBanner();
    renderCfp(); loadCfp(false);
  } else {
    $('#cfp').classList.add('hide');
    showTab(lastTab || 'picks');
  }
  updateNamesChip();
  if (m === 'nfl') {
    showNet(); renderWeekBanner();
  }
  updateBar(); setTitle();
  window.scrollTo(0, 0);
}
function setCfpTab(t) { cfp.tab = t; cfp.chosen = true; cfp.focus = null; renderCfp(); scrollToContent(); }

async function loadCfp(force) {
  if (cfp.busy || (!force && Date.now() - cfp.at < 60000)) return;
  cfp.busy = true;
  try {
    const C = await cfpCore();
    cfp.season = C.cfpSeason();
    const get = u => fetch(u).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
    const [rk, post] = await Promise.all([get(C.ESPN_CFB + '/rankings').catch(() => null),
      get(`${C.ESPN_CFB}/scoreboard?dates=${cfp.season}&seasontype=3&limit=200&groups=80`).catch(() => null)]);
    if (rk) cfp.polls = rk.rankings || [];
    if (post) cfp.br = C.bracketFrom(post.events);
    if (!rk && !post) throw new Error('offline');
    if (rk) await keepCfpPoll(C, get);
    await loadBrackets();
    loadCfbLive();
    if (!cfp.chosen && cfp.br && cfp.br.set) cfp.tab = 'br';      // once the bracket is out, open on it
    cfp.at = Date.now();
    net.cfp = false; showNet();
  } catch (e) { net.cfp = true; showNet(); }
  cfp.busy = false;
  renderCfp();
}
const bracketUrl = name => `${cfg.url}/cfp/${cfp.season}/brackets/${encodeURIComponent(league)}` + (name ? '/' + encodeURIComponent(name) : '');
async function loadBrackets() {
  const me = myProfile();
  if (me && !cfp.saveTimer) {
    try { cfp.mine = await dbCall('GET', bracketUrl(me)); } catch (e) { /* keep what we have */ }
    const pend = LS(cfpPendingKey()), waiting = pend && pend.lg === league && pend.season === cfp.season && pend.name === me;
    if (!cfp.saveTimer) cfp.draft = waiting ? {p: {...pend.p}, tb: pend.tb} : {p: {...((cfp.mine || {}).p || {})}, tb: (cfp.mine || {}).tb};
    if (waiting) saveCfp();                          // a change made offline: send it now
  }
  cfp.all = null;
  if (cfpLocked()) { try { cfp.all = (await dbCall('GET', bracketUrl())) || {}; } catch (e) { cfp.all = null; } }
}

function renderCfp() {
  if (mode !== 'cfp') return;
  ['live', 'top', 'br', 'lb'].forEach((t, i) => { $('#c-' + t).classList.toggle('on', cfp.tab === t); $('#c-' + t).setAttribute('aria-selected', String(cfp.tab === t)); if (cfp.tab === t) $('#cfpind').style.transform = `translateX(${i * 100}%)`; });
  const box = $('#cfpbox');
  updateBar(); setTitle();
  if (!K) { box.innerHTML = skel(4, 'sk-row', 'Loading'); return; }
  if (cfp.tab === 'live') { renderCfpLive(); return; }
  box.innerHTML = cfp.tab === 'top' ? cfpTopHtml() : cfp.tab === 'br' ? cfpBracketHtml() : cfpBoardHtml();
  box.querySelectorAll('.tree').forEach(drawTreeLines);          // gold lines not drawn before draw themselves in
  const wb = box.querySelector('.wzbar[data-to]');                    // the pick-one-at-a-time bar grows from where it was
  if (wb) { cfp.barWas = +wb.dataset.to / 11; requestAnimationFrame(() => requestAnimationFrame(() => { wb.value = +wb.dataset.to; })); }
  const tree = box.querySelector('.tree'), bar = box.querySelector('.roundbar');
  if (tree && bar) tree.addEventListener('scroll', () => {      // the round bar follows the bracket as it scrolls
    const cols = [...tree.querySelectorAll('.tcol')], at = cols.findIndex(c => c.offsetLeft + c.offsetWidth / 2 > tree.scrollLeft + 16);
    bar.querySelectorAll('[data-col]').forEach((b, i) => b.classList.toggle('on', i === Math.max(0, at)));
  }, {passive: true});
}

// ---- Live (college): playoff games and games with a Top 25 team
const clive = {games: [], at: 0, busy: false, game: null, sums: {}};
async function loadCfbLive() {
  if (clive.busy) return;
  clive.busy = true;
  try {
    const C = await cfpCore();
    const r = await fetch(C.ESPN_CFB + '/scoreboard?groups=80&limit=300');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    clive.games = (j.events || []).map(ev => {
      const g = parseGame(ev), c = ev.competitions[0], si = c.situation || {};
      for (const x of c.competitors || []) {
        const rk = (x.curatedRank || {}).current, side = x.homeAway === 'home' ? 'home' : 'away';
        if (rk >= 1 && rk <= 25) g[side].rank = rk;
      }
      const note = (c.notes || []).map(n => n.headline || '').join(' ');
      g.playoff = /college football playoff/i.test(note); g.note = note;
      g.sit = {dd: si.downDistanceText || '', pos: String(si.possession || ''), last: (si.lastPlay && si.lastPlay.text) || '', rz: !!si.isRedZone};
      return g;
    }).filter(g => g.playoff || g.away.rank || g.home.rank)
      .sort((a, b) => (b.playoff - a.playoff) || (Math.min(a.away.rank || 99, a.home.rank || 99) - Math.min(b.away.rank || 99, b.home.rank || 99)) || byDate(a, b));
    clive.at = Date.now();
  } catch (e) { /* offline: keep the last copy */ }
  clive.busy = false;
  $('#c-live').classList.toggle('has', clive.games.some(g => g.state === 'in'));
  if (mode === 'cfp' && cfp.tab === 'live') renderCfp();
}
async function loadCfbGame(id) {
  try {
    const C = await cfpCore(), r = await fetch(C.ESPN_CFB + '/summary?event=' + encodeURIComponent(id));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    clive.sums[id] = {t: Date.now(), d: readGameSummary(await r.json())};
  } catch (e) { if (!clive.sums[id]) clive.sums[id] = {t: 0, d: null, fail: true}; }
  if (mode === 'cfp' && cfp.tab === 'live' && clive.game === id) renderCfp();
}
/** Your bracket pick for a playoff game, as a chip ("Your bracket: UGA, winning by 3"). */
function bracketChip(g) {
  if (!g.playoff || !cfp.br || !K) return '';
  const k = K.ORDER.find(x => (cfp.br.slot[x].game || {}).id === g.id), id = k && ((cfp.draft || {}).p || {})[k];
  const t = id && cfp.br.teams[id];
  return t ? pickChip(g, t.abbr, 'Your bracket') : '';
}
function renderCfpLive() {
  const box = $('#cfpbox');
  if (isDuo && clive.at) {
    const r = duoLiveHtml(clive.games, clive.game, clive.sums, bracketChip, 'data-clive', null);
    if (r) {
      if (!clive.sums[r.g.id]) loadCfbGame(r.g.id);
      clive.game = r.g.id;
      const top = (document.querySelector('#cfpbox .dlist') || {}).scrollTop || 0;
      keepGamePlace('#cfpbox .dpane', () => { box.innerHTML = '<div class="cfphead"><h2>Live</h2></div>' + r.html; });
      const dl = document.querySelector('#cfpbox .dlist'); if (dl) dl.scrollTop = top;
      return;
    }
  }
  if (clive.game) {
    const g = clive.games.find(x => x.id === clive.game);
    if (g) { keepGamePlace('#cfpbox', () => { box.innerHTML = gameHtml(g, clive.sums[g.id], bracketChip(g), 'data-cback'); }); return; }
    clive.game = null;
  }
  const on = clive.games.filter(g => g.state === 'in');
  const finals = clive.games.filter(g => g.state === 'post' && Date.now() - Date.parse(g.date) < 16 * 3600e3);
  const anim = !box.querySelector('.clist .lcard, .clist .lempty.next');
  const card = (g, i, fin) => `<button type="button" class="lcard${fin ? ' fin' : ''}${lcardCls(g, anim)}" data-clive="${esc(g.id)}" style="--i:${i}">` +
    (g.note ? `<div class="lnote">${esc(g.note.replace(/ Presented by.*$/i, ''))}</div>` : '') + liveRow(g, 'away') + liveRow(g, 'home') +
    `<div class="lmeta"><span class="${fin ? 'f' : 'q'}">${esc(g.detail || (fin ? 'Final' : ''))}</span><span>${fin ? '' : (g.sit.rz ? '<b class="rzt">Red zone</b> ' : '') + esc(g.sit.dd)}</span></div>` +
    (!fin && g.sit.last ? `<div class="lplay">${esc(g.sit.last)}</div>` : '') + bracketChip(g) + '</button>';
  let html = '<div class="cfphead"><h2>Live</h2><p>College Football Playoff games and games with a Top 25 team.</p></div><div class="clist">';
  if (!clive.at && !on.length) html += liveSkeleton();
  else if (!on.length) html += liveEmpty(clive.games, 'No ranked or playoff games are being played right now.', true);
  else html += on.map((g, i) => card(g, i, false)).join('');
  if (finals.length) html += '<h4 class="lhead">Final today</h4>' + finals.map((g, i) => card(g, i, true)).join('');
  box.innerHTML = html + '</div>';
}

// ---- Top 25: the AP poll until the committee's first CFP ranking of the season, then CFP rankings only, for the rest
// of that season (cfp-core.js topPoll). The latest CFP ranking is kept on the phone for the days ESPN's current list
// leaves it out (Sunday to Tuesday each week, and bowl season).
const savedCfpPoll = () => LS('cfpPoll.' + cfp.season);
const pollToShow = () => K ? K.topPoll(cfp.polls, savedCfpPoll(), cfp.season) : null;
async function keepCfpPoll(C, get) {
  const live = (cfp.polls || []).find(p => p.type === 'cfp'), saved = savedCfpPoll();
  const newer = p => p && (!saved || Date.parse(p.date) > Date.parse(saved.date));
  if (live && C.topPoll([live], null, cfp.season) === live) { if (newer(live)) setLS('cfpPoll.' + cfp.season, C.slimPoll(live)); return; }
  // not in ESPN's current list: look back a few weeks for the latest one this phone hasn't seen (once a session)
  const ap = (cfp.polls || []).find(p => p.type === 'ap'), w = pollWeek(ap), month = new Date().getMonth();
  if (cfp.cfpLooked === cfp.season || !(month >= 9 || month === 0) || (w && w < 10)) return;
  cfp.cfpLooked = cfp.season;
  const top = w || 17, have = pollWeek(saved);
  for (let wk = top; wk >= Math.max(have + 1, top - 4, 1); wk--) {
    const j = await get(`${C.ESPN_CFB}/rankings?seasons=${cfp.season}&weeks=${wk}&types=2`).catch(() => null);
    const c = j && (j.rankings || []).find(p => p.type === 'cfp');
    if (c && C.topPoll([c], null, cfp.season) === c) { if (newer(c)) setLS('cfpPoll.' + cfp.season, C.slimPoll(c)); return; }
  }
}
function cfpTopHtml() {
  const p = pollToShow();
  if (!p) return '<div class="cfpinfo">The rankings aren\'t available right now. Try Refresh.</div>';
  const name = p.type === 'cfp' ? 'College Football Playoff Rankings' : 'AP Top 25';
  const week = (p.shortHeadline || p.headline || '').replace(/^.*?-\s*/, '').replace(/^.*?(Week \d+|Final.*)$/, '$1');
  const rows = (p.ranks || []).slice(0, 25).map(r => {
    const t = r.team || {}, logos = t.logos || [];   // the dark-background logo and a team color that shows on the dark rows
    const logo = teamLogo((logos.find(l => (l.rel || []).includes('default')) || logos[0] || {}).href || t.logo || '', 96);
    const prev = r.previous || 0, mv = prev ? prev - r.current : null;
    const school = t.location || t.nickname || t.name || '', mascot = t.name && t.name !== school ? t.name : '';   // ESPN: location "Georgia", name "Bulldogs"
    const tr = mv === null ? '<span class="mv nw">NEW</span>' : mv > 0 ? `<span class="mv up">▲${mv}</span>` : mv < 0 ? `<span class="mv dn">▼${-mv}</span>` : '<span class="mv">–</span>';
    return `<li style="--c:${esc(teamColor(t.color, t.alternateColor, '#334155'))}"><span class="n">${r.current}</span>${logo ? `<img src="${esc(L(logo))}" alt="" loading="lazy">` : '<span></span>'}` +
      `<span class="tm"><b>${esc(school)}</b><span>${esc(mascot)}</span></span><span class="rec">${esc(r.recordSummary || '')}</span>${tr}</li>`;
  }).join('');
  const set = cfp.br && cfp.br.set;
  return `<div class="cfphead"><h2>${name}</h2><p>${esc(week || '')}${p.date ? ' • ' + esc(fmtDay(p.date)) : ''}</p></div>` +
    (set ? `<div class="cfpinfo" style="margin-bottom:10px">The playoff bracket is set. <b>Pick yours on the Bracket tab</b>${cfpLocked() ? '' : ' before ' + esc(fmtWhen(cfp.br.lock))}.</div>`
      : '<div class="cfpinfo" style="margin-bottom:10px">See what the playoff would look like from these rankings: <b>Bracket</b> tab.</div>') +
    `<ul class="rk25">${rows}</ul>`;
}

// ---- Bracket tab
// Before the official bracket: a projected bracket from that week's Top 25 (arrows step back through the weeks).
// After it: "Pick" (one game at a time, with each matchup's stats, like the NFL picks) and "Full bracket"
// (the whole bracket, scrolling sideways; after the lock, anyone's).
const SRC = {r1: '#8 / #9', r2: '#5 / #12', r3: '#6 / #11', r4: '#7 / #10'};
function placeholder(src) {
  if (typeof src === 'number') return 'Seed #' + src;
  if (src[0] === 'r') return 'Winner ' + SRC[src];
  return src[0] === 'q' ? 'QF winner' : 'SF winner';
}
const cfpPicksOf = who => who ? (((cfp.all || {})[who] || {}).p || {}) : ((cfp.draft || {}).p || {});

function cfpBracketHtml() {
  const br = cfp.br;
  if (!br || !br.set) return cfpIntro() + projectionHtml();
  const me = myProfile(), locked = cfpLocked();
  // first visit with nothing picked: what the challenge is, before the first game
  if (me && !locked && !C_picked() && !seen('cfpstart' + cfp.season)) return cfpStartHtml();
  if (!cfp.sub) cfp.sub = locked || !me ? 'full' : 'pick';
  if (cfp.sub === 'pick' && (locked || !me)) cfp.sub = 'full';
  const pills = locked || !me ? '' : `<div class="pills">${!locked && me ? `<button type="button" data-sub="pick"${cfp.sub === 'pick' ? ' class="on"' : ''}>Pick</button>` : ''}` +
    `<button type="button" data-sub="full"${cfp.sub === 'full' ? ' class="on"' : ''}>Full bracket</button></div>`;
  return pills + (cfp.sub === 'pick' ? cfpWizardHtml() : fullBracketHtml());
}

const C_picked = () => K ? K.ORDER.filter(k => cfpPicksOf(null)[k]).length : 0;
/** Before Selection Sunday: what the bracket challenge is, above the projected bracket. */
const cfpIntro = () => `<div class="howto cfpintro"><h3>The bracket challenge</h3><p>Pick every playoff game once the 12 teams are announced on Selection Sunday. ` +
  `Until then, here's the playoff if the season ended this week.</p>` +
  `<div class="row"><button type="button" class="btn alt" data-help="cfp">How it works</button></div></div>`;
/** Once the bracket is set, the first time you open it: how it works, then Start my bracket. */
function cfpStartHtml() {
  const sch = K.SCORING[cfp.s.scoring] || K.SCORING.A, top = [1, 2, 3, 4].map(n => cfp.br.seeds[n]).filter(Boolean);
  return `<div class="howto cfpstart"><h3>Pick your playoff bracket</h3>` +
    (top.length ? `<p class="muted">The 12 teams are set. Top seeds: ${top.map(t => esc(t.name)).join(', ')}.</p>` : '') +
    `<ul><li>Pick the winner of all 11 games, from the first round to the national championship.</li>` +
    `<li>The teams you pick move on in your bracket, so later games show your winners.</li>` +
    `<li>Points: ${esc(sch.about)}.</li>` +
    `<li>Last, a tiebreaker: guess the total points in the title game.</li>` +
    `<li>Your bracket locks at the first kickoff, <b>${esc(fmtWhen(cfp.br.lock))}</b>. Nobody sees it until then.</li></ul>` +
    `<div class="row"><button type="button" class="btn" data-cfpstart>Start my bracket</button><button type="button" class="btn alt" data-cfpstart="full">See the bracket first</button></div></div>`;
}
/** How far along your bracket is, round by round (tap a round to go to it). */
const chipsDone = new Set();                           // rounds already complete (a chip pops the moment its round is done)
function roundChips(picks, tb) {
  const C = K, rounds = [['Round 1', 0], ['Quarters', 1], ['Semis', 2], ['Final', 3]];
  return `<div class="rounds">` + rounds.map(([name, r]) => {
    const ks = C.ORDER.filter(k => C.roundOf(k) === r), n = ks.filter(k => picks[k]).length, done = n === ks.length;
    const just = done && !chipsDone.has(r) && cfp.chipsSeen;
    if (done) chipsDone.add(r); else chipsDone.delete(r);
    return `<button type="button" class="rchip${done ? ' done' : ''}${just ? ' justdone' : ''}" data-round="${r}" style="--p:${n / ks.length}">${name} <b>${done ? '\u2713' : `${n}/${ks.length}`}</b></button>`;
  }).join('') + `<span class="rchip${typeof tb === 'number' ? ' done' : ''}">Tiebreaker <b>${typeof tb === 'number' ? '✓' : '—'}</b></span></div>`;
}

// ---- one game at a time
function cfpWizardHtml() {
  const br = cfp.br, C = K, picks = cfpPicksOf(null), sides = C.pickedSides(br, picks);
  const n = C.ORDER.filter(k => picks[k]).length;
  const known = k => sides[k][0] && sides[k][1];
  const open = C.ORDER.filter(k => known(k) && !picks[k] && !cfp.skipped.has(k));
  const k = cfp.focus && known(cfp.focus) ? cfp.focus : open[0];
  const tb = (cfp.draft || {}).tb;
  const head = `<div class="cfphead"><h2>Your bracket</h2><p>Locks <b>${esc(fmtWhen(br.lock))}</b>. Nobody sees it until then.</p>` +
    roundChips(picks, tb) + `<p id="cfpsave">${esc(cfp.saveMsg || 'Your picks save as you go.')}</p></div>`;
  cfp.chipsSeen = true;
  if (!k) {
    const ch = picks.f && br.teams[picks.f];
    if (n === 11 && typeof tb !== 'number')               // the last step: the tiebreaker
      return head + `<div class="wz"><div class="wzhead"><b>Last step: the tiebreaker</b><span>${esc(C.ROUND_NAMES[3])}</span></div>` +
        `<div class="wzbox">${champHtml(ch)}<p class="tbq">How many points will both teams score <b>in total</b> in the national championship game? It only counts if players tie on points.</p>` +
        `<div class="tbrow"><input id="cfptb" type="number" inputmode="numeric" min="0" max="250" placeholder="e.g. 52" aria-label="Total points in the title game"><button type="button" class="btn" data-tbsave>Finish my bracket</button></div></div></div>`;
    if (n === 11) return head + `<div class="wzbox donebox"><h4>\u2713 Your bracket is complete</h4>${champHtml(ch)}${tiebreakHtml(cfp.draft, true)}` +
      `<p class="muted">You can change any pick until <b>${esc(fmtWhen(br.lock))}</b>. After that, everyone's brackets show on Standings.</p>` +
      `<div class="wzfoot"><button type="button" class="btn alt" data-sub="full">See or change my bracket</button></div></div>`;
    return head + `<div class="cfpinfo">You skipped ${cfp.skipped.size} game${cfp.skipped.size === 1 ? '' : 's'}. <div class="wzfoot"><button type="button" class="btn alt" data-unskip>Pick ${cfp.skipped.size === 1 ? 'it' : 'them'} now</button>` +
      `<button type="button" class="btn alt" data-sub="full">Full bracket</button></div></div>`;
  }
  const [a, b] = sides[k], r = C.roundOf(k), real = br.slot[k].game;
  const realHere = real && real.teams.length === 2 && real.teams.some(t => t.id === a) && real.teams.some(t => t.id === b) ? real : null;
  // the real game's home team goes on the right (ESPN's win chance is given that way); otherwise the higher seed
  let [left, right] = [a, b].map(id => br.teams[id]).sort((x, y) => (x.seed || 99) - (y.seed || 99));
  if (realHere) { const h = realHere.teams.find(t => t.home); if (h && h.id === left.id) [left, right] = [right, left]; }
  const gg = {id: 'cfp-' + k, away: cfpGameTeam(left), home: cfpGameTeam(right)};
  const d = matchData(k, realHere, left, right);
  const g0 = realHere || real, when = g0 ? (g0.bowl ? g0.bowl + ' \u2022 ' : '') + (realHere ? fmtWhen(g0.date) : fmtDay(g0.date)) : '';
  const btn = t => {
    const picked = picks[k] === t.id, info = cfpTeamInfo(t.id);
    if (!info) loadCfbTeam(t.id);                   // record and conference standing
    return `<button type="button" class="wzteam${picked ? ' sel' : ''}" data-cs="${k}" data-ct="${esc(t.id)}" style="--c:${esc(t.color)};--fg:${contrast(t.color)}">` +
      (t.logo ? `<img src="${esc(L(t.logo))}" alt="">` : '') + `<span class="ab">${esc(t.abbr)}</span><span class="nm">${esc(t.name)}</span>` +
      `<span class="rec">${esc((info && info.rec) || t.rec || '–')}</span><span class="sub">#${t.seed} seed${info && info.standing ? ' • ' + esc(info.standing) : ''}</span>` +
      (typeof C.SLOTS[k][sides[k].indexOf(t.id)] === 'string' ? '<span class="sub adv">\u2714 Advanced in your bracket</span>' : '') +
      `<span class="go">${picked ? 'YOUR PICK' : 'PICK'}</span></button>`;
  };
  return head + `<div class="wz"><div class="wzhead"><b>${esc(C.ROUND_NAMES[r])}</b><span>${esc(when)}</span></div>` +
    `<progress class="wzbar" aria-label="Picked" max="11" value="${(cfp.barWas ?? n / 11) * 11}" data-to="${n}"></progress>` +
    `<p class="wzhint">${r ? 'Your winners from earlier rounds meet here. ' : ''}Tap the team you think will win.</p>` +
    `<div class="wzteams">${btn(left)}<div class="wzat">vs</div>${btn(right)}</div>` +
    (d === 'loading' ? skel(2, 'sk-box', 'Loading stats') : d === 'fail' ? '<div class="wzwait">Couldn\'t load stats from ESPN. Pull down to try again.</div>'
      : probBox(gg, d) + moreStats(gg, d)) +
    `<div class="wzfoot">${picks[k] ? '' : `<button type="button" class="btn alt" data-wzskip="${k}">Skip for now</button>`}` +
    `<button type="button" class="btn alt" data-sub="full">Full bracket</button></div></div>`;
}
const cfpGameTeam = t => ({abbr: t.abbr, name: t.name, logo: t.logo, color: t.color || '#334155'});
const champHtml = ch => `<div class="champ"${ch ? ` style="--c:${esc(ch.color || '#334155')}"` : ''}>${ch ? `${ch.logo ? `<img src="${esc(L(ch.logo))}" alt="">` : ''}<div><b>${esc(ch.name)}</b><span>Your champion • #${ch.seed} seed</span></div>`
  : '<div><b>No champion picked yet</b><span>Pick the national championship game.</span></div>'}</div>`;
const tiebreakHtml = (b, editable) => `<div class="tbrow"><span>Tiebreaker: total points in the title game</span>` +
  (editable ? `<input id="cfptb" type="number" inputmode="numeric" min="0" max="250" placeholder="e.g. 52" value="${typeof (b || {}).tb === 'number' ? b.tb : ''}">` : `<b>${typeof (b || {}).tb === 'number' ? b.tb : '—'}</b>`) + '</div>';

// ---- matchup stats: ESPN's game preview when the real game is set, otherwise each team's season numbers
const cfpLoads = new Set(), cfpFails = new Map();
function matchData(k, real, a, b) {
  if (real && real.state === 'pre') {
    const c = LS('csum.' + real.id);
    if (c && Date.now() - c.t < SUM_TTL) return c.d;
    loadCfpSummary(real.id);
    return c ? c.d : cfpFails.has(real.id) ? 'fail' : 'loading';
  }
  const ta = cfpTeamInfo(a.id), tb = cfpTeamInfo(b.id);
  if (!ta) loadCfbTeam(a.id); if (!tb) loadCfbTeam(b.id);
  if (!ta || !tb) return cfpFails.has(a.id) || cfpFails.has(b.id) ? 'fail' : 'loading';
  return {stats: {[a.abbr]: ta.stats, [b.abbr]: tb.stats}, leaders: {}, last5: {[a.abbr]: ta.last5, [b.abbr]: tb.last5}, prob: null};
}
async function loadCfpSummary(id) {
  if (cfpLoads.has('s' + id) || Date.now() - (cfpFails.get(id) || 0) < 60000) return;
  cfpLoads.add('s' + id);
  try {
    const r = await fetch(K.ESPN_CFB + '/summary?event=' + encodeURIComponent(id));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    setLS('csum.' + id, {t: Date.now(), d: readSummary(await r.json())}); cfpFails.delete(id);
  } catch (e) { cfpFails.set(id, Date.now()); }
  cfpLoads.delete('s' + id);
  rerenderCfpPick();
}
const cfpTeamInfo = id => { const c = LS('cfbt.' + id); return c && Date.now() - c.t < SUM_TTL ? c.d : null; };
async function loadCfbTeam(id) {
  if (cfpLoads.has('t' + id) || Date.now() - (cfpFails.get(id) || 0) < 60000) return;
  cfpLoads.add('t' + id);
  try {
    const get = u => fetch(u).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
    const base = K.ESPN_CFB + '/teams/' + encodeURIComponent(id);
    const [tm, st, sch] = await Promise.all([get(base), get(base + '/statistics'), get(base + '/schedule').catch(() => null)]);
    const team = tm.team || {}, rec = (((team.record || {}).items) || [])[0] || {}, rs = {};
    for (const x of rec.stats || []) rs[x.name] = x.value;
    const val = (cats, cat, name) => { const c = (cats || []).find(x => x.name === cat); const s = c && c.stats.find(x => x.name === name); return s ? s.displayValue : undefined; };
    const mine = ((st.results || {}).stats || {}).categories, opp = (st.results || {}).opponent;
    const o = {};
    if (rs.avgPointsFor !== undefined) o.totalPointsPerGame = rs.avgPointsFor.toFixed(1);
    if (rs.avgPointsAgainst !== undefined) o.totalPointsPerGameAllowed = rs.avgPointsAgainst.toFixed(1);
    const add = (key, cat, name, from) => { const v = val(from, cat, name); if (v !== undefined) o[key] = v; };
    add('yardsPerGame', 'passing', 'yardsPerGame', mine); add('yardsPerGameAllowed', 'passing', 'yardsPerGame', opp);
    add('passingYardsPerGame', 'passing', 'netPassingYardsPerGame', mine); add('rushingYardsPerGame', 'rushing', 'rushingYardsPerGame', mine);
    add('passingYardsPerGameAllowed', 'passing', 'netPassingYardsPerGame', opp); add('rushingYardsPerGameAllowed', 'rushing', 'rushingYardsPerGame', opp);
    const last5 = ((sch && sch.events) || []).filter(e => (((e.competitions || [])[0] || {}).status || e.status || {}).type?.completed !== false)
      .map(e => { const c = (e.competitions || [])[0] || {}, me = (c.competitors || []).find(x => String((x.team || {}).id) === String(id)); return me && typeof me.winner === 'boolean' ? {t: Date.parse(e.date), r: me.winner ? 'W' : 'L'} : null; })
      .filter(Boolean).sort((x, y) => x.t - y.t).slice(-5).map(x => x.r);
    setLS('cfbt.' + id, {t: Date.now(), d: {stats: o, last5, rec: rec.summary || '', standing: team.standingSummary || ''}}); cfpFails.delete(id);
  } catch (e) { cfpFails.set(id, Date.now()); }
  cfpLoads.delete('t' + id);
  rerenderCfpPick();
}
function rerenderCfpPick() {                          // only the pick screen shows stats; keep the teams where they are
  if (mode !== 'cfp' || cfp.tab !== 'br' || cfp.sub !== 'pick') return;
  const el = document.querySelector('#cfpbox .wzteams'), top = el ? el.getBoundingClientRect().top : null;
  renderCfp();
  const now = document.querySelector('#cfpbox .wzteams');
  if (top !== null && now) window.scrollBy(0, now.getBoundingClientRect().top - top);
}

// ---- the whole bracket, scrolling sideways
function fullBracketHtml() {
  const br = cfp.br, C = K, me = myProfile(), locked = cfpLocked();
  const players = locked ? Object.keys(cfp.all || {}).sort(cmp) : [];
  if (cfp.who && !players.includes(cfp.who)) cfp.who = null;
  const who = cfp.who && cfp.who !== me ? cfp.who : null;
  const b = who ? (cfp.all || {})[who] : cfp.draft, picks = (b || {}).p || {}, editable = !who && !locked && !!me;
  const sc = C.scoreBracket(br, picks, cfp.s.scoring), n = C.ORDER.filter(k => picks[k]).length;
  let html = '';
  if (players.length) html += `<div class="chips whos edgy">${(me && !players.includes(me) ? [me] : []).concat(players).map(p =>
    `<button type="button" data-who="${esc(p)}" class="${(who || me) === p ? 'on' : ''}">${esc(p === me ? 'You' : p)}</button>`).join('')}</div>`;
  html += `<div class="cfphead"><h2>${who ? esc(who) + '’s bracket' : me ? 'Your bracket' : 'The bracket'}</h2><div class="cfpbar">` + (locked
    ? `<span class="stat">${sc.pts} <i>points</i></span><span class="stat">${sc.max} <i>max possible</i></span><span class="stat" style="color:var(--green)">${sc.right} <i>right</i></span><span class="stat" style="color:var(--bad)">${sc.wrong} <i>wrong</i></span>`
    : `<span class="stat">${n}/11 <i>picked</i></span><span class="stat"><i>locks</i> ${esc(fmtWhen(br.lock))}</span>`) + '</div>' +
    `<p id="cfpsave">${editable ? 'Tap a team to pick it, or Stats for the matchup. ' + esc(cfp.saveMsg || '') : locked ? 'Brackets are locked.' : ''}</p></div>`;
  html += roundBar(editable ? picks : null) + treeHtml(br, picks, {editable, sc, stats: editable});
  html += `<div style="padding:0 4px">${tiebreakHtml(b, editable)}</div>`;
  return html;
}
/** Buttons that scroll the bracket to a round (on a phone only the first two rounds fit). */
function roundBar(picks) {                            // with your picks so far in each round, while you're picking
  const count = r => { if (!picks) return ''; const ks = K.ORDER.filter(k => K.roundOf(k) === r); return ` <b>${ks.filter(k => picks[k]).length}/${ks.length}</b>`; };
  return `<div class="roundbar" aria-label="Go to a round">` + ['Round 1', 'Quarters', 'Semis', 'Final', 'Champion']
    .map((r, i) => `<button type="button" data-col="${i}"${i ? '' : ' class="on"'}>${r}${i < 4 ? count(i) : ''}</button>`).join('') +
    `</div><p class="muted swipehint">Swipe sideways, or tap a round, to see the whole bracket.</p>`;
}
/** The bracket as columns: First Round | Quarterfinals | Semifinals | Championship | Champion. */
function treeHtml(br, picks, {editable = false, sc = null, stats = false, proj = false} = {}) {
  const C = K, sides = proj ? null : C.pickedSides(br, picks);
  const row = (k, id, src) => {
    if (!id) return `<div class="trw ph"><span class="sd"></span><span class="nm">${esc(proj && src && typeof src !== 'number' ? 'TBD' : placeholder(src))}</span></div>`;
    const t = br.teams[id] || {}, picked = !proj && picks[k] === id, res = picked && sc ? sc.by[k] : '';
    const g = br.slot[k].game, gt = g && g.state !== 'pre' && g.teams.find(x => x.id === id);
    const mark = picked ? (res === 'wrong' || res === 'dead' ? '✗' : '✓') : '';        // ✓ your pick (green once it's right)
    const cls = 'trw' + (picked ? ' sel' : '') + (res === 'right' || res === 'wrong' || res === 'dead' ? ' ' + res : '') + (editable ? ' tap' : '');
    return `<${editable ? 'button type="button"' : 'div'} class="${cls}" data-cs="${k}" data-ct="${esc(id)}" style="--c:${esc(t.color || '#334155')}">` +
      `<span class="sd">${t.seed || ''}</span>${t.logo ? `<img src="${esc(L(t.logo))}" alt="" loading="lazy">` : '<i></i>'}<span class="nm">${esc(t.abbr || t.name || '')}</span>` +
      `<span class="sc">${gt ? gt.score : ''}</span><span class="mk">${mark}</span>${picked ? `<span class="sr">, ${res === 'right' ? 'your pick, right' : res === 'wrong' || res === 'dead' ? 'your pick, wrong' : 'your pick'}</span>` : ''}</${editable ? 'button' : 'div'}>`;
  };
  const box = k => {
    const [x, y] = C.SLOTS[k], s = br.slot[k], [a, b] = proj ? [s.a, s.b] : sides[k], g = s.game;
    const foot = g ? `${esc(g.bowl || (g.state === 'pre' ? fmtDay(g.date) : g.detail))}${g.state === 'in' ? ' • LIVE' : ''}` : '';
    return `<div class="tbx" data-slot="${k}">${row(k, a, x)}${row(k, b, y)}<div class="tft"><span>${foot}</span>${stats && a && b ? `<button type="button" class="linkbtn" data-wz="${k}">Stats</button>` : ''}</div></div>`;
  };
  const col = (title, ks) => `<div class="tcol"><h5>${title}</h5><div class="tbs">${ks.map(box).join('')}</div></div>`;
  const ch = !proj && picks.f && br.teams[picks.f];
  return `<div class="tree edgy" tabindex="0" role="region" aria-label="Bracket"><svg class="tlines" aria-hidden="true"></svg>${col('First Round', ['r1', 'r2', 'r3', 'r4'])}${col('Quarterfinals', ['q1', 'q2', 'q3', 'q4'])}` +
    `${col('Semifinals', ['s1', 's2'])}${col('Championship', ['f'])}<div class="tcol"><h5>Champion</h5><div class="tbs"><div class="tch" data-slot="champ"${ch ? ` style="--c:${esc(ch.color || '#334155')}"` : ''}>` +
    (ch ? `${ch.logo ? `<img src="${esc(L(ch.logo))}" alt="">` : ''}<b>${esc(ch.name)}</b><span>#${ch.seed} seed</span>` : `<b>${proj ? 'TBD' : '—'}</b>`) + '</div></div></div></div>';
}

/** Lines from each game to the next round's game it feeds. The line a picked winner travels along is gold, and a
 *  newly gold one draws itself in. Drawn after the bracket is on screen, from where its boxes ended up. */
const goldWas = new Set();
function drawTreeLines(tree) {
  const svg = tree.querySelector('.tlines');
  if (!svg || !K) return;
  const base = tree.getBoundingClientRect(), at = el => { const r = el.getBoundingClientRect(); return {l: r.left - base.left + tree.scrollLeft, t: r.top - base.top + tree.scrollTop, w: r.width, h: r.height}; };
  const box = k => tree.querySelector(`[data-slot="${k}"]`);
  const edges = [];
  for (const k of K.ORDER) K.SLOTS[k].forEach((src, i) => { if (typeof src === 'string') edges.push([src, k, i]); });
  edges.push(['f', 'champ', -1]);
  let paths = '';
  for (const [src, k, i] of edges) {
    const a = box(src), b = box(k);
    if (!a || !b) continue;
    const A = at(a), B = at(b), row = i >= 0 ? b.querySelectorAll('.trw')[i] : null, R = row ? at(row) : null;
    const x1 = A.l + A.w, y1 = A.t + A.h / 2, x2 = B.l, y2 = R ? R.t + R.h / 2 : B.t + B.h / 2, xm = x1 + (x2 - x1) / 2;
    const id = src + '>' + k, gold = !!a.querySelector('.trw.sel'), fresh = gold && !goldWas.has(id);
    paths += `<path class="${gold ? 'gold' : ''}${fresh ? ' new' : ''}" pathLength="1" d="M${x1.toFixed(1)},${y1.toFixed(1)}H${xm.toFixed(1)}V${y2.toFixed(1)}H${x2.toFixed(1)}"></path>`;
    if (gold) goldWas.add(id); else goldWas.delete(id);
  }
  svg.setAttribute('width', tree.scrollWidth); svg.setAttribute('height', tree.scrollHeight);
  svg.innerHTML = paths;
}
let treeResize = 0;
addEventListener('resize', () => { clearTimeout(treeResize); treeResize = setTimeout(() => document.querySelectorAll('.tree').forEach(drawTreeLines), 150); });

// ---- projected bracket (before the official one)
async function loadProjection(week) {
  const C = await cfpCore(), p = cfp.proj;
  if (!p.confs) {
    const c = LS('cfbconf');
    if (c && Date.now() - c.t < 86400e3) { p.confs = c.confs; p.leaders = c.leaders; }
    else {
      try {
        const st = await (await fetch(C.ESPN_CFB.replace('/apis/site/v2/', '/apis/v2/') + '/standings?group=80')).json();
        p.confs = C.confMapFrom(st); p.leaders = C.confLeadersFrom(st);
        setLS('cfbconf', {t: Date.now(), confs: p.confs, leaders: p.leaders});
      } catch (e) { p.confs = (c && c.confs) || {}; p.leaders = (c && c.leaders) || {}; }
    }
  }
  if (week && !p.polls[week]) {
    try {
      const j = await (await fetch(`${C.ESPN_CFB}/rankings?seasons=${cfp.season}&weeks=${week}&types=2`)).json();
      p.polls[week] = (j.rankings || []).find(r => r.type === p.type) || 'none';
    } catch (e) { p.polls[week] = null; }
  }
  if (mode === 'cfp' && cfp.tab === 'br') renderCfp();
}
const pollWeek = poll => +(((poll && (poll.shortHeadline || poll.headline)) || '').match(/Week (\d+)/) || [])[1] || 0;
function projectionHtml() {
  const C = K, p = cfp.proj, cur = pollToShow();
  if (!cur) return '<div class="cfpinfo">The rankings aren\'t available right now. Try Refresh.</div>';
  if (!p.type) { p.type = cur.type; p.latest = pollWeek(cur); p.week = p.latest; p.polls[p.latest] = cur; }
  if (!p.confs) { loadProjection(0); return '<div class="cfpinfo">Building the projected bracket…</div>'; }
  const poll = p.polls[p.week];
  if (poll === undefined) { loadProjection(p.week); return projHead(null) + '<div class="cfpinfo">Loading that week\'s rankings…</div>'; }
  if (!poll || poll === 'none') return projHead(null) + '<div class="cfpinfo">No rankings for that week.</div>';
  const f = C.projectField(poll.ranks, p.confs, p.leaders), br = C.projectedBracket(f.field);
  const champs = f.field.filter(t => t.auto);
  const rows = f.field.map(t => `<li style="--c:${esc(t.color || '#334155')}"><span class="n">${t.seed}</span>${t.logo ? `<img src="${esc(L(t.logo))}" alt="" loading="lazy">` : '<span></span>'}` +
    `<span class="tm"><b>${esc(t.name)}</b><span>${t.auto ? `<em class="ab">AUTO BID</em> ${esc(t.conf)} champion` : t.seed <= 4 ? 'First-round bye' : esc(t.conf || 'At-large')}${t.seed <= 4 && t.auto ? ' • bye' : ''}</span></span>` +
    `<span class="rec">${esc(t.rec)}</span><span class="mv">${t.rank ? '#' + t.rank : 'NR'}</span></li>`).join('');
  const out = f.out.map(t => `${esc(t.name)} (#${t.rank})`).join(', ');
  const bumped = f.bumped.length ? `<p class="muted" style="font-size:12px;margin:8px 4px 0"><b>${f.bumped.map(t => esc(t.name)).join(', ')}</b> ${f.bumped.length === 1 ? 'is' : 'are'} in the top 12 but left out for a conference champion.</p>` : '';
  return projHead(poll) + treeHtml(br, {}, {proj: true}) +
    `<div class="brnd">Projected field</div><ul class="rk25">${rows}</ul>` + bumped +
    (out ? `<p class="muted" style="font-size:13px;margin:10px 4px 0"><b>First four out:</b> ${out}</p>` : '') +
    `<p class="muted" style="font-size:12px;margin:10px 4px 0">If the season ended this week: the five highest-ranked conference champions (each conference's top team stands in for its champion${champs.some(t => !t.rank) ? '; an unranked one comes from the conference standings' : ''}) plus the next seven highest-ranked teams, seeded 1–12 by ranking. The top four get first-round byes. The official bracket comes out on Selection Sunday.</p>`;
}
function projHead(poll) {
  const p = cfp.proj, name = p.type === 'cfp' ? 'CFP Rankings' : 'AP Top 25';
  return `<div class="cfphead"><h2>Projected bracket</h2><p>If the season ended this week. Use the arrows for earlier weeks.</p><div class="wkpick"><button type="button" class="iconbtn" data-pw="-1"${p.week <= 1 ? ' disabled' : ''} aria-label="Earlier week">‹</button>` +
    `<div><b>${esc(name)} • Week ${p.week}</b><span>${poll && poll.date ? esc(fmtDay(poll.date)) : ''}${p.week === p.latest ? ' • latest' : ''}</span></div>` +
    `<button type="button" class="iconbtn" data-pw="1"${p.week >= p.latest ? ' disabled' : ''} aria-label="Later week">›</button></div></div>`;
}

function pickCfp(slot, id) {
  if (!cfp.draft || cfpLocked()) return;
  const p = {...cfp.draft.p}, wasChamp = p.f;
  const wizard = cfp.tab === 'br' && cfp.sub === 'pick';
  if (p[slot] === id && !wizard) { toast("That's your pick. Tap the other team to change it."); return; }   // like the NFL picks: no tap-to-clear
  p[slot] = id;
  cfp.draft.p = K.tidyPicks(cfp.br, p);                // a changed pick clears later picks it breaks
  cfp.skipped.delete(slot);
  saveCfpSoon();
  if (wizard) {                                        // on to the next game (or back to the full bracket it came from)
    cfp.focus = null;
    if (cfp.back) { cfp.sub = cfp.back; cfp.back = null; }
    rerenderCfpPick(); if (cfp.sub !== 'pick') renderCfp();
  } else {
    const sx = (document.querySelector('#cfpbox .tree') || {}).scrollLeft || 0;     // keep the bracket scrolled where it was
    renderCfp(); const t = document.querySelector('#cfpbox .tree'); if (t) { t.scrollLeft = sx; drawTreeLines(t); }
    // the winner slides into its next-round spot
    const next = slot === 'f' ? 'champ' : K.ORDER.find(k => K.SLOTS[k].includes(slot)), nb = t && t.querySelector(`[data-slot="${next}"]`);
    const el = nb && (next === 'champ' ? nb : nb.querySelector(`.trw[data-ct="${CSS.escape(id)}"]`));
    if (el) replay(el, 'adv');
  }
  if (slot === 'f' && wasChamp !== id) champFx(id);
}
/** Picking your national champion: a trophy card with confetti in the school's colors (once per school and season). */
function champFx(id) {
  const t = cfp.br && cfp.br.teams[id], key = `fx.champ.${cfp.season}.${id}`;
  if (!t || !fxOn('champ') || seen(key)) return;
  markSeen(key);
  setTimeout(() => celebrate({logo: t.logo, icon: '\u{1F3C6}', title: `${t.name} it is!`, colors: [t.color, t.alt].filter(Boolean),
    text: `Your national champion pick. ${(cfp.draft && typeof cfp.draft.tb === 'number') ? 'Your bracket is set.' : 'Last step: the tiebreaker.'}`}), 350);
}
// A bracket change is kept on the phone until the database has it, so a bracket made offline (or with the app closed
// before it saved) isn't lost: it's sent when the phone is back online, and the bracket shows it meanwhile.
const cfpPendingKey = () => 'cfpPending.' + (auth ? auth.user : '');
function saveCfpSoon() {
  const me = myProfile(), d = cfp.draft;
  if (me && d) keepLS(cfpPendingKey(), {lg: league, season: cfp.season, name: me, p: {...d.p}, ...(typeof d.tb === 'number' ? {tb: d.tb} : {})});
  clearTimeout(cfp.saveTimer); cfp.saveMsg = 'Saving…';
  cfp.saveTimer = setTimeout(saveCfp, 500);
}
/** Sends the bracket waiting on this phone: 'saved', 'refused' (locked, or not open yet), 'offline', or '' if nothing
 *  was waiting. */
function sendCfpPending() {
  if (sendCfpPending.busy) { sendCfpPending.again = true; return sendCfpPending.busy; }
  sendCfpPending.busy = (async () => {
    let res = '';
    for (let pend = LS(cfpPendingKey()); pend && auth && cfg.url; pend = LS(cfpPendingKey())) {
      const url = `${cfg.url}/cfp/${pend.season}/brackets/${encodeURIComponent(pend.lg)}/${encodeURIComponent(pend.name)}`;
      const done = () => { if (JSON.stringify(LS(cfpPendingKey())) === JSON.stringify(pend)) setLS(cfpPendingKey(), null); };
      try {
        if (!Object.keys(pend.p || {}).length) await dbCall('DELETE', url);
        else await dbCall('PUT', url, {p: pend.p, t: Date.now(), ...(typeof pend.tb === 'number' ? {tb: pend.tb} : {})});
        done(); res = 'saved';
        if (pend.lg === league && pend.season === cfp.season && pend.name === myProfile()) cfp.mine = {p: pend.p, tb: pend.tb};
      } catch (e) {
        if (e.status === 400 || e.status === 401 || e.status === 403) { done(); res = 'refused'; continue; }
        return 'offline';                            // kept for later (a login that has ended is dealt with elsewhere)
      }
    }
    return res;
  })().finally(() => {
    sendCfpPending.busy = null;
    if (sendCfpPending.again) { sendCfpPending.again = false; if (LS(cfpPendingKey())) sendCfpPending(); }
  });
  return sendCfpPending.busy;
}
async function saveCfp() {
  clearTimeout(cfp.saveTimer); cfp.saveTimer = null;
  const res = await sendCfpPending();
  if (!res || cfp.saveTimer) return;                 // nothing was waiting, or another change is on its way
  cfp.saveMsg = res === 'saved' ? (cfp.waited ? 'Back online. Your bracket is saved.' : 'Saved.')
    : res === 'refused' ? (cfpLocked() ? 'Brackets are locked.' : 'Picks open a few minutes after the bracket is announced. Try again shortly.')
    : "You're offline. Your bracket is kept on this phone and saved when you're back online.";
  cfp.waited = res === 'offline';
  if (res === 'refused') loadBrackets().then(renderCfp);            // show the bracket the database has
  const m = document.getElementById('cfpsave');
  if (m && mode === 'cfp') m.textContent = (cfp.sub === 'full' ? 'Tap a team to pick it, or Stats for the matchup. ' : '') + cfp.saveMsg;
}

// ---- Leaderboard
function cfpBoardHtml() {
  const br = cfp.br, sch = K.SCORING[cfp.s.scoring] || K.SCORING.A;
  const foot = `<p class="muted" style="font-size:12px;margin:10px 4px">Scoring: <b>${esc(sch.name)}</b> (${esc(sch.about)}). <button type="button" class="linkbtn" data-help="cfp">How it works</button></p>`;
  if (!br || !br.set) return '<div class="cfphead"><h2>Bracket standings</h2></div><div class="cfpinfo">The standings start once the playoff bracket is set on Selection Sunday.</div>' + foot;
  if (!cfpLocked()) {
    const n = K.ORDER.filter(k => ((cfp.draft || {}).p || {})[k]).length;
    return `<div class="cfphead"><h2>Bracket standings</h2></div><div class="cfpinfo">Everyone's brackets stay hidden until they lock at the first kickoff, <b>${esc(fmtWhen(br.lock))}</b>. You've picked <b>${n} of 11</b> games${n < 11 ? '. <button type="button" class="linkbtn" data-gobr>Finish your bracket</button>' : '.'}</div>` + foot;
  }
  if (!cfp.all) return '<div class="cfphead"><h2>Bracket standings</h2></div><div class="cfpinfo">Loading brackets…</div>';
  const rows = K.leaderboard(br, cfp.all, cfp.s.scoring), me = myProfile(), fin = br.finalTotal !== null;
  if (!rows.length) return '<div class="cfphead"><h2>Bracket standings</h2></div><div class="cfpinfo">Nobody made a bracket this year.</div>' + foot;
  const body = rows.map(r => {
    const ch = r.champ && br.teams[r.champ];
    return `<tr data-view="${esc(r.name)}"${r.name === me ? ' class="mine"' : ''}><td><span class="rk${r.rank <= 3 ? ' r' + r.rank : ''}">${r.rank}</span>${esc(r.name)}</td><td><b>${r.pts}</b></td><td>${r.max}</td>` +
      `<td style="text-align:left">${ch ? `${ch.logo ? `<img src="${esc(L(ch.logo))}" alt="">` : ''}${esc(ch.abbr)}${br.slot.f.winner ? (br.slot.f.winner === r.champ ? ' ✓' : ' ✗') : ''}` : '—'}</td>` +
      (fin ? `<td>${r.tb ?? '—'}</td>` : '') + '</tr>';
  }).join('');
  return `<div class="cfphead"><h2>Bracket standings</h2><p>${fin ? 'Final' : 'Tap a player to see their bracket. Max is the most points they can still reach.'}</p></div>` +
    `<div class="tw" style="margin:6px 0 0"><table class="lbt"><tr><th>Player</th><th>Pts</th><th>Max</th><th>Champion</th>${fin ? `<th>TB (${br.finalTotal})</th>` : ''}</tr>${body}</table></div>` + foot;
}

// ---- Admin: CFP settings and who has a bracket
async function loadCfpAdmin() {
  if (!isAdmin()) return;
  const C = await cfpCore();
  try { cfp.s = {...CFP_DEFAULTS, ...((await dbCall('GET', cfg.url + '/settings/cfp')) || {})}; } catch (e) { /* defaults */ }
  $('#cs-on').checked = !!cfp.s.on; $('#cs-remind').checked = !!cfp.s.remind; $('#cs-rounds').checked = !!cfp.s.rounds;
  $('#cs-scoring').innerHTML = Object.entries(C.SCORING).map(([k, v]) => `<option value="${k}"${k === cfp.s.scoring ? ' selected' : ''}>${esc(v.name)}</option>`).join('');
  $('#cs-about').textContent = (C.SCORING[cfp.s.scoring] || C.SCORING.A).about;
  const season = C.cfpSeason(), who = $('#cs-who');
  try {
    const all = (await dbCall('GET', `${cfg.url}/cfp/${season}/brackets/${encodeURIComponent(league)}`)) || {};
    who.innerHTML = profiles.length ? profiles.map(p => {      // progress only: nobody's picks are shown before the lock
      const n = C.ORDER.filter(k => ((all[p] || {}).p || {})[k]).length;
      return `<li><small class="${n === 11 ? 'ok' : ''}">${ic(n === 11 ? 'check' : n ? 'edit' : 'clock')}</small><span>${esc(p)}: ${n === 11 ? 'bracket done' : n ? n + ' of 11 picked' : 'not started'}</span></li>`;
    }).join('') : '<li class="muted">Add players first.</li>';
  } catch (e) { who.innerHTML = '<li class="muted">Install the latest database rules (Settings > Database rules) to see brackets.</li>'; }
}
async function saveCfpSettings() {
  const m = $('#cs-msg'); m.classList.remove('ok');
  const next = {on: $('#cs-on').checked, scoring: $('#cs-scoring').value, remind: $('#cs-remind').checked, rounds: $('#cs-rounds').checked};
  $('#cs-save').disabled = true; m.textContent = 'Saving…';
  try { await dbCall('PUT', cfg.url + '/settings/cfp', next); cfp.s = next; m.classList.add('ok'); m.textContent = 'Saved.'; adminLog('Changed the CFP settings'); updateModeSwitch(); renderSetValues(); }
  catch (e) { m.textContent = friendly(e); }
  $('#cs-save').disabled = false;
}

// ---------------------------------------------------------------- live scores
const live = {games: [], key: '', at: 0, busy: false};
let liveGame = null;                                 // the game opened from the Live tab
const gameSums = {};                                 // game id -> {t, d}
async function loadLive() {
  if (live.busy) return;
  live.busy = true;
  try {
    const r = await fetch(ESPN + '?limit=100');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    const st = j.season && j.season.type, type = (st && typeof st === 'object' ? st.type : st) || 2;
    live.key = `${(j.season && j.season.year) || season}-${type}-${(j.week && j.week.number) || 1}`;
    live.games = (j.events || []).map(ev => {
      const g = parseGame(ev), c = ev.competitions[0], si = c.situation || {};
      g.sit = {dd: si.downDistanceText || '', pos: String(si.possession || ''), last: (si.lastPlay && si.lastPlay.text) || '', rz: !!si.isRedZone};
      return g;
    }).sort(byDate);
    live.at = Date.now();
    sayScores();
  } catch (e) { /* offline: keep the last copy */ }
  live.busy = false;
  $('#t-live').classList.toggle('has', live.games.some(g => g.state === 'in'));
  updatePicksLeft();
  if (!$('#live').classList.contains('hide')) renderLive();
}
const myLivePick = g => myProfile() && picks[`${myProfile()}|${live.key}|${g.id}`];
/** With a screen reader on the Live page: a short spoken line when the score changes in a game you picked (at most
 *  one every 20 seconds, so it never talks over everything). */
const saidScore = {};
function sayScores() {
  if ($('#live').classList.contains('hide') || document.hidden) { live.games.forEach(g => { saidScore[g.id] = g.away.score + '-' + g.home.score; }); return; }
  const changed = live.games.filter(g => g.state !== 'pre' && myLivePick(g) && saidScore[g.id] !== undefined && saidScore[g.id] !== g.away.score + '-' + g.home.score);
  live.games.forEach(g => { saidScore[g.id] = g.away.score + '-' + g.home.score; });
  if (!changed.length || Date.now() - (sayScores.at || 0) < 20000) return;
  sayScores.at = Date.now();
  $('#announce').textContent = changed.map(g => `${g.away.abbr} ${g.away.score}, ${g.home.abbr} ${g.home.score}`).join('. ');
}
function pickChip(g, ab = myLivePick(g), label = 'Your pick') {
  if (!ab) return label === 'Your pick' ? '<span class="lpick">No pick</span>' : '';
  const t = g.away.abbr === ab ? g.away : g.home, o = t === g.away ? g.home : g.away, d = t.score - o.score;
  const done = g.state === 'post';
  const cls = d > 0 ? 'win' : d < 0 ? 'lose' : '';
  const word = d === 0 ? 'tied' : done ? (d > 0 ? `won by ${d}` : `lost by ${-d}`) : (d > 0 ? `winning by ${d}` : `losing by ${-d}`);
  return `<span class="lpick ${cls}">${t.logo ? `<img src="${esc(L(t.logo))}" alt="">` : ''}${label}: ${esc(ab)} • ${word}</span>`;
}
const ballWas = {};                                     // game id -> team with the ball last time (the ball slides in when it changes)
function liveRow(g, side) {
  const t = g[side], o = side === 'away' ? g.home : g.away, has = g.state === 'in' && g.sit.pos && g.sit.pos === t.id;
  const moved = has && ballWas[g.id] !== undefined && ballWas[g.id] !== t.id;
  if (has) setTimeout(() => { ballWas[g.id] = t.id; });
  return `<div class="lrow ${t.score > o.score ? 'lead' : t.score < o.score ? 'trail' : ''}">${t.logo ? `<img src="${esc(L(t.logo))}" alt="">` : '<span></span>'}` +
    `<span class="nm">${t.rank ? `<i class="rkn">${t.rank}</i>` : ''}${esc(t.abbr)}<small>${esc(t.rec || '')}</small></span>` +
    `<span class="pos">${has ? `<i class="ball${moved ? ' moved' : ''}" title="Has the ball">${ic('ball')}</i><span class="sr">has the ball</span>` : ''}</span><span class="lsc" data-roll="l${esc(g.id)}${side}">${t.score}</span></div>`;
}
/** A live game's card classes: red zone glow, and the entrance animation only the first time cards appear. */
const lcardCls = (g, anim) => (g.state === 'in' && g.sit.rz ? ' rz' : '') + (anim ? ' enter' : '');
/** Countdown text: 2d 4h, 6h 27m, or 12m 05s in the last hour. */
function countText(ms) {
  if (ms <= 0) return 'Kicking off';
  const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m ${String(s % 60).padStart(2, '0')}s`;
}
function tickCounts() {
  document.querySelectorAll('[data-count]').forEach(el => { const ms = +el.dataset.count - Date.now(); el.textContent = (el.dataset.in && ms > 0 ? 'in ' : '') + countText(ms); });
}
setInterval(tickCounts, 1000);
/** Nothing being played: a countdown to the next kickoff, what's coming up, and the latest results. */
function liveEmpty(list, none, ranked) {
  const up = list.filter(g => g.state === 'pre' && Date.parse(g.date) > Date.now()).sort(byDate);
  const name = t => (ranked && t.rank ? `<i class="rkn">${t.rank}</i>` : '') + esc(t.abbr);
  const mini = g => `<div class="nmu">${g.away.logo ? `<img src="${esc(L(g.away.logo))}" alt="">` : ''}<b>${name(g.away)}</b><span>${ranked ? 'vs' : '@'}</span><b>${name(g.home)}</b>${g.home.logo ? `<img src="${esc(L(g.home.logo))}" alt="">` : ''}</div>`;
  let html;
  if (!up.length) html = `<div class="lempty"><b>${esc(none)}</b>Check back on game day.</div>`;
  else {
    const n = up[0], first = up.filter(g => g.date === n.date), later = up.filter(g => g.date !== n.date).slice(0, 5);
    html = `<div class="lempty next"><div class="lbl">Next kickoff</div><div class="cd" data-count="${Date.parse(n.date)}">${countText(Date.parse(n.date) - Date.now())}</div>` +
      `<div class="when">${kickoff(n)}</div><div class="nmus">${first.slice(0, 4).map(mini).join('')}` +
      (first.length > 4 ? `<small>and ${first.length - 4} more</small>` : '') + '</div></div>' +
      (later.length ? '<h4 class="lhead">Coming up</h4><div class="lups">' + later.map(g => `<div class="lup">${mini(g)}<span>${esc(shortKick(g))}</span></div>`).join('') + '</div>' : '');
  }
  return html;
}
/** iPhone Duo Live: the games on the left, the chosen game's page on the right. */
function duoLiveHtml(list, sel, sums, chipOf, attr, empty) {
  const on = list.filter(g => g.state === 'in');
  const finals = list.filter(g => g.state === 'post' && Date.now() - Date.parse(g.date) < 16 * 3600e3);
  const shown = [...on, ...finals];
  const g = shown.find(x => x.id === sel) || shown[0];
  if (!g) return empty;
  const card = x => `<button type="button" class="lcard${x.state === 'post' ? ' fin' : ''}${x.id === g.id ? ' on' : ''}" ${attr}="${esc(x.id)}">` + liveRow(x, 'away') + liveRow(x, 'home') +
    `<div class="lmeta"><span class="${x.state === 'post' ? 'f' : 'q'}">${esc(x.detail || 'Final')}</span><span>${x.state === 'in' ? esc(x.sit.dd) : ''}</span></div>` + chipOf(x) + '</button>';
  return {g, html: `<div class="duo2"><div class="dlist">${on.map(card).join('')}${finals.length ? '<h4 class="lhead">Final today</h4>' + finals.map(card).join('') : ''}</div>` +
    `<div class="dpane">${gameHtml(g, sums[g.id], chipOf(g), 'data-back')}</div></div>`};
}
function renderLive() {
  if (isDuo && live.at) {
    const r = duoLiveHtml(live.games, liveGame, gameSums, g => pickChip(g), 'data-live', null);
    if (r) {
      if (!gameSums[r.g.id]) loadGameSummary(r.g.id);
      liveGame = r.g.id;
      const top = (document.querySelector('#livebox .dlist') || {}).scrollTop || 0;
      keepGamePlace('#livebox .dpane', () => { $('#livebox').innerHTML = r.html; }); rollAll($('#livebox'));
      const dl = document.querySelector('#livebox .dlist'); if (dl) dl.scrollTop = top;
      return;
    }
  }
  if (liveGame) { renderGame(true); return; }            // two columns with nothing live or final today: the game on its own
  const on = live.games.filter(g => g.state === 'in');
  const finals = live.games.filter(g => g.state === 'post' && Date.now() - Date.parse(g.date) < 16 * 3600e3);
  let html;
  const anim = !$('#livebox .lcard, #livebox .lempty.next');          // cards rise in the first time, not on every refresh
  if (!live.at && !on.length) html = liveSkeleton();
  else if (!on.length) html = liveEmpty(live.games, 'No games are being played right now.', false);
  else {
    html = on.map((g, i) => `<button type="button" class="lcard${lcardCls(g, anim)}" data-live="${esc(g.id)}" style="--i:${i}">` +
      liveRow(g, 'away') + liveRow(g, 'home') +
      `<div class="lmeta"><span class="q">${esc(g.detail)}</span><span>${g.sit.rz ? '<b class="rzt">Red zone</b> ' : ''}${esc(g.sit.dd)}</span></div>` +
      (g.sit.last ? `<div class="lplay">${esc(g.sit.last)}</div>` : '') + pickChip(g) + '</button>').join('');
  }
  // results: today's, or else the latest from this week
  let fin = finals, head = 'Final today';
  if (!fin.length && !on.length && live.at) { fin = live.games.filter(g => g.state === 'post').sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4); head = 'Latest results'; }
  if (fin.length) html += `<h4 class="lhead">${head}</h4>` + fin.map((g, i) => `<button type="button" class="lcard fin${anim ? ' enter' : ''}" data-live="${esc(g.id)}" style="--i:${i + on.length}">` +
    liveRow(g, 'away') + liveRow(g, 'home') + `<div class="lmeta"><span class="f">${esc(g.detail || 'Final')}</span></div>` + pickChip(g) + '</button>').join('');
  $('#livebox').innerHTML = html;
  rollAll($('#livebox'));
}
function readGameSummary(j) {
  const d = {lines: {}, stats: {}, leaders: {}, scoring: [], prob: null, drive: ''};
  const h = ((j.header || {}).competitions || [])[0] || {};
  for (const c of h.competitors || []) d.lines[c.team.abbreviation] = (c.linescores || []).map(l => l.displayValue);
  for (const t of (j.boxscore && j.boxscore.teams) || []) {
    const o = {}; for (const x of t.statistics || []) if (!(x.label in o)) o[x.label] = x.displayValue;
    d.stats[t.team.abbreviation] = o;
  }
  for (const t of j.leaders || []) d.leaders[t.team.abbreviation] = (t.leaders || []).filter(c => c.leaders && c.leaders[0])
    .map(c => ({cat: c.name, who: (c.leaders[0].athlete || {}).shortName || (c.leaders[0].athlete || {}).displayName || '', line: c.leaders[0].displayValue || ''}));
  d.scoring = (j.scoringPlays || []).map(p => ({q: (p.period || {}).number, clock: (p.clock || {}).displayValue || '', team: ((p.team || {}).abbreviation) || '',
    logo: teamLogo(((p.team || {}).logo) || '', 64), text: p.text || (p.type || {}).text || '', a: p.awayScore, h: p.homeScore}));
  const wp = j.winprobability || [];
  if (wp.length) d.prob = wp[wp.length - 1].homeWinPercentage;
  const cur = j.drives && j.drives.current;
  if (cur) d.drive = `${((cur.team || {}).abbreviation) || ''} drive: ${cur.description || ''}`;
  const drive = (x, current) => ({
    id: String(x.id || ''), current, team: ((x.team || {}).abbreviation) || '', logo: teamLogo(((((x.team || {}).logos) || [])[0] || {}).href || '', 64),
    result: x.displayResult || (current ? 'In progress' : ''), desc: x.description || '', score: !!x.isScore,
    plays: (x.plays || []).map(p => ({q: (p.period || {}).number, clock: (p.clock || {}).displayValue || '', dd: ((p.start || {}).downDistanceText) || '',
      text: p.text || '', sc: !!p.scoringPlay, to: !!p.isTurnover})).filter(p => p.text)});
  d.drives = [...(cur ? [drive(cur, true)] : []), ...(((j.drives || {}).previous) || []).slice().reverse().filter(x => !cur || x.id !== cur.id).map(x => drive(x, false))];
  return d;
}
const openDrives = new Set();                        // drives expanded on the game page
function pbpBox(d) {
  if (!d.drives || !d.drives.length) return '';
  const plays = list => list.slice().reverse().map(p => `<div class="pplay${p.sc ? ' sc' : p.to ? ' to' : ''}" data-pid="${esc(p.q + p.clock + p.text.slice(0, 24))}">` +
    `<small>Q${esc(p.q)} \u2022 ${esc(p.clock)}${p.dd ? ' \u2022 ' + esc(p.dd) : ''}</small>${esc(p.text)}</div>`).join('');
  return `<div class="wzbox" id="pbp"><h4>Play-by-play</h4>` + d.drives.map(x => {
    const open = x.current ? !openDrives.has('-' + x.id) : openDrives.has(x.id);
    const rcls = x.current ? '' : x.score ? ' sc' : /fumble|interception|downs|safety/i.test(x.result) ? ' to' : '';
    return `<details class="drv${x.current ? ' cur' : ''}" data-drive="${esc(x.id)}"${open ? ' open' : ''}><summary>` +
      `${x.logo ? `<img src="${esc(L(x.logo))}" alt="" class="hb">` : '<span></span>'}` +
      `<span>${esc(x.team)} ${x.current ? '(on the field)' : ''}<small>${esc(x.desc)}</small></span><span class="res${rcls}">${esc(x.result)}<span class="chev">\u203A</span></span></summary>` +
      plays(x.plays) + '</details>';
  }).join('') + '</div>';
}
async function loadGameSummary(id) {
  if (loadGameSummary.busy === id) return;
  loadGameSummary.busy = id;
  try {
    const r = await fetch(ESPN.replace('/scoreboard', '/summary') + '?event=' + encodeURIComponent(id));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    gameSums[id] = {t: Date.now(), d: readGameSummary(await r.json())};
  } catch (e) { if (!gameSums[id]) gameSums[id] = {t: 0, d: null, fail: true}; }
  loadGameSummary.busy = null;
  if (liveGame === id && !$('#live').classList.contains('hide')) renderGame();
}
function openGame(id) { liveGame = id; renderLive(); if (!isDuo) window.scrollTo(0, 0); loadGameSummary(id); }
const GSTATS = [['Total Yards', 1], ['Passing', 1], ['Rushing', 1], ['1st Downs', 1], ['3rd down efficiency', 0], ['4th down efficiency', 0],
  ['Red Zone (Made-Att)', 0], ['Turnovers', -1], ['Sacks-Yards Lost', 0], ['Penalties', 0], ['Possession', 0]];
function renderGame(single) {
  if (isDuo && !single) { renderLive(); return; }
  const g = live.games.find(x => x.id === liveGame);
  if (!g) { liveGame = null; renderLive(); return; }
  keepGamePlace('#livebox', () => { $('#livebox').innerHTML = gameHtml(g, gameSums[g.id], pickChip(g), 'data-back'); });
  rollAll($('#livebox'));
}
/** A redraw of a game page that keeps the same play or section at the same spot on screen. */
function keepGamePlace(box, update) {
  const keep = [...document.querySelectorAll(`${box} [data-pid], ${box} .wzbox h4`)].find(e => e.getBoundingClientRect().top > 0);
  const kid = keep && (keep.dataset.pid || keep.textContent), ktop = keep && keep.getBoundingClientRect().top;
  update();
  if (keep) {
    const again = [...document.querySelectorAll(`${box} [data-pid], ${box} .wzbox h4`)].find(e => (e.dataset.pid || e.textContent) === kid);
    if (again) window.scrollBy(0, again.getBoundingClientRect().top - ktop);
  }
}
/** One game's page: score, situation, win chance, quarters, team stats, leaders, play-by-play, scoring plays. */
function gameHtml(g, s, chip, back) {
  const d = s && s.d, A = g.away, H = g.home;
  const team = (t, o) => `<div class="gteam ${t.score < o.score && g.state !== 'pre' ? 'trail' : ''}">${t.logo ? `<img src="${esc(L(t.logo))}" alt="">` : ''}` +
    `<b>${t.rank ? `<i class="rkn">${t.rank}</i>` : ''}${esc(t.abbr)}</b><small>${esc(t.rec || '')}</small><span class="gs" data-roll="g${esc(g.id)}${esc(t.abbr)}">${g.state === 'pre' ? '' : t.score}</span></div>`;
  const status = g.state === 'in' ? `<span class="q">● ${esc(g.detail)}</span>` : g.state === 'post' ? `<span class="fin">${esc(g.detail || 'Final')}</span>` : kickoff(g);
  let html = `<button type="button" class="gback" ${back}="1">${ic('chev-l')}Live games</button>` +
    `<div class="ghead">${team(A, H)}<div class="gmid">${status}</div>${team(H, A)}</div>` +
    `<div style="text-align:center">${chip}</div>`;
  if (g.state === 'in' && (g.sit.dd || g.sit.last)) {
    const pos = g.sit.pos === A.id ? A.abbr : g.sit.pos === H.id ? H.abbr : '';
    html += `<div class="wzbox"><h4>On the field</h4><div class="sit">${pos ? `<span class="tag">${ic('ball')} ${esc(pos)} ball</span>` : ''}` +
      `${g.sit.dd ? `<span class="tag">${esc(g.sit.dd)}</span>` : ''}${g.sit.rz ? '<span class="tag rz">Red zone</span>' : ''}</div>` +
      (g.sit.last ? `<p class="lplay" style="margin:8px 0 0">Last play: ${esc(g.sit.last)}</p>` : '') +
      (d && d.drive ? `<p class="lplay" style="margin:4px 0 0">${esc(d.drive)}</p>` : '') + '</div>';
  }
  if (!d) html += `<div class="wzbox"><div class="wzwait${s && s.fail ? '' : ' loading'}">${s && s.fail ? "Couldn't load game stats from ESPN." : 'Loading game stats…'}</div></div>`;
  else {
    if (d.prob !== null && g.state === 'in') {
      const hp = Math.round(d.prob * 100), ap = 100 - hp;
      html += `<div class="wzbox"><h4>ESPN win chance</h4><div class="probt"><span>${esc(A.abbr)} ${ap}%</span><span>${hp}% ${esc(H.abbr)}</span></div>` +
        `<div class="prob"><span style="width:${ap}%;background:${esc(A.color)}"></span><span style="flex:1;background:${esc(H.color)}"></span></div></div>`;
    }
    const la = d.lines[A.abbr] || [], lh = d.lines[H.abbr] || [], n = Math.max(la.length, lh.length);
    if (n) {
      const hd = Array.from({length: n}, (_, i) => `<th>${i < 4 ? 'Q' + (i + 1) : 'OT'}</th>`).join('');
      const row = (t, l) => `<tr><td>${esc(t.abbr)}</td>${Array.from({length: n}, (_, i) => `<td>${esc(l[i] || '0')}</td>`).join('')}<td class="t">${t.score}</td></tr>`;
      html += `<div class="wzbox"><h4>Scoring by quarter</h4><table class="ls"><tr><th></th>${hd}<th>T</th></tr>${row(A, la)}${row(H, lh)}</table></div>`;
    }
    const sa = d.stats[A.abbr], sh = d.stats[H.abbr];
    if (sa && sh) {
      const rows = GSTATS.filter(([k]) => sa[k] !== undefined && sh[k] !== undefined).map(([k, dir]) => {
        const x = num(sa[k]), y = num(sh[k]), cmpd = dir && x !== null && y !== null && x !== y;
        const aB = cmpd && (dir > 0 ? x > y : x < y), hB = cmpd && !aB;
        return `<div class="l${aB ? ' best' : ''}">${esc(sa[k])}</div><div class="k">${esc(k)}</div><div class="r${hB ? ' best' : ''}">${esc(sh[k])}</div>`;
      }).join('');
      html += `<div class="wzbox"><h4>Team stats</h4><div class="cmp"><div class="l">${esc(A.abbr)}</div><div class="k"></div><div class="r">${esc(H.abbr)}</div>${rows}</div></div>`;
    }
    const LCATS = [['passingYards', 'Passing'], ['rushingYards', 'Rushing'], ['receivingYards', 'Receiving'], ['sacks', 'Sacks'], ['totalTackles', 'Tackles']];
    const ldA = d.leaders[A.abbr] || [], ldH = d.leaders[H.abbr] || [];
    const lrows = LCATS.map(([c, label]) => {
      const x = ldA.find(l => l.cat === c), y = ldH.find(l => l.cat === c);
      if (!x && !y) return '';
      const cell = l => l ? `<b>${esc(l.who)}</b>${esc(l.line)}` : '–';
      return `<div class="l">${cell(x)}</div><div class="k">${label}</div><div class="r">${cell(y)}</div>`;
    }).join('');
    if (lrows) html += `<div class="wzbox"><h4>Game leaders</h4><div class="cmp ld">${lrows}</div></div>`;
    html += pbpBox(d);
    if (d.scoring.length) html += `<div class="wzbox"><h4>Scoring plays</h4>` + d.scoring.slice().reverse().map(p =>
      `<div class="splay">${p.logo ? `<img src="${esc(L(p.logo))}" alt="" class="hb">` : '<span></span>'}<span>${esc(p.text)}<small>Q${esc(p.q)} • ${esc(p.clock)} • ${esc(p.team)}</small></span>` +
      `<span class="ss">${esc(p.a)}–${esc(p.h)}</span></div>`).join('') + '</div>';
  }
  return html;
}

// ---------------------------------------------------------------- account
// ---------------------------------------------------------------- your email and profile
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
/** True only when the database says this login has no email. Offline or older rules never block anyone. */
const SKIP_EMAIL_DAYS = 30;
/** True when this login has no email saved and hasn't tapped Skip for now in the last 30 days. */
async function emailMissing() {
  if (!auth || navigator.onLine === false) return false;      // offline: open straight away
  if (Date.now() - (LS('emailskip.' + auth.user) || 0) < SKIP_EMAIL_DAYS * 86400e3) return false;
  try {
    const v = await Promise.race([dbCall('GET', cfg.url + '/emails/' + encodeURIComponent(auth.user)),
      new Promise((_, no) => setTimeout(() => no(new Error('slow')), 4000))]);   // a bad connection never blocks the app
    return !v;
  } catch (e) { return false; }
}
async function saveOwnEmail(v) {
  v = v.trim();
  if (!EMAIL_RE.test(v)) throw new Error("That email address doesn't look right.");
  await dbCall('PUT', cfg.url + '/emails/' + encodeURIComponent(auth.user), v);
  if (emails && typeof emails === 'object') emails[auth.user] = v;
}
async function submitNeedEmail() {
  const m = $('#neerr'); m.textContent = '';
  $('#nebtn').disabled = true;
  try { await saveOwnEmail($('#neemail').value); toast('Email saved'); await afterLogin(); }
  catch (e) { m.textContent = e instanceof AuthError || e.status ? friendly(e) : e.message; }
  $('#nebtn').disabled = false;
}
// ---------------------------------------------------------------- forgotten passwords
async function api(path, body) {
  const r = await fetch(path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const j = await r.json().catch(() => ({error: `The server isn't set up for this yet (HTTP ${r.status}).`}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'HTTP ' + r.status), {status: r.status});   // the server answered (no status: it didn't)
  return j;
}
/** Idempotency keys for buttons that do something on the server once (netlify/functions/lib/once.mjs): a tap gets a
 *  key, and the next tap reuses it only if the server's answer never arrived (or it was still working), so that tap gets
 *  the first answer instead of doing it all again. A new key after an answer, or after 10 minutes. */
const opKeys = {};
function opKey(name) {
  const k = opKeys[name];
  if (k && Date.now() - k.t < 10 * 60e3) return k.id;
  const id = crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  opKeys[name] = {id, t: Date.now()};
  return id;
}
/** Runs a once-only server call with its key; the key is kept for the next tap only when no answer came back. */
async function apiOnce(name, path, body) {
  try { const j = await api(path, {...body, key: opKey(name)}); delete opKeys[name]; return j; }
  catch (e) { if (e.status && e.status !== 409) delete opKeys[name]; throw e; }
}
async function requestReset() {
  const m = $('#fgmsg'), u = $('#fguser').value.trim().toLowerCase();
  m.classList.remove('ok');
  if (!u) { m.textContent = 'Enter your username.'; return; }
  $('#fgbtn').disabled = true; m.textContent = 'Sending…';
  try { const j = await api('/api/reset-request', {username: u}); m.classList.add('ok'); m.textContent = j.message; }
  catch (e) { m.textContent = e.message; }
  $('#fgbtn').disabled = false;
}
const resetToken = new URLSearchParams(location.search).get('reset');
let wantCfp = new URLSearchParams(location.search).has('cfp');   // opened from the CFP email: show the CFP page once logged in
if (wantCfp) history.replaceState(null, '', location.pathname);
async function finishReset() {
  const m = $('#rpmsg'), p = $('#rpnew').value;
  if (p.length < 6) { m.textContent = 'The new password needs at least 6 characters.'; return; }
  if (p !== $('#rpnew2').value) { m.textContent = "The passwords don't match."; return; }
  $('#rpbtn').disabled = true; m.textContent = 'Saving…';
  try {
    const j = await api('/api/reset', {token: resetToken, password: p});
    history.replaceState(null, '', location.pathname);
    auth = null; setLS('auth', null);
    fillLoginFields(); $('#lguser').value = j.user || '';
    showScreen('login');
    $('#loginerr').classList.add('ok'); $('#loginerr').textContent = 'Password changed. Log in with your new password.';
  } catch (e) { m.textContent = e.message; }
  $('#rpbtn').disabled = false;
}
async function adminResetPassword(name) {
  const u = name.toLowerCase();
  const r = await ask(`New password for ${u}`, "Their old password stops working. Tell them the new one; they can change it in Settings > Account.",
    {ok: 'Set password', field: {label: 'New password', value: newPassword(), check: v => v.length < 6 ? 'At least 6 characters.' : ''}});
  if (!r) return;
  const p = r.value;
  try { await api('/api/admin-password', {idToken: await idToken(), user: u, password: p}); toast(`Password changed for ${u}`); }
  catch (e) { toast(e.message); }
}

// ---------------------------------------------------------------- phone notifications
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const onIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const fromHomeScreen = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
function urlKey(b64) {
  const p = '='.repeat((4 - b64.length % 4) % 4), raw = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}
async function subId(endpoint) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return [...new Uint8Array(h)].slice(0, 10).map(b => b.toString(16).padStart(2, '0')).join('');
}
async function currentSub() {
  if (!pushSupported()) return null;
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(() => r(null), 1500))]);
  return reg ? reg.pushManager.getSubscription() : null;
}
async function renderPush() {
  const note = $('#pushnote'), btn = $('#pushbtn'), test = $('#pushtest');
  btn.classList.remove('hide'); test.classList.add('hide'); btn.disabled = false;
  if (!pushSupported()) {
    note.textContent = onIOS && !fromHomeScreen()
      ? "On iPhone, notifications only work in the Home Screen app: tap Share, then Add to Home Screen, and open Pick'Em from there."
      : "This browser can't show notifications.";
    btn.classList.add('hide'); return;
  }
  if (!vapidKey) { note.textContent = "Notifications aren't set up on the server yet."; btn.classList.add('hide'); return; }
  if (Notification.permission === 'denied') { note.textContent = 'Notifications are blocked for this app. Turn them on in your phone\'s Settings, then come back here.'; btn.classList.add('hide'); return; }
  const sub = await currentSub();
  pushOn = !!sub;
  note.textContent = sub ? 'On for this device: reminders before kickoff when you have picks to make, and the result of each game you pick. Choose which ones under What you get.'
    : 'Get a reminder before kickoff when you have picks to make, and the result of each game you pick.';
  btn.textContent = sub ? 'Turn off notifications' : 'Turn on notifications';
  btn.classList.toggle('alt', !!sub);
  test.classList.toggle('hide', !sub);
}
async function togglePush() {
  const m = $('#pushmsg'); m.classList.remove('ok'); m.textContent = '';
  $('#pushbtn').disabled = true;
  try {
    const sub = await currentSub();
    if (sub) {
      const id = await subId(sub.endpoint);
      await sub.unsubscribe();
      await dbCall('DELETE', cfg.url + `/push/${encodeURIComponent(auth.user)}/${id}`).catch(() => {});
      m.classList.add('ok'); m.textContent = 'Notifications are off for this device.';
    } else {
      if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications were not allowed.');
      const reg = await navigator.serviceWorker.ready;
      const s2 = await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: urlKey(vapidKey)});
      const j = s2.toJSON();
      await dbCall('PUT', cfg.url + `/push/${encodeURIComponent(auth.user)}/${await subId(j.endpoint)}`,
        {endpoint: j.endpoint, keys: {p256dh: j.keys.p256dh, auth: j.keys.auth}, at: Date.now()});
      m.classList.add('ok'); m.textContent = 'Notifications are on.';
    }
  } catch (e) { m.textContent = e.status ? friendly(e) : e.message; }
  await renderPush();
}
async function testPush() {
  const m = $('#pushmsg'); m.classList.remove('ok'); m.textContent = 'Sending…';
  try { await api('/api/test-push', {idToken: await idToken()}); m.classList.add('ok'); m.textContent = 'Sent. It should appear in a few seconds.'; }
  catch (e) { m.textContent = e.message; }
}

let lastTab = 'picks';
// ---- Settings: an index of grouped rows (yours, then the administrator's); each row opens its own page. Your pages
// live in #prof and the administrator's in #admin; the header with the way back is shared.
const PAGES = {account: 'Account', notify: 'Notifications', appearance: 'Appearance', league: 'League', layout: 'Layout', players: 'Players', add: 'Add a player',
  emails: 'Player emails', privacy: 'Pick privacy', ranking: 'Standings', names: 'Team names', competition: 'Competition', celebrations: 'Celebrations',
  sending: 'Emails & notifications', cfp: 'College Football Playoff', rules: 'Database rules', backups: 'Backups', archive: 'Season archive', leagues: 'Leagues',
  activity: 'Activity'};
const ADMIN_PAGES = new Set(['players', 'add', 'emails', 'privacy', 'ranking', 'names', 'competition', 'celebrations', 'sending', 'cfp', 'rules', 'backups', 'archive', 'leagues', 'activity']);
/** What each page is for, behind the (i) at its top. */
const PAGE_HELP = {
  account: () => 'Your email is where your reminders before picks lock and your results after each week go.',
  notify: () => 'Choose your own emails and phone notifications. Phone notifications also need to be turned on at the top of this page (on iPhone, open Pick\'Em from your Home Screen first).',
  appearance: () => 'Dark is the original look. Light is easier to read in bright light. Match phone switches between them with your phone\'s own dark mode. Each phone keeps its own choice.',
  league: () => "You're in more than one league. Choose which one this phone shows.",
  layout: () => 'The unfolded iPhone Duo, iPads and computers get two columns: the list on the left and the chosen game on the right. Every phone uses one column.',
  players: () => `The players in ${esc(league)}. Tap \u2026 beside a name to make or change their picks (for someone who sent them to you; each game locks at kickoff), set them aside (they're left off the Scorecard and Standings and get no reminders; their picks are kept), set a new password, rename them (their picks and brackets move with them) or remove them.`,
  add: () => `Creates their login, adds them to ${esc(league)}, then gives you a message with their details to send them. Someone who already has a login in another league keeps their password.`,
  emails: () => 'Where each player\'s results and reminders go. Players can also change their own in Settings.',
  privacy: () => `For ${esc(league)}. Off: everyone sees every pick as soon as it's made. On: each player's picks stay hidden from the others until that game kicks off.`,
  ranking: () => `How ${esc(league)} ranks players for the season. Weekly winners are the same either way. Each change saves straight away.`,
  names: () => `Custom NFL team names for ${esc(league)}. They show on the Picks cards, with the real name underneath; abbreviations, logos, emails and notifications stay the same. Players choose which names they see from the chip on Picks.`,
  competition: () => `Extras for ${esc(league)}. Each one saves straight away.`,
  celebrations: () => `Confetti and a short message for players in ${esc(league)}. Phones set to reduce motion get the message without confetti.`,
  sending: () => 'What goes out to everyone. Each change saves straight away and applies within 15 minutes.',
  cfp: () => 'The CFP page (the NFL | CFP switch at the top): the Top 25, then a bracket challenge for every player. When the bracket is announced, everyone gets an email and a notification.',
  rules: () => 'The database\'s security rules decide who can read and change what. Install the latest after an update to the app.',
  backups: () => `If something goes wrong (picks wiped, a player removed by mistake), put ${esc(league)} back the way it was in one of these copies. Download keeps a copy of every league on your phone or computer too.`,
  archive: () => 'Save a season\'s final standings for good (they show under Past seasons on Standings), or download them as a spreadsheet (CSV).',
  leagues: () => 'Each player only sees the leagues they\'ve been added to. Switch leagues in Settings > League.',
  activity: () => 'Admin changes, password resets and sends from the last 6 months.'};
let setPage = null;
/** Shows the index, or one page with the way back to it. */
function showSetPage() {
  const p = setPage;
  $('#setindex').classList.toggle('hide', !!p);
  document.querySelectorAll('.setpage').forEach(el => el.classList.toggle('hide', el.dataset.page !== p));
  $('#sethead').classList.toggle('hide', !p);
  $('#settitle').textContent = p ? PAGES[p] : '';
  $('#sethelp').classList.toggle('hide', !p || !PAGE_HELP[p]);
  window.scrollTo(0, 0);
  syncBack();
}
function openSettings(page) {
  if (!page || !PAGES[page] || (ADMIN_PAGES.has(page) && !isAdmin())) { openProfile(); return; }
  if (!ADMIN_PAGES.has(page)) { openProfile(page); return; }
  setPage = page; showTab('admin'); showSetPage();
  if (page === 'add') $('#nuuser').focus({preventScroll: true});
}
let rulesState = null;                                 // the database rules: true up to date, false out of date, null not known
/** The small values on the index's rows (your email, notifications on or off...) and, for a new league, a checklist. */
function renderSetValues() {
  const v = (k, txt, warn) => { const el = document.querySelector(`[data-val="${k}"]`); if (el) { el.textContent = txt || ''; el.classList.toggle('warn', !!warn); } };
  v('account', savedEmail || 'Add your email', !savedEmail);
  v('notify', pushOn ? 'On' : pushOn === false ? 'Off' : '');
  v('appearance', THEMES[themeChoice()]);
  v('league', league);
  const admin = isAdmin();
  $('#setadmin').classList.toggle('hide', !admin);
  if (!admin) { $('#setcheck').classList.add('hide'); return; }
  v('players', String(profiles.length));
  v('privacy', lgSettings.hidePicks ? 'Hidden until kickoff' : 'Off');
  v('ranking', rankShort(ranking()).replace(/^Ranked by /, '').replace(/^./, c => c.toUpperCase()));
  v('names', namesCfg().on ? 'On' : 'Off');
  v('sending', ns.paused ? 'Paused' : '', ns.paused);
  v('cfp', cfp.s.on ? 'On' : 'Off');
  v('rules', rulesState === false ? 'Out of date' : signupState ? 'Sign-up is on' : rulesState ? 'Up to date' : '', rulesState === false || !!signupState);
  const bk = backupList(), lastBk = bk.length ? bk[0][1].t : 0;
  v('backups', backups === 'rules' ? 'Needs the latest rules' : !backups || backups === 'offline' ? '' : lastBk ? 'Last ' + ago(lastBk) : 'None yet',
    backups === 'rules' || (backups && typeof backups === 'object' && Date.now() - lastBk > 2 * 86400e3));
  const todo = [{done: profiles.length > 1, label: 'Add your players', page: 'add'}, {done: !!savedEmail, label: 'Add your email', page: 'account'},
    ...(rulesState === null ? [] : [{done: rulesState, label: 'Install the database rules', page: 'rules'}]),
    ...(signupState ? [{done: false, label: 'Switch off public sign-up', page: 'rules'}] : [])];
  const show = todo.some(t => !t.done);
  $('#setcheck').classList.toggle('hide', !show);
  if (show) $('#setchecklist').innerHTML = todo.map(t => `<button type="button" class="setrow${t.done ? ' done' : ''}" data-open="${t.page}">` +
    `${ic(t.done ? 'check' : 'plus')}<span>${esc(t.label)}</span>${t.done ? '<small>Done</small>' : ic('chev-r', 'chev')}</button>`).join('');
}
async function openProfile(page = null) {
  const me = myProfile() || (auth ? auth.user : '');
  $('#pfav').textContent = (me || '?').charAt(0).toUpperCase(); $('#pfav').style.setProperty('--pc', playerColor(me || '?'));
  $('#pfname').textContent = me; $('#pfuser').textContent = '@' + (auth ? auth.user : '');
  $('#dbsel').innerHTML = leagues.map(l => `<option${l === league ? ' selected' : ''}>${esc(l)}</option>`).join('');
  $('#row-league').classList.toggle('hide', leagues.length < 2);
  ['#pfemailmsg', '#pfpassmsg'].forEach(k => { $(k).textContent = ''; $(k).classList.remove('ok'); });
  ['#pfcur', '#pfnew', '#pfnew2', '#pfemailpw'].forEach(k => { $(k).value = ''; });
  hidePasswords();
  $('#pfemailpwrow').classList.add('hide');
  showTab('prof');
  setPage = page && PAGES[page] && !ADMIN_PAGES.has(page) ? page : null; showSetPage();
  renderPush(); loadPrefs();
  $('#layoutsel').value = LS('layout') || 'auto'; checkDuo();
  document.querySelectorAll('#themes input').forEach(i => { i.checked = i.value === themeChoice(); });
  $('#row-layout').classList.toggle('hide', !duoScreen() && !wideScreen() && (LS('layout') || 'auto') === 'auto');   // two-column screens only
  renderSetValues();
  if (isAdmin() && rulesState === null) checkRules(false).then(renderSetValues);
  if (isAdmin()) loadBackups();
  try { savedEmail = (await dbCall('GET', cfg.url + '/emails/' + encodeURIComponent(auth.user))) || ''; $('#pfemail').value = savedEmail; renderSetValues(); } catch (e) { /* offline */ }
}
let savedEmail = '';
/** Changing your email asks for your password; the box for it shows once the email is edited. */
function emailEdited() {
  const changed = $('#pfemail').value.trim() !== savedEmail;
  $('#pfemailpwrow').classList.toggle('hide', !changed);
  return changed;
}
// ---- your own email and notification choices (/prefs/<username>; anything not switched off is on)
let myPrefs = {};
async function loadPrefs() {
  const boxes = document.querySelectorAll('#pfprefs [data-pref]');
  try { myPrefs = (await dbCall('GET', cfg.url + '/prefs/' + encodeURIComponent(auth.user))) || {}; } catch (e) { /* offline or older rules: show everything on */ }
  boxes.forEach(b => { b.checked = myPrefs[b.dataset.pref] !== false; });
}
async function savePref(box) {
  const m = $('#prefmsg'); m.classList.remove('ok'); m.textContent = '';
  const next = {...myPrefs, [box.dataset.pref]: box.checked};
  try { await dbCall('PUT', cfg.url + '/prefs/' + encodeURIComponent(auth.user), next); myPrefs = next; m.classList.add('ok'); m.textContent = 'Saved.'; }
  catch (e) { box.checked = !box.checked; m.textContent = e.status === 401 ? 'Ask the administrator to install the latest database rules.' : friendly(e); }
}
async function saveProfileEmail() {
  const m = $('#pfemailmsg'), pw = $('#pfemailpw').value; m.classList.remove('ok'); m.textContent = '';
  if (!pw) { m.textContent = 'Enter your current password to change your email.'; $('#pfemailpw').focus(); return; }
  $('#pfemailbtn').disabled = true;
  try {
    try { await signIn(auth.user, pw); }                 // proves it's you (and refreshes this device's login)
    catch (e) { throw new Error(/INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD/.test(e.message) ? 'Your current password is wrong.' : friendly(e), {cause: e}); }
    await saveOwnEmail($('#pfemail').value);
    savedEmail = $('#pfemail').value.trim(); emailEdited();
    $('#pfemailpw').value = ''; m.classList.add('ok'); m.textContent = 'Email saved.';
  } catch (e) { m.textContent = e.status ? friendly(e) : e.message; }
  $('#pfemailbtn').disabled = false;
}
async function changePassword() {
  const m = $('#pfpassmsg'), cur = $('#pfcur').value, nw = $('#pfnew').value;
  m.classList.remove('ok');
  if (!cur) { m.textContent = 'Enter your current password.'; return; }
  if (nw.length < 6) { m.textContent = 'The new password needs at least 6 characters.'; return; }
  if (nw !== $('#pfnew2').value) { m.textContent = "The new passwords don't match."; return; }
  $('#pfpassbtn').disabled = true; m.textContent = 'Changing…';
  try {
    let j;
    try {
      j = await authPost('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + encodeURIComponent(cfg.key),
        {email: auth.user + DOMAIN, password: cur, returnSecureToken: true});
    } catch (e) { throw new Error(/INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD/.test(e.message) ? 'Your current password is wrong.' : friendly(e), {cause: e}); }
    const k = await authPost('https://identitytoolkit.googleapis.com/v1/accounts:update?key=' + encodeURIComponent(cfg.key),
      {idToken: j.idToken, password: nw, returnSecureToken: true});
    auth = {user: auth.user, refresh: k.refreshToken || j.refreshToken, id: k.idToken || j.idToken, exp: Date.now() + (+k.expiresIn || 3600) * 1000};
    setLS('auth', auth);
    ['#pfcur', '#pfnew', '#pfnew2'].forEach(x => { $(x).value = ''; });
    m.classList.add('ok'); m.textContent = 'Password changed.';
  } catch (e) { m.textContent = e instanceof AuthError ? friendly(e) : e.message; }
  $('#pfpassbtn').disabled = false;
}

// ---------------------------------------------------------------- picks left
// A count on the Picks tab and the Home Screen icon (the week ESPN is on now), and on the Picks tab, how many games of
// the week on screen are still open and when the next one locks.
/** Picks still to make this week (the week being played, not the one on screen); with all: also how many games are open. */
function picksLeft(all) {
  const me = myProfile();
  if (!me || offseason || !live.key) return all ? {left: 0, open: 0} : 0;
  const list = (wk() === live.key && games.length ? games : live.games).filter(pickable);
  const left = list.filter(g => !picks[`${me}|${live.key}|${g.id}`]).length;
  return all ? {left, open: list.length} : left;
}
const inText = ms => { const m = Math.max(1, Math.round(ms / 60000)), h = Math.floor(m / 60);
  return m < 60 ? `${m}m` : h < 24 ? `${h}h ${m % 60}m` : `${Math.floor(h / 24)}d ${h % 24}h`; };
function updatePicksLeft() {
  if (!active()) return;
  const {left: n, open: o} = picksLeft(true), c = $('#pickcnt'), was = c.dataset.n;
  if (n) rollTo(c, String(n)); else if (o && was !== '0') swapIn(c, '\u2713'); else if (!o) c.textContent = '';
  c.classList.toggle('hide', !n && !o); c.classList.toggle('done', !n && !!o);
  if (was !== undefined && was !== String(n)) replay(c, 'bump');                 // the count changed: a little bounce
  c.dataset.n = n;
  $('#t-picks').setAttribute('aria-label', n ? `Picks, ${n} left to make this week` : 'Picks');
  try { if (navigator.setAppBadge) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {}); } catch (e) { /* not supported */ }
  const open = mine(profile) ? toPick() : [], bar = $('#lockbar');
  if (!open.length) { bar.classList.add('hide'); return; }
  const next = Math.min(...open.map(g => Date.parse(g.date)));
  const close = next - Date.now() < 3 * 3600e3;
  bar.classList.remove('hide'); bar.classList.toggle('soon', close);
  bar.innerHTML = `${ic('clock')}<span><b>${open.length} left</b> \u00B7 ` +
    (close ? `next locks in <b>${inText(next - Date.now())}</b>` : `next locks ${esc(new Date(next).toLocaleString([], {weekday: 'short', hour: 'numeric', minute: '2-digit'}))}`) + '</span>';
}

// ---------------------------------------------------------------- explaining the game
// A first-time card on Picks and on the CFP Bracket (dismissed for good with Got it), and the How it works page
// (the ? in the header), which also opens from the short links on Standings and the CFP pages.
const seen = k => !!LS('seen.' + k + '.' + (auth ? auth.user : ''));
const markSeen = k => setLS('seen.' + k + '.' + (auth ? auth.user : ''), Date.now());

// ---------------------------------------------------------------- celebrations
// Confetti (and for the bigger moments a short message) when a player finishes the week's picks, wins a week, has a
// perfect week, or picks their CFP national champion. Each league's administrator switches them on or off
// (Admin > Celebrations, /leagues/<db>/settings/fx); all are on unless switched off. Each shows once per player
// and phone, and phones set to reduce motion get the message without confetti.
const FX = ['allset', 'won', 'perfect', 'champ', 'season'];
const fxOn = k => ((lgSettings.fx || {})[k]) !== false;
const labelOf = key => { const [, t, w] = key.split('-').map(Number), p = PERIODS.find(x => x.type === t && x.week === w); return p ? p.label : weekLabel(key); };
/** Finishing the week's picks: confetti in the colors of the teams picked, and the all-set card springs in. */
function allSetFx() {
  const key = 'fx.allset.' + wk();
  if (!fxOn('allset') || seen(key)) { replay($('#allset .allset'), 'pop'); return; }
  markSeen(key);
  const colors = [...new Set(games.map(g => teamIn(g.id, picks[pk(profile, g.id)])).filter(Boolean).map(t => t.color))];
  replay($('#allset .allset'), 'pop');
  confetti(colors);
  haptic('success');
}
/** A message in the middle of the screen with confetti: {icon, title, text, colors}. */
function celebrate({icon, title, text, colors, logo}) {
  const box = $('#cele');
  box.innerHTML = `<div class="celebg" data-celeok></div><div class="celebox" role="dialog" aria-modal="true" aria-labelledby="celet">` +
    (logo ? `<img class="celelogo" src="${esc(L(logo))}" alt="">` : `<div class="celeicon" aria-hidden="true">${icon}</div>`) +
    `<h2 id="celet">${esc(title)}</h2><p>${esc(text)}</p><button type="button" class="btn" data-celeok>Nice!</button></div>`;
  box.classList.remove('hide');
  setTimeout(() => { const b = box.querySelector('.btn'); if (b) b.focus(); }, 50);
  confetti(colors, {from: 'center', count: 170});
  syncBack();
}
$('#cele').addEventListener('click', e => {
  if (!e.target.closest('[data-celeok]')) return;
  $('#cele').classList.add('hide'); $('#cele').replaceChildren();
  setTimeout(() => { if (screen === 'app' && mode === 'nfl') renderStandings(); }, 400);   // a celebration that waited its turn
});
/** After the latest week is final: a perfect week, or winning it, gets a celebration (once, and only within a week). */
function weekFx(winners) {
  const me = myProfile(), w = winners.at(-1);
  if (!me || !w || standSeason || mode !== 'nfl' || screen !== 'app' || !$('#cele').classList.contains('hide') || seasonCardDue()) return;
  const list = weekGames(w.key), end = Math.max(0, ...list.map(g => Date.parse(g.date) || 0));
  if (Date.now() - end > 7 * 86400e3 || seen('fx.week.' + w.key)) return;
  let c = 0, n = 0;
  for (const g of list) { const win = winner(g); if (!win || win === 'TIE') continue; n++; if (picks[`${me}|${w.key}|${g.id}`] === win) c++; }
  const perfect = n > 0 && c === n && fxOn('perfect'), won = w.names.includes(me) && fxOn('won');
  if (!perfect && !won) return;
  markSeen('fx.week.' + w.key);
  const others = w.names.filter(x => x !== me), label = labelOf(w.key);
  const colors = [...new Set(list.map(g => { const p = picks[`${me}|${w.key}|${g.id}`]; return p === g.away.abbr ? g.away.color : p === g.home.abbr ? g.home.color : null; }).filter(Boolean))];
  if (perfect) celebrate({icon: '\u{1F4AF}', title: 'Perfect week!', colors,
    text: `You got all ${n} games right in ${label}${w.names.includes(me) ? (others.length ? `, and shared the week with ${others.join(', ')}` : ', and won the week') : ''}.`});
  else celebrate({icon: '\u{1F451}', title: `You won ${label}!`, colors,
    text: `${c} of ${n} right${others.length ? `, tied with ${others.join(', ')}` : w.diff !== undefined ? `, and you won the tiebreaker with ${fmtDiff({d: w.diff})}` : ', the most in the league'}.`});
}
/** The season is over (the Super Bowl is final): the champion gets the trophy, and everyone else a card saying who won
 *  (once each, within three weeks). Waits until every week's results are on the phone, so the champion is right. */
const ordinal = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
const scoreWords = (s, rk) => rk.mode === 'pct' ? `a ${fmtScore(s, 'pct')} Pct since joining` : rk.mode === 'total' ? `${s.score} correct picks` : `${s.score} points`;
/** The season's card is still to come (the Super Bowl just finished): it goes before the week's own celebration. */
function seasonCardDue() {
  if (!fxOn('season') || !seasonOver(season) || seen('fx.season.' + season)) return false;
  return Date.now() - Math.max(0, ...sbGames(season).map(g => Date.parse(g.date) || 0)) <= 21 * 86400e3;
}
function seasonFx() {
  const me = myProfile();
  if (!me || !fxOn('season') || standSeason || mode !== 'nfl' || screen !== 'app' || !$('#cele').classList.contains('hide') || !seasonOver(season)) return;
  const end = Math.max(0, ...sbGames(season).map(g => Date.parse(g.date) || 0));
  if (Date.now() - end > 21 * 86400e3 || seen('fx.season.' + season)) return;
  if (!curWeeks().every(k => weekIsFinal(weekGames(k)))) { loadSeason(false); return; }
  seasonNow();                                          // from every week's results, just loaded
  const champs = champsOf(archives[season]).length ? champsOf(archives[season]) : champions(reign.st);
  if (!champs.length) return;
  markSeen('fx.season.' + season);
  const st = reign.st.filter(s => s.c + s.l), rn = ranks(st), i = st.findIndex(s => s.p === me), row = st[i], gold = ['#ffd76a', '#f59e0b', '#fde68a'];
  if (champs.includes(me)) celebrate({icon: '\u{1F3C6}', colors: gold, title: champs.length > 1 ? `You share the ${season} title!` : `You're the ${season} champion!`,
    text: `You finished first${row ? ` with ${scoreWords(row, ranking())}` : ''}${row && row.won ? ` and ${row.won} week${row.won === 1 ? '' : 's'} won` : ''}.` +
      (extra('defend') ? ' Enjoy the trophy beside your name all next season.' : '')});
  else celebrate({icon: '\u{1F3C6}', colors: gold, title: `${andList(champs)} ${champs.length > 1 ? 'share the' : 'is your'} ${season} ${champs.length > 1 ? 'title' : 'champion'}`,
    text: (row && rn[i] ? `You finished ${ordinal(rn[i])} of ${st.length}. ` : '') + 'See you next season!'});
}
/** The first time a player opens Picks: their league and who's in it, and one button that takes them to their first
 *  pick (where a hint shows them what to tap). Everything else on Picks waits behind it. */
function renderHowto() {
  const box = $('#howto'), show = mine(profile) && !seen('howto') && !offseason;
  box.classList.toggle('hide', !show); $('#picks').classList.toggle('welcoming', show);
  if (!show) return;
  const lead = (computeStandings(seasonWeeks()).st.find(x => x.c + x.l && x.ranked) || {}).p;
  box.innerHTML = `<div class="welcome">${MARK}<h1>Welcome to ${esc(league)}</h1>` +
    `<p>Pick the winner of every game. The most right picks wins the week. ${esc(seasonRule(ranking()))}</p>` +
    `<div class="avs">${profiles.slice(0, 8).map(avHtml).join('')}</div>` +
    `<p class="lede">${profiles.length} player${profiles.length === 1 ? '' : 's'}${lead ? ` \u00B7 ${esc(lead)} leads` : ''}</p>` +
    `<button type="button" class="btn" data-howto="ok">Make your picks</button>` +
    `<div class="center"><button type="button" class="linkbtn" data-help="nfl">How it works</button></div></div>`;
}
async function openHelp(section) {
  await cfpCore().catch(() => {});
  const sch = K ? (K.SCORING[cfp.s.scoring] || K.SCORING.A) : null;
  const hidden = lgSettings.hidePicks;
  openSheet('How it works',
    `<section id="h-nfl"><h4>NFL Pick'Em</h4>` +
    `<p><b>Picking.</b> Each week, tap the team you think will win each game. Tap the other team to change your pick. Picks can be made a week or more ahead.</p>` +
    `<p><b>Locks.</b> Each pick locks when its game kicks off. Until then you can change it as often as you like. A game you don't pick scores nothing.</p>` +
    `<p><b>Points.</b> Every correct pick is one point. A tied game counts for nobody.</p>` +
    `<p id="h-rank"><b>Standings.</b> ${esc(rankHelp(ranking()))} Your league's administrator chooses how the standings rank.</p>` +
    `<p><b>Week winner.</b> Whoever has the most correct picks once every game of the week is final. A tie goes to +/\u2212 for the week: each pick adds the points its team won by or subtracts the points it lost by, and a game you didn't pick counts as a loss by its margin, so skipping never helps. Still tied: they share the week. (The tiebreaker started with Week 12 of 2026; ties before then were shared.) The trophy case counts weeks won, perfect weeks and the longest run of correct picks.</p>` +
    (() => {                                          // the competition extras this league has switched on
      const b = [extra('crown') && '\u{1F451} marks the latest week\'s winner', extra('defend') && '\u{1F3C6} the defending champion',
        extra('lone') && '\u26A1 on the Scorecard is a pick nobody else made (it glows if it wins)', extra('hot') && '\u{1F525} and \u{1F9CA} on Standings are players hot or cold over the last three weeks'].filter(Boolean);
      const w = [extra('race') && 'During the games, the Week race on the Scorecard shows who would win if they ended now, who can still win (counting the +/\u2212 tiebreaker: a tie on correct picks you can no longer win on +/\u2212 puts you out) and what each player needs.',
        extra('awards') && 'Once a week is final, the Weekly awards name the Upset of the week (a winning pick few made) and the Ouch (a pick most of the league got wrong).'].filter(Boolean);
      return b.length || w.length ? `<p><b>Bragging rights.</b> ${b.length ? esc(b.join('; ').replace(/^./, c => c.toUpperCase())) + '. ' : ''}${esc(w.join(' '))}</p>` : '';
    })() +
    (namesCfg().on && Object.keys(teamNames).length ? `<p><b>Team names.</b> Your league has custom team names. ${namesCfg().force && teamNames[namesCfg().force] ? "Your league's administrator has chosen the names everyone sees." : 'Choose which names you see on this phone from the chip on Picks.'} The real name shows in small print underneath, and your picks stay the same whichever names you see.</p>` : '') +
    `<p><b>Seeing other picks.</b> ${hidden ? "In this league, everyone's picks stay hidden until each game kicks off." : "Everyone's picks show on the Scorecard as soon as they're made."} Tap a name on the Scorecard or Standings to compare their picks with yours.</p>` +
    `<p><b>Preseason.</b> Preseason picks count only toward their own rankings, not the season.</p></section>` +
    `<section id="h-cfp"><h4>College Football Playoff bracket</h4>` +
    `<p><b>Before the bracket.</b> Until the 12 playoff teams are announced on Selection Sunday, the Bracket tab shows what the playoff would look like from that week's rankings.</p>` +
    `<p><b>Your bracket.</b> Once the teams are announced, pick the winner of all 11 playoff games, from the first round to the national championship. The teams you pick move on in your bracket, so later games show your winners.</p>` +
    (sch ? `<p><b>Points.</b> ${esc(sch.name)}: ${esc(sch.about)}.</p>` : '') +
    `<p><b>Tiebreaker.</b> Guess the total points both teams will score in the national championship game. If players tie on points, the one with more points still possible ranks higher, then the closest guess.</p>` +
    `<p><b>Lock.</b> Every bracket locks at the first playoff kickoff, and nobody sees anyone else's until then.</p></section>` +
    `<section id="h-phone"><h4>On your phone</h4>` +
    `<p>Add Pick'Em to your Home Screen to open it like an app and get notifications (on iPhone, in Safari: tap Share, then Add to Home Screen). Tap your picture at the top right for Settings, where you choose your emails and notifications.</p>` +
    `<p>Everything updates by itself. To check again, pull down at the top of any page.</p></section>` +
    `<section id="h-faq" class="faq"><h4>Common questions</h4>` + [
      ['I forgot my password', "On the login screen, tap Forgot password? and a reset link goes to the email on your account. No email on it? Ask your league's administrator to set a new password."],
      ['I picked the wrong team', 'Tap the other team, any time before kickoff. To start the week again, tap Clear my picks for this week at the bottom of Picks; Undo brings them back.'],
      ["Why can't I change a pick?", 'Each pick locks when its game kicks off, by the clock on the server, so nobody can pick after the game has started.'],
      ['A score looks wrong', "Scores come from ESPN and update every few seconds during games. Pull down to check again. If a final result is still wrong, tell your league's administrator."],
      ['Who can see my picks?', hidden ? "Everyone in your league, once each game kicks off. Until then they're hidden." : 'Everyone in your league, on the Scorecard, as soon as you make them.'],
      ['How do I stop emails or notifications?', 'Settings, then Notifications. Each kind can be switched off on its own.'],
    ].map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('') +
    `<p class="faqhelp"><b>Something else?</b> Ask your league's administrator${firstAdmin ? ` (${esc(firstAdmin)})` : ''}, or reply to any Pick'Em email.</p>` +
    `<p class="legal"><a href="privacy.html">Privacy</a> · <a href="terms.html">Terms</a></p></section>`);
  const el = section && document.getElementById('h-' + section);
  if (el) el.scrollIntoView({block: 'start'});
}
/** Looking at a week other than this one: say so, with a way back. */
function renderWeekBanner() {
  const bar = $('#wkbanner'), now = PERIODS.findIndex(p => `${season}-${p.type}-${p.week}` === live.key);
  const onTab = mode === 'nfl' && (!$('#picks').classList.contains('hide') || !$('#score').classList.contains('hide'));
  if (!active() || offseason || now < 0 || PERIODS[now] === period || !onTab) { bar.classList.add('hide'); return; }
  const past = PERIODS.indexOf(period) < now;
  bar.innerHTML = `<span>You're looking at <b>${esc(period.label)}</b>${past ? ', an earlier week' : ', a week ahead'}.</span>` +
    `<button type="button" class="btn alt" data-thisweek="${now}">Back to ${esc(PERIODS[now].label)}</button>`;
  bar.classList.remove('hide');
}
let pushOn = null;                                     // notifications are on for this phone (null: not known yet)
/** After your first picks, if there's no email on your account: a place to add one (asked again in 30 days if not now). */
function emailOffer() {
  if (!needEmail || !mine(profile) || !auth || !Object.keys(picks).some(k => k.startsWith(profile + '|'))) return '';
  return `<div class="howto offer"><h3>Add your email</h3><p>For a reminder before picks lock, and your results after each week.</p>` +
    `<div class="addrow"><input id="offeremail" type="email" inputmode="email" autocomplete="email" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Email" placeholder="you@example.com">` +
    `<button type="button" class="btn" data-offer="email">Save</button></div><div class="err" id="offermsg" role="status"></div>` +
    `<button type="button" class="linkbtn" data-offer="emailskip">Not now</button></div>`;
}
/** After your first picks: one offer of reminders before picks lock (or, on iPhone Safari, how to make that possible). */
function remindOffer() {
  if (!mine(profile) || !auth || seen('remind') || !Object.keys(picks).some(k => k.startsWith(profile + '|'))) return '';
  const card = (title, text, buttons) => `<div class="howto offer"><h3>${title}</h3><p>${text}</p><div class="row">${buttons}</div></div>`;
  if (onIOS && !fromHomeScreen())
    return card('Want a reminder before picks lock?', "On iPhone, reminders need Pick'Em on your Home Screen: tap Share, then Add to Home Screen, then open Pick'Em from there.",
      '<button type="button" class="btn alt" data-offer="no">Got it</button>');
  if (!pushSupported() || !vapidKey || pushOn !== false || Notification.permission !== 'default') return '';
  return card('Want a reminder before picks lock?', "Get a notification if you still have picks to make before kickoff, and when each game you picked ends. You can change this in Settings.",
    '<button type="button" class="btn" data-offer="yes">Turn on reminders</button><button type="button" class="btn alt" data-offer="no">No thanks</button>');
}

// ---------------------------------------------------------------- sheets (the week list, comparing picks)
let sheetFrom = null;
function sheetOpen() { return $('#sheet').classList.contains('on'); }
/** Opens the sheet (or, if it's open, puts new content in it). It slides up on a spring; closing slides it down, and
 *  either can be reversed halfway (a transition, not a one-way animation), so a quick close-then-open never sticks. */
function openSheet(title, html) {
  const sh = $('#sheet'), was = sheetOpen();
  if (!was) sheetFrom = document.activeElement;
  $('#sheettitle').textContent = title; $('#sheetbody').innerHTML = html;
  clearTimeout(closeSheet.h);
  sh.classList.remove('hide'); document.body.classList.add('noscroll');
  if (!was) { void sh.offsetWidth; sh.classList.add('on'); }
  $('#sheet .sheetx').focus({preventScroll: true});
  syncBack();
}
function closeSheet() {
  const sh = $('#sheet');
  if (!sheetOpen()) return;
  sheetGame = null;
  if (tnEdit) { tnSave(); tnEdit = null; }                // the team names editor: save what was being typed
  sh.classList.remove('on'); sh.querySelector('.sheetbox').style.transform = '';
  clearTimeout(closeSheet.h);
  closeSheet.h = setTimeout(() => { if (!sheetOpen()) sh.classList.add('hide'); }, 300);
  document.body.classList.remove('noscroll');
  if (sheetFrom && sheetFrom.focus) sheetFrom.focus({preventScroll: true});
  syncBack();
}
// Drag a sheet down by its top (or anywhere, while it's scrolled to the top) to close it: far enough, or a quick flick
const sdrag = {y0: null, dy: 0, v: 0, t: 0};
$('#sheet').addEventListener('touchstart', e => {
  const box = $('#sheet .sheetbox');
  sdrag.y0 = e.touches.length === 1 && (e.target.closest('.sheethead, .grab') || box.scrollTop <= 0) && !e.target.closest('input, select, textarea, .tree, .tw') ? e.touches[0].clientY : null;
  sdrag.dy = 0; sdrag.v = 0; sdrag.t = e.timeStamp;
}, {passive: true});
$('#sheet').addEventListener('touchmove', e => {
  if (sdrag.y0 === null) return;
  const dy = Math.max(0, e.touches[0].clientY - sdrag.y0), dt = Math.max(1, e.timeStamp - sdrag.t);
  sdrag.v = .7 * ((dy - sdrag.dy) / dt) + .3 * sdrag.v; sdrag.dy = dy; sdrag.t = e.timeStamp;   // px per ms, smoothed
  const box = $('#sheet .sheetbox'); box.style.transition = 'none'; box.style.transform = dy ? `translateY(${dy}px)` : '';
}, {passive: true});
$('#sheet').addEventListener('touchend', e => {
  if (sdrag.y0 === null) return;
  const box = $('#sheet .sheetbox'), {dy} = sdrag, fresh = e.timeStamp - sdrag.t < 80;
  sdrag.y0 = null; box.style.transition = '';
  if (dy > 110 || (dy > 24 && fresh && sdrag.v > .45)) closeSheet(); else box.style.transform = '';
});

// ---- Search: one box for pages, settings, weeks, this week's teams and players (Settings > Search on a phone; the
// magnifier at the top on a wider screen; / or Ctrl+K / Cmd+K on a keyboard). Plus keyboard shortcuts, hinted on hover.
const SEARCH_WORDS = {account: 'email password login', notify: 'notifications reminders alerts push email', appearance: 'theme dark light mode colors night day', league: 'switch database',
  layout: 'columns duo ipad', players: 'people members list set aside password rename remove', add: 'invite new player login create',
  emails: 'addresses', privacy: 'hide hidden picks kickoff', ranking: 'rank tiebreaker percent', names: 'team names nicknames custom',
  competition: 'crown streak upset awards race', celebrations: 'confetti', sending: 'reminders send results pause', cfp: 'college bracket',
  rules: 'database firebase security', backups: 'restore undo copy download', archive: 'season history', leagues: 'database new league', activity: 'log history who'};
const keyboardish = () => matchMedia('(hover: hover) and (pointer: fine)').matches;
function searchItems() {
  const items = [], add = (label, hint, fn, more = {}) => items.push({label, hint, fn, ...more});
  const nfl = fn => () => { if (mode !== 'nfl') setMode('nfl'); fn(); };
  add('Picks', 'Page', nfl(() => $('#t-picks').click()), {words: 'pick games make', key: '2'});
  add('Scorecard', 'Page', nfl(() => showTab('score')), {words: 'scores results week', key: '3'});
  add('Standings', 'Page', nfl(() => showTab('stand')), {words: 'leaderboard rank season table', key: '4'});
  add('Live', 'Page', nfl(() => { liveGame = null; showTab('live'); }), {words: 'scores now playing', key: '1'});
  if (cfp.s.on) add('College Football Playoff', 'Page', () => setMode('cfp'), {words: 'cfp bracket college top 25'});
  add('Settings', 'Page', () => openProfile(), {words: 'profile account', key: ','});
  add('How it works', 'Help', () => openHelp(''), {words: 'help rules scoring points faq questions tiebreaker lock'});
  if (keyboardish()) add('Keyboard shortcuts', 'Help', showShortcuts, {words: 'keys', key: '?'});
  for (const [k, name] of Object.entries(PAGES)) {
    if ((ADMIN_PAGES.has(k) && !isAdmin()) || (k === 'league' && leagues.length < 2) || (k === 'layout' && $('#row-layout').classList.contains('hide'))) continue;
    add(name, ADMIN_PAGES.has(k) ? 'League admin' : 'Settings', () => openSettings(k), {words: SEARCH_WORDS[k] || ''});
  }
  for (const g of games) for (const side of ['away', 'home']) {
    const t = g[side], o = g[side === 'away' ? 'home' : 'away'], d = new Date(g.date);
    add(nameOf(t).name, `${side === 'away' ? 'at' : 'vs'} ${nameOf(o).name}` + (isNaN(d) ? '' : ' · ' + d.toLocaleDateString([], {weekday: 'short'})),
      nfl(() => openMatchup(g.id)), {words: `${t.abbr} ${t.name} team game`, team: t});
  }
  const me = myProfile();
  if (me) for (const p of profiles) if (p !== me) add(p, 'Compare picks with you', () => openCompare(p, wk()), {words: 'player compare vs', player: p});
  PERIODS.forEach((p, i) => add(p.label, `${season}` + (`${season}-${p.type}-${p.week}` === live.key ? ' · this week' : ''),
    nfl(() => { setPeriod(i, i > PERIODS.indexOf(period) ? 1 : -1); showTab('picks'); }), {words: 'week jump', week: true}));
  return items;
}
function searchScore(it, q) {
  const L = it.label.toLowerCase(), W = (it.words || '').toLowerCase();
  if (L === q) return 5;
  if (L.startsWith(q)) return 4;
  if (L.split(/[\s.'-]+/).some(w => w.startsWith(q))) return 3;
  if (W.split(/\s+/).some(w => w.startsWith(q))) return 2;
  if (L.includes(q)) return 1.5;
  return q.split(/\s+/).every(w => L.includes(w) || W.includes(w)) ? 1 : 0;
}
let searchList = [];
function renderSearch() {
  const q = ($('#srchin') || {}).value.trim().toLowerCase(), all = searchItems();
  searchList = q ? all.map((it, i) => ({it, s: searchScore(it, q) - i / 1e4})).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 30).map(x => x.it)
    : all.filter(it => !it.week && !it.team && !it.player).slice(0, 12);
  $('#srchres').innerHTML = searchList.length ? searchList.map((it, i) =>
    `<li><button type="button" class="srow" data-sr="${i}">` +
    (it.team && it.team.logo ? `<img src="${esc(L(it.team.logo))}" alt="" loading="lazy">` : it.player ? avHtml(it.player) : ic(it.week ? 'clock' : it.hint === 'Page' ? 'chev-r' : it.hint === 'Help' ? 'help' : 'more')) +
    `<span class="srl"><b>${esc(it.label)}</b><small>${esc(it.hint)}</small></span>${it.key && keyboardish() ? `<kbd>${esc(it.key)}</kbd>` : ''}</button></li>`).join('')
    : `<li class="muted srnone">Nothing called "${esc(q)}". Try a team, a week, a player or a setting.</li>`;
}
function openSearch() {
  if (screen !== 'app') return;
  openSheet('Search', `<div class="srch">${ic('search')}<input id="srchin" type="search" placeholder="Pages, settings, weeks, teams, players" aria-label="Search" ` +
    `autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go" aria-controls="srchres"></div>` +
    `<ul class="srchres" id="srchres" aria-label="Results"></ul>` + (keyboardish() ? '<p class="kbdhint"><kbd>↑</kbd><kbd>↓</kbd> to move, <kbd>Enter</kbd> to open, <kbd>Esc</kbd> to close</p>' : ''));
  renderSearch();
  $('#srchin').focus();
}
function runSearch(i) {
  const it = searchList[i];
  if (!it) return;
  const opensSheet = /^(How it works|Keyboard shortcuts)$/.test(it.label) || it.team || it.player;
  if (!opensSheet) closeSheet();
  it.fn();
}
$('#sheet').addEventListener('input', e => { if (e.target.id === 'srchin') renderSearch(); });
$('#sheet').addEventListener('keydown', e => {
  if (!$('#srchres')) return;
  const rows = [...document.querySelectorAll('#srchres .srow')], at = rows.indexOf(document.activeElement);
  if (e.target.id === 'srchin' && enterKey(e)) { e.preventDefault(); runSearch(0); return; }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!rows.length || (e.target.id !== 'srchin' && at < 0)) return;
    e.preventDefault();
    const n = e.key === 'ArrowDown' ? at + 1 : at - 1;
    if (n < 0) $('#srchin').focus(); else rows[Math.min(n, rows.length - 1)].focus();
  }
});
$('#sheet').addEventListener('click', e => { const r = e.target.closest('[data-sr]'); if (r) runSearch(+r.dataset.sr); });
$('#srchbtn').onclick = openSearch;
$('#setsearch').onclick = openSearch;

const SHORTCUTS = [['/', 'Search (also Ctrl+K or ⌘K)'], ['1 2 3 4', 'The tabs along the bottom, left to right'], ['[ ]', 'The week before or after'],
  ['T', 'This week’s picks'], ['R', 'Check for new scores and picks'], [',', 'Settings'], ['← →', 'One at a time: the game before or after'], ['Esc', 'Close what’s open'], ['?', 'This list']];
function showShortcuts() {
  openSheet('Keyboard shortcuts', `<dl class="keys">${SHORTCUTS.map(([k, what]) => `<dt>${k.split(' ').map(x => `<kbd>${esc(x)}</kbd>`).join(' ')}</dt><dd>${esc(what)}</dd>`).join('')}</dl>`);
}
document.addEventListener('keydown', e => {
  if (screen !== 'app' || e.defaultPrevented || e.isComposing || $('#ask').open) return;
  if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); if (sheetOpen() && $('#srchin')) $('#srchin').focus(); else openSearch(); return; }
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input, select, textarea, [contenteditable]') || sheetOpen()) return;
  const tabs = [...document.querySelectorAll('.tabbar .tabs:not(.hide) [role=tab]')].filter(b => !b.classList.contains('hide'));
  const nflOnly = f => () => { if (mode === 'nfl') f(); };
  const act = {'/': openSearch, '?': showShortcuts, ',': () => openProfile(), t: goHome, T: goHome, r: refreshNow, R: refreshNow,
    '[': nflOnly(() => $('#wkprev').click()), ']': nflOnly(() => $('#wknext').click()),
    1: () => tabs[0] && tabs[0].click(), 2: () => tabs[1] && tabs[1].click(), 3: () => tabs[2] && tabs[2].click(), 4: () => tabs[3] && tabs[3].click()}[e.key];
  if (act) { e.preventDefault(); act(); }
});
/** On a computer, hovering a button says its shortcut. */
function keyHints() {
  if (!keyboardish()) return;
  const hint = (sel, label, keys) => { const b = $(sel); if (b) { b.title = `${label} (${keys})`; b.setAttribute('aria-keyshortcuts', keys.replace(/ or /g, ' ')); } };
  ['#t-live', '#t-picks', '#t-score', '#t-stand'].forEach((id, i) => hint(id, $(id).textContent.trim(), String(i + 1)));
  ['#c-live', '#c-top', '#c-br', '#c-lb'].forEach((id, i) => hint(id, $(id).textContent.trim(), String(i + 1)));
  hint('#wkprev', 'Previous week', '['); hint('#wknext', 'Next week', ']'); hint('#acctbtn', 'Settings', ',');
  hint('#srchbtn', 'Search', '/ or Ctrl+K'); hint('#brandbtn', "This week's picks", 'T');
}
keyHints();

// ---- Back (Android's back button and gesture, a browser's or mouse's back button) closes what's on top, one thing at a
// time, instead of leaving Pick'Em: the question, the sheet, a Settings page, Settings, a game, then the other tabs go
// back to Picks. While there's something to close, one extra history entry stands in front of the page; Back uses it up,
// closes one thing and puts it back if there's more. Closing things with their own buttons takes the entry away again.
function backStep(run) {
  const go = f => { if (run) f(); return true; };
  if (screen !== 'app') return false;
  if ($('#ask').open) return go(() => ask.done(false));
  if (!$('#cele').classList.contains('hide')) return go(() => { $('#cele').classList.add('hide'); $('#cele').replaceChildren(); });
  if (sheetOpen()) return go(closeSheet);
  const tab = TABS.find(n => !$('#' + n).classList.contains('hide'));
  if ((tab === 'prof' || tab === 'admin') && setPage) return go(() => openProfile());   // a Settings page: back to Settings
  if (tab === 'prof') return go(() => showTab(lastTab || 'picks'));
  if (mode === 'cfp') {
    if (clive.game && !isDuo) return go(() => { clive.game = null; renderCfp(); });
    return go(() => setMode('nfl'));
  }
  if (tab === 'live' && liveGame && !isDuo) return go(() => { liveGame = null; renderLive(); });
  if (tab && tab !== 'picks') return go(() => { $('#t-picks').click(); });
  return false;
}
function syncBack() {
  if (back.skip) return;                               // our own Back is on its way: look again once it lands
  const want = backStep(false);
  if (want && !back.guard) { history.pushState({pickem: 'back'}, ''); back.guard = true; }
  else if (!want && back.guard) { back.guard = false; back.skip++; history.back(); }
}
addEventListener('popstate', () => {
  if (back.skip) { back.skip--; syncBack(); return; }
  if (!back.guard) return;                             // not ours (an entry left from before a reload): nothing to close
  back.guard = false;
  backStep(true);
  syncBack();
});
// Most changes come from a tap or a key: look again just after each (the functions above also call it themselves)
['click', 'keyup'].forEach(t => document.addEventListener(t, () => setTimeout(syncBack), true));

// ---- team names: the chip at the top (NFL page) and choosing which names you see on this phone
function updateNamesChip() {
  const b = $('#namesbtn');
  if (!b) return;
  const c = namesCfg(), show = screen === 'app' && mode === 'nfl' && !!league && !!c.on && Object.keys(teamNames).length > 0;
  b.classList.toggle('hide', !show);
  if (!show) return;
  const id = namesNow(), forced = !!(c.force && teamNames[c.force]), label = id ? teamNames[id].name : 'Regular';
  b.innerHTML = `<span>${esc(label)}</span>${ic(forced ? 'lock' : 'chev-d')}`;
  b.classList.toggle('locked', forced);
  b.setAttribute('aria-label', `Team names: ${label}` + (forced ? ', chosen by your league for everyone' : '. Change'));
}
function openNamesPicker() {
  const c = namesCfg();
  if (c.force && teamNames[c.force]) { toast("Your league's administrator has set the team names for everyone."); return; }
  const mineNow = myNames(), cur = mineNow === 'regular' ? 'regular' : mineNow && teamNames[mineNow] ? mineNow : '';
  const ids = Object.keys(teamNames).sort((a, b) => cmp(teamNames[a].name, teamNames[b].name));
  const def = c.def && teamNames[c.def] ? teamNames[c.def].name : 'Regular names';
  const opt = (val, label, sub) => `<button type="button" class="nopt${cur === val ? ' on' : ''}" data-names="${esc(val)}" aria-pressed="${cur === val}">` +
    `<span><b>${esc(label)}</b><small>${esc(sub)}</small></span>${cur === val ? '<i aria-hidden="true">\u2713</i>' : ''}</button>`;
  openSheet('Team names', `<p class="muted">Choose the team names you see on this phone. Your picks stay the same whichever you choose.</p><div class="nopts">` +
    opt('', `League default: ${def}`, 'Changes if your league changes its default') + opt('regular', 'Regular names', 'The real team names') +
    ids.map(id => opt(id, teamNames[id].name, `${renamed(id)} of 32 teams renamed`)).join('') + '</div>');
}
function chooseNames(val) {
  setLS(myNamesKey(), val || null);
  closeSheet(); render();
  const id = namesNow();
  toast('Team names: ' + (id ? teamNames[id].name : 'Regular names'));
}
$('#namesbtn').onclick = openNamesPicker;

// ---- Admin > Team names: the profiles, the league default, making everyone use one, and the switch
const NFL_TEAMS = NFL_DIVISIONS.flatMap(([div, abbrs]) => abbrs.map(abbr => ({abbr, div})));
let nflTeams = LS('nflTeams') || {};                  // abbr -> {name, logo, color}, from ESPN's list of teams
async function loadNflTeams() {
  if (Object.keys(nflTeams).length >= 32 && Date.now() - (LS('nflTeamsAt') || 0) < 30 * 86400e3) return;
  try {
    const j = await (await fetch(ESPN_NFL + '/teams')).json();
    for (const {team: t} of ((((j.sports || [])[0] || {}).leagues || [])[0] || {}).teams || [])
      nflTeams[t.abbreviation] = {name: t.displayName, logo: teamLogo(((t.logos || [])[0] || {}).href || ''), color: teamColor(t.color, t.alternateColor)};
    setLS('nflTeams', nflTeams); setLS('nflTeamsAt', Date.now());
  } catch (e) { /* offline: the abbreviations and ESPN's logo addresses still work */ }
}
const nflLogo = abbr => (nflTeams[abbr] || {}).logo || teamLogo(`https://a.espncdn.com/i/teamlogos/nfl/500/${abbr.toLowerCase()}.png`);
function renderNamesAdmin() {
  if (!isAdmin() || !$('#tnbox')) return;
  const c = namesCfg(), ids = Object.keys(teamNames).sort((a, b) => cmp(teamNames[a].name, teamNames[b].name));
  $('#tnlg').textContent = league;
  if (!$('#tn-on').disabled) $('#tn-on').checked = !!c.on;
  $('#tnlist').innerHTML = ids.map(id => `<li><span class="nm">${esc(teamNames[id].name)}<small>${renamed(id)} of 32 teams renamed</small></span>` +
    `<button type="button" class="btn alt" data-tnedit="${esc(id)}">Edit names</button>` +
    `<button type="button" class="x key" data-tnren="${esc(id)}" aria-label="Rename ${esc(teamNames[id].name)}" title="Rename">&#9998;</button>` +
    `<button type="button" class="x key" data-tndup="${esc(id)}" aria-label="Duplicate ${esc(teamNames[id].name)}" title="Duplicate">&#10697;</button>` +
    `<button type="button" class="x" data-tndel="${esc(id)}" aria-label="Delete ${esc(teamNames[id].name)}" title="Delete">&times;</button></li>`).join('')
    || '<li class="muted">No naming profiles yet. Make one below.</li>';
  const opts = (first, sel) => `<option value="">${first}</option>` + ids.map(id => `<option value="${esc(id)}"${id === sel ? ' selected' : ''}>${esc(teamNames[id].name)}</option>`).join('');
  $('#tndef').innerHTML = opts('Regular names', c.def && teamNames[c.def] ? c.def : '');
  $('#tnforce').innerHTML = opts('Nobody: players choose their own', c.force && teamNames[c.force] ? c.force : '');
}
const tnErr = e => new Error(e.status >= 400 && e.status < 500 ? 'The database refused the change. Install the latest database rules (Settings > Database rules), then try again.' : friendly(e), {cause: e});
async function tnCall(method, path, body) {
  try { return await dbCall(method, dbBase() + path, body); } catch (e) { throw tnErr(e); }
}
async function saveNamesCfg(change, what) {
  const m = $('#tnmsg'), lg = league, next = {on: false, def: '', force: '', ...namesCfg(), ...change};
  m.classList.remove('ok'); m.textContent = 'Saving\u2026';
  try {
    await tnCall('PUT', '/settings/names', next);
    if (lg === league) { lgSettings = {...lgSettings, names: next}; setlsl(lg, 'settings', lgSettings); }
    m.classList.add('ok'); m.textContent = 'Saved.';
    adminLog(`${what} in ${lg}`);
    render(); renderNamesAdmin();
  } catch (e) { m.textContent = e.message; renderNamesAdmin(); }
}
async function newNamesProfile(from) {
  const m = $('#tnmsg'), name = from ? `${teamNames[from].name} (copy)` : $('#tnnew').value.trim();
  if (!name) { m.classList.remove('ok'); m.textContent = 'Type a name for the profile first.'; $('#tnnew').focus(); return; }
  const id = 'p' + Date.now().toString(36), rec = {name, at: Date.now(), ...(from ? {teams: {...(teamNames[from].teams || {})}} : {})};
  try {
    await tnCall('PUT', '/names/' + id, rec);
    teamNames = {...teamNames, [id]: rec}; setlsl(league, 'names', teamNames);
    $('#tnnew').value = ''; m.classList.add('ok'); m.textContent = from ? `Made "${name}".` : '';
    adminLog(`${from ? 'Duplicated' : 'Made'} the naming profile "${name}" in ${league}`);
    renderNamesAdmin(); render();
    if (!from) openTeamEditor(id);
  } catch (e) { m.classList.remove('ok'); m.textContent = e.message; }
}
async function renameNamesProfile(id) {
  const r = await ask('Rename these team names', '', {ok: 'Rename', field: {label: 'Name', value: teamNames[id].name, check: v => v ? '' : 'Enter a name.'}});
  const to = r ? r.value.slice(0, 200) : '';
  if (!to || to === teamNames[id].name) return;
  try {
    await tnCall('PUT', `/names/${id}/name`, to);
    teamNames[id] = {...teamNames[id], name: to}; setlsl(league, 'names', teamNames);
    adminLog(`Renamed a naming profile to "${to}" in ${league}`); renderNamesAdmin(); render();
  } catch (e) { $('#tnmsg').classList.remove('ok'); $('#tnmsg').textContent = e.message; }
}
async function deleteNamesProfile(id) {
  const name = teamNames[id].name, c = namesCfg();
  if (!await ask(`Delete "${name}"?`, 'Players using these team names go back to the league default.', {ok: 'Delete', danger: true})) return;
  try {
    await tnCall('DELETE', '/names/' + id);
    const rest = {...teamNames}; delete rest[id]; teamNames = rest; setlsl(league, 'names', teamNames);
    adminLog(`Deleted the naming profile "${name}" in ${league}`);
    if (c.def === id || c.force === id) await saveNamesCfg({...(c.def === id ? {def: ''} : {}), ...(c.force === id ? {force: ''} : {})}, 'Cleared a deleted naming profile from the team names settings');
    renderNamesAdmin(); render();
  } catch (e) { $('#tnmsg').classList.remove('ok'); $('#tnmsg').textContent = e.message; }
}
// The one-team-at-a-time editor: every NFL team by division, shown by its logo only (no name or abbreviation), a box
// for its custom name (saved as you type; blank keeps the real name), and Back and Next.
let tnEdit = null, tnTimer = 0;
function openTeamEditor(id, i = 0) {
  tnEdit = {id, i, pending: null};
  loadNflTeams().then(() => { if (tnEdit && tnEdit.id === id && sheetOpen()) tnShow(false); });
  openSheet(teamNames[id].name, tnHtml());
  setTimeout(() => { const f = $('#tnin'); if (f) f.focus(); }, 60);
}
function tnHtml() {
  const {id, i} = tnEdit, tm = NFL_TEAMS[i], info = nflTeams[tm.abbr] || {}, real = info.name || tm.abbr;
  const val = String((((teamNames[id] || {}).teams) || {})[tm.abbr] || '');
  return `<div class="tned" style="--c:${esc(info.color || '#334155')}">` +
    `<div class="tnpos"><b>${esc(tm.div)}</b><span id="tnof">${i + 1} of 32</span></div><progress class="wzbar" aria-labelledby="tnof" max="32" value="${i + 1}"></progress>` +
    `<div class="tnteam" data-abbr="${esc(tm.abbr)}"><img src="${esc(L(nflLogo(tm.abbr)))}" alt="${esc(real)}"></div>` +    // just the logo
    `<label for="tnin" class="tnlabel">Custom name</label>` +
    `<input id="tnin" type="text" value="${esc(val)}" placeholder="Blank keeps the real name" autocomplete="off" autocapitalize="words" enterkeyhint="${i === 31 ? 'done' : 'next'}">` +
    `<p class="tnsave" id="tnsave" role="status"></p>` +
    `<div class="row tnnav"><button type="button" class="btn alt" data-tnstep="-1"${i === 0 ? ' disabled' : ''}>&#8249; Back</button>` +
    `<button type="button" class="btn" data-tnstep="1">${i === 31 ? 'Done' : 'Next &#8250;'}</button></div></div>`;
}
function tnShow(focus = true) {
  $('#sheetbody').innerHTML = tnHtml();
  if (focus) { const f = $('#tnin'); if (f) f.focus(); }
}
/** Saves the team being typed (now, or after a short pause while typing). Blank removes the custom name. */
async function tnSave() {
  clearTimeout(tnTimer);
  const p = tnEdit && tnEdit.pending;
  if (!p) return;
  tnEdit.pending = null;
  const {id, abbr, value} = p, v = value.trim(), msg = $('#tnsave');
  const teams = {...((teamNames[id] || {}).teams || {})};
  if (v) teams[abbr] = v; else delete teams[abbr];
  teamNames = {...teamNames, [id]: {...teamNames[id], teams}}; setlsl(league, 'names', teamNames);
  try {
    await tnCall(v ? 'PUT' : 'DELETE', `/names/${id}/teams/${abbr}`, v ? v : undefined);
    if (msg && tnEdit && NFL_TEAMS[tnEdit.i].abbr === abbr) msg.textContent = v ? 'Saved.' : 'Saved: the real name is used.';
    render(); renderNamesAdmin();
  } catch (e) { if (msg) { msg.textContent = e.message; msg.classList.add('bad'); } }
}
function tnStep(step) {
  if (!tnEdit) return;
  tnSave();
  const j = tnEdit.i + step;
  if (j >= 32) { tnEdit = null; closeSheet(); toast('Team names saved'); return; }
  if (j < 0) return;
  tnEdit.i = j; tnShow();
}
$('#sheet').addEventListener('input', e => {
  if (e.target.id !== 'tnin' || !tnEdit) return;
  tnEdit.pending = {id: tnEdit.id, abbr: NFL_TEAMS[tnEdit.i].abbr, value: e.target.value};
  $('#tnsave').textContent = ''; clearTimeout(tnTimer); tnTimer = setTimeout(tnSave, 600);
});
$('#sheet').addEventListener('keydown', e => { if (enterKey(e) && e.target.id === 'tnin') { e.preventDefault(); tnStep(1); } });
$('#tnbox').addEventListener('click', e => {
  const t = e.target.closest('[data-tnedit],[data-tnren],[data-tndup],[data-tndel],#tnadd');
  if (!t) return;
  if (t.id === 'tnadd') newNamesProfile();
  else if (t.dataset.tnedit) openTeamEditor(t.dataset.tnedit);
  else if (t.dataset.tnren) renameNamesProfile(t.dataset.tnren);
  else if (t.dataset.tndup) newNamesProfile(t.dataset.tndup);
  else if (t.dataset.tndel) deleteNamesProfile(t.dataset.tndel);
});
$('#tnnew').addEventListener('keydown', e => { if (enterKey(e)) newNamesProfile(); });
$('#tn-on').addEventListener('change', e => saveNamesCfg({on: e.target.checked}, `${e.target.checked ? 'Turned on' : 'Turned off'} custom team names`));
$('#tndef').addEventListener('change', e => saveNamesCfg({def: e.target.value}, `Set the league's default team names to "${e.target.value ? teamNames[e.target.value].name : 'Regular names'}"`));
$('#tnforce').addEventListener('change', e => saveNamesCfg({force: e.target.value}, e.target.value ? `Made everyone use the team names "${teamNames[e.target.value].name}"` : 'Let players choose their own team names'));

// ---- jump to any week: tap the week's name for the whole season, or swipe sideways on Picks or the Scorecard
function openWeekList() {
  const groups = [['Preseason', 1], ['Regular season', 2], ['Playoffs', 3]], me = myProfile();
  const mineWeeks = new Set(Object.keys(picks).filter(k => me && k.startsWith(me + '|')).map(k => k.split('|')[1]));
  const html = groups.map(([name, type]) => {
    const ps = PERIODS.filter(p => p.type === type);
    if (!ps.length) return '';
    return `<h4>${name}</h4><div class="wkgrid${type === 2 ? ' reg' : ''}">` + ps.map(p => {
      const key = `${season}-${p.type}-${p.week}`, label = type === 2 ? String(p.week) : p.label.replace('Conference Championship', 'Conf. Championship');
      return `<button type="button" data-jump="${PERIODS.indexOf(p)}" class="${p === period ? 'on' : ''}${key === live.key ? ' now' : ''}" aria-label="${esc(type === 2 ? p.label : label)}${key === live.key ? ', this week' : ''}${mineWeeks.has(key) ? ', you have picks' : ''}">` +
        `${esc(label)}${mineWeeks.has(key) ? '<i class="dot"></i>' : ''}</button>`;
    }).join('') + '</div>';
  }).join('');
  openSheet(`${season} season`, html + '<p class="muted" style="font-size:12px;margin:12px 2px 0">The outlined week is this week. A dot means you have picks in it.</p>');
}
let swipe = null;
function swipeStart(e) {
  const t = e.touches[0], tw = e.target.closest('.tw');
  const onTab = !$('#picks').classList.contains('hide') || !$('#score').classList.contains('hide');
  const blocked = (tw && tw.scrollWidth > tw.clientWidth + 2) || e.target.closest('.tree, .dlist, input, select, textarea, .wkchart, .rv, details.more');
  swipe = e.touches.length === 1 && mode === 'nfl' && onTab && !blocked
    ? {x: t.clientX, y: t.clientY, at: Date.now(), wz: !!e.target.closest('#games .wz')} : null;
}
/** One at a time: the game's teams follow your finger sideways. */
function swipeMove(e) {
  if (!swipe || !swipe.wz || reduced()) return;
  const t = e.touches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y, el = $('#games .wzteams');
  if (!el || Math.abs(dy) > Math.abs(dx)) return;
  el.style.transition = 'none'; el.style.transform = `translateX(${dx * .45}px)`; el.style.opacity = String(1 - Math.min(.5, Math.abs(dx) / 600));
}
function swipeEnd(e) {
  if (!swipe) return;
  const t = e.changedTouches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
  const go = Date.now() - swipe.at < 900 && Math.abs(dx) > 60 && Math.abs(dy) < Math.max(45, Math.abs(dx) * .6);
  if (swipe.wz) {                                     // One at a time: the game before or after (this week's games, not weeks)
    const moved = go && wzGo(dx < 0 ? 1 : -1), el = $('#games .wzteams');
    if (!moved && el) { el.style.transition = ''; el.style.transform = ''; el.style.opacity = ''; }
  } else if (go && Math.abs(dy) < 45) {
    const i = PERIODS.indexOf(period) + (dx < 0 ? 1 : -1);
    if (i >= 0 && i < PERIODS.length) setPeriod(i, dx < 0 ? 1 : -1);
  }
  swipe = null;
}

// ---- compare: someone's picks next to yours, how often you agree, and who was right when you didn't
const resultOf = (ab, g) => !ab ? 'N' : g.state !== 'post' ? 'P' : winner(g) === 'TIE' ? 'T' : ab === winner(g) ? 'W' : 'L';
function compareHtml(other, key) {
  const me = myProfile(), weeks = allWeeks().filter(k => weekGames(k).length);
  let both = 0, same = 0, mine2 = 0, theirs = 0;
  for (const k of weeks) for (const g of weekGames(k)) {
    const a = picks[`${me}|${k}|${g.id}`], b = picks[`${other}|${k}|${g.id}`];
    if (!a || !b) continue;
    both++;
    if (a === b) { same++; continue; }
    const w = winner(g);
    if (w === a) mine2++; else if (w === b) theirs++;
  }
  const {st} = computeStandings(seasonWeeks()), rec = n => { const s = st.find(x => x.p === n); return s ? `${s.c}-${s.l}` : '0-0'; };
  const i = Math.max(0, weeks.indexOf(key)), k = weeks[i];
  let html = `<div class="tiles"><div class="tile"><span>You${badges(me)}</span><b>${rec(me)}</b></div><div class="tile"><span>${esc(other)}${badges(other)}</span><b>${rec(other)}</b></div>` +
    `<div class="tile"><span>Picked the same</span><b>${both ? Math.round(same / both * 100) + '%' : '\u2014'}</b><small>of ${both} game${both === 1 ? '' : 's'} you both picked</small></div>` +
    `<div class="tile"><span>When you differed</span><b>${mine2}\u2013${theirs}</b><small>right: you \u2013 ${esc(other)}</small></div></div>`;
  if (!k) return html + '<p class="muted">No picks to compare yet this season.</p>';
  const rows = weekGames(k).map(g => {
    const a = picks[`${me}|${k}|${g.id}`], b = picks[`${other}|${k}|${g.id}`];
    const cell = (ab, hid) => ab ? pickCell(g, ab, resultOf(ab, g)) : `<td class="none">${hid ? '<span aria-hidden="true">&#128274;</span><span class="sr">Hidden until kickoff</span>' : '<span aria-hidden="true">\u2014</span><span class="sr">No pick</span>'}</td>`;
    return `<tr${a && b && a !== b ? ' class="diff"' : ''}><td class="gm" role="rowheader">${gameCell(g)}</td>${cell(a)}${cell(b, hidden[`${other}|${k}|${g.id}`])}</tr>`;
  }).join('');
  const label = (PERIODS.find(p => `${season}-${p.type}-${p.week}` === k) || {}).label || weekLabel(k);
  return html + `<div class="wkpick"><button type="button" class="iconbtn" data-cwk="${i - 1}" aria-label="Earlier week"${i <= 0 ? ' disabled' : ''}>\u2039</button>` +
    `<div><b>${esc(label)}</b><span>Highlighted: games you picked differently</span></div>` +
    `<button type="button" class="iconbtn" data-cwk="${i + 1}" aria-label="Later week"${i >= weeks.length - 1 ? ' disabled' : ''}>\u203A</button></div>` +
    `<div class="tw" style="margin:10px 0 0"><table class="cmpt"><thead><tr><th>Game</th><th>You</th><th>${esc(other)}</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
let comparing = null;
function openCompare(other, key) {
  if (!myProfile() || other === myProfile()) return;
  const weeks = allWeeks().filter(k => weekGames(k).length);
  comparing = {other, key: weeks.includes(key) ? key : weeks.at(-1)};
  openSheet(`You vs ${other}`, compareHtml(other, comparing.key));
}

// ---------------------------------------------------------------- wiring
$('#games').addEventListener('click', e => {
  if (e.target.closest('[data-tipx]')) { markSeen('locktip'); renderPicks(); return; }
  const nav = e.target.closest('[data-wznav]');
  if (nav) { if (!nav.disabled) wzGo(+nav.dataset.wznav); return; }
  const act = e.target.closest('[data-act]');
  if (act) {
    if (act.dataset.act === 'clear') clearAll();
    return;
  }
  const mu = e.target.closest('[data-matchup]');
  if (mu) { openMatchup(mu.dataset.matchup); return; }
  const rvb = e.target.closest('[data-rv]'); if (rvb) { rvGo(rvIds.indexOf(rvAt) + +rvb.dataset.rv); return; }
  const rvd = e.target.closest('[data-rvdot]'); if (rvd) { rvGo(+rvd.dataset.rvdot); return; }
  const rt = e.target.closest('.rvteam');
  if (rt) {                                            // your picks, game by game: switch to the other team (before kickoff)
    if (rt.tagName !== 'BUTTON' || rt.classList.contains('sel')) return;
    haptic();
    justPicked = rt.dataset.g + '|' + rt.dataset.t;
    pick(rt.dataset.g, rt.dataset.t);
    return;
  }
  const dr = e.target.closest('[data-dg]');
  if (dr) { duoSel = dr.dataset.dg; renderPicks(); return; }
  const b = e.target.closest('.team, .wzteam');
  if (!b) return;
  const had = picks[pk(profile, b.dataset.g)];
  if (isDuo) {
    if (!b.classList.contains('wzteam')) return;          // locked games on the right are just for show
    pick(b.dataset.g, b.dataset.t);
    if (picks[pk(profile, b.dataset.g)] === b.dataset.t && had !== b.dataset.t) {
      toast('Picked ' + b.dataset.t, teamIn(b.dataset.g, b.dataset.t));
      const open = toPick(), i = games.findIndex(x => x.id === b.dataset.g);
      const next = open.find(x => games.indexOf(x) > i) || open[0];
      if (next) { duoSel = next.id; renderPicks(); }
    }
    return;
  }
  const wizard = b.classList.contains('wzteam');
  if (wizard) {
    // One at a time: the chosen team springs up with a check and the other fades, then the next game slides in.
    // The card already shows the pick, so there's no message at the bottom.
    if (wzBusy) return;
    const g = games.find(x => x.id === b.dataset.g);
    if (!g || !mine(profile) || g.state !== 'pre' || Date.parse(g.date) <= Date.now()) { pick(b.dataset.g, b.dataset.t); return; }   // pick() says why not
    const list = wzOpen(), i = list.findIndex(x => x.id === g.id), next = wzNextOpen(list, i);
    if (had === b.dataset.t) { if (next) { wzAt = next; wzDir = 1; keepWizardPlace(() => renderPicks()); } return; }   // your pick already: on to the next
    wzBusy = true; haptic();
    if (!seen('coach')) markSeen('coach');
    b.classList.add('win'); b.closest('.wzteams').classList.add('chosen');
    const coach = $('#games .coach'); if (coach) coach.remove();
    swapIn(b.querySelector('.go'), `${ic('check')} PICKED`);
    setTimeout(() => { wzBusy = false; if (next) { wzAt = next; wzDir = 1; } keepWizardPlace(() => pick(b.dataset.g, b.dataset.t)); }, reduced() ? 150 : 520);
    return;
  }
  tapped = b.dataset.g; justPicked = b.dataset.g + '|' + b.dataset.t;    // the list stays put, game where it was
  if (had !== b.dataset.t && pickable(games.find(x => x.id === b.dataset.g) || {})) haptic();
  pick(b.dataset.g, b.dataset.t);
  if (picks[pk(profile, b.dataset.g)] === b.dataset.t && had !== b.dataset.t) toast((had ? 'Changed to ' : 'Picked ') + b.dataset.t, teamIn(b.dataset.g, b.dataset.t));
});
$('#howto').addEventListener('click', e => {
  if (e.target.closest('[data-howto]')) { markSeen('howto'); renderHowto(); resetWizard(); renderPicks(); window.scrollTo(0, 0); return; }
  const h = e.target.closest('[data-help]'); if (h) openHelp(h.dataset.help);
});
$('#offer').addEventListener('keydown', e => { if (enterKey(e) && e.target.id === 'offeremail') { const b = $('#offer [data-offer="email"]'); if (b) b.click(); } });
$('#offer').addEventListener('click', async e => {
  const o = e.target.closest('[data-offer]');
  if (!o) return;
  if (o.dataset.offer === 'emailskip') { setLS('emailskip.' + auth.user, Date.now()); needEmail = false; renderAllSet(); return; }   // asked again in 30 days
  if (o.dataset.offer === 'email') {
    o.disabled = true;
    try { await saveOwnEmail($('#offeremail').value); needEmail = false; savedEmail = $('#offeremail').value.trim(); toast('Email saved'); renderAllSet(); }
    catch (err) { $('#offermsg').textContent = err instanceof AuthError || err.status ? friendly(err) : err.message; o.disabled = false; }
    return;
  }
  markSeen('remind');
  if (o.dataset.offer === 'yes') { await togglePush(); toast(pushOn ? 'Reminders are on' : 'Notifications were not turned on'); }
  renderAllSet();
});
$('#wkbanner').addEventListener('click', e => { const b = e.target.closest('[data-thisweek]'); if (b) setPeriod(+b.dataset.thisweek, +b.dataset.thisweek > PERIODS.indexOf(period) ? 1 : -1); });
$('#helpbtn').onclick = () => openHelp(mode === 'cfp' ? 'cfp' : '');
$('#brandbtn').onclick = goHome;
$('main').addEventListener('click', e => {             // Settings: open a page, or go back to the index
  const o = e.target.closest('[data-open]'); if (o) { openSettings(o.dataset.open); return; }
  if (e.target.closest('[data-setback]')) openProfile();
});
$('#sethead').addEventListener('click', e => { if (e.target.closest('[data-setback]')) openProfile(); });
$('#sethelp').onclick = () => { const p = setPage; if (p && PAGE_HELP[p]) openSheet(PAGES[p], `<section><p>${PAGE_HELP[p]()}</p></section>`); };
$('#stnote').addEventListener('click', e => { const h = e.target.closest('[data-help]'); if (h) openHelp(h.dataset.help); });
$('#viewsw').addEventListener('click', e => {
  const v = e.target.closest('[data-view]');
  if (!v || v.dataset.view === picksViewNow()) return;
  picksView = v.dataset.view; viewAuto = false;
  resetWizard(); animateList = true; renderPicks(); showPicksTop();
});
$('#games').addEventListener('toggle', e => { if (e.target.matches && e.target.matches('details.more')) setLS('moreStats', e.target.open); }, true);
$('#scextra').addEventListener('toggle', e => { if (e.target.matches && e.target.matches('details.thisweek')) setLS('thisWeek', e.target.open); }, true);
$('#wkprev').onclick = () => setPeriod(PERIODS.indexOf(period) - 1, -1);
$('#wkmid').onclick = openWeekList;
$('#sheet').addEventListener('click', e => {
  if (e.target.closest('[data-close]')) { closeSheet(); return; }
  const pa = e.target.closest('[data-pact]');
  if (pa) {                                             // a player's actions (Settings > Players > …)
    const p = pa.dataset.p, act = pa.dataset.pact;
    if (act === 'ap') { openAdminPicks(p); return; }    // opens in this same sheet
    closeSheet();
    setTimeout(() => ({ina: toggleInactive, pw: adminResetPassword, rn: renamePlayer, del: deleteProfile})[act](p), 60);
    return;
  }
  const tm = e.target.closest('.wzteam[data-g]');
  if (tm) {
    const had = picks[pk(profile, tm.dataset.g)];
    if (had !== tm.dataset.t) haptic();
    pick(tm.dataset.g, tm.dataset.t);
    if (picks[pk(profile, tm.dataset.g)] === tm.dataset.t && had !== tm.dataset.t) { toast((had ? 'Changed to ' : 'Picked ') + tm.dataset.t, teamIn(tm.dataset.g, tm.dataset.t)); closeSheet(); }
    return;
  }
  const nb = e.target.closest('[data-names]');
  if (nb) { chooseNames(nb.dataset.names); return; }
  const ts = e.target.closest('[data-tnstep]');
  if (ts) { tnStep(+ts.dataset.tnstep); return; }
  const hl = e.target.closest('[data-help]');
  if (hl) { openHelp(hl.dataset.help); return; }
  const j = e.target.closest('[data-jump]');
  if (j) { const i = +j.dataset.jump; closeSheet(); setPeriod(i, i > PERIODS.indexOf(period) ? 1 : -1); return; }
  const c = e.target.closest('[data-cwk]');
  if (c && !c.disabled && comparing) {
    const weeks = allWeeks().filter(k => weekGames(k).length);
    comparing.key = weeks[+c.dataset.cwk] || comparing.key;
    $('#sheetbody').innerHTML = compareHtml(comparing.other, comparing.key);
  }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#ask').open) { if (!$('#cele').classList.contains('hide')) { $('#cele').classList.add('hide'); $('#cele').replaceChildren(); } else closeSheet(); } });
document.addEventListener('keydown', e => {             // while a sheet is open, Tab stays inside it
  if (e.key !== 'Tab' || !sheetOpen() || $('#ask').open) return;
  const f = [...$('#sheet .sheetbox').querySelectorAll('button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')].filter(x => !x.disabled && x.offsetParent !== null);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && (document.activeElement === first || !$('#sheet').contains(document.activeElement))) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && (document.activeElement === last || !$('#sheet').contains(document.activeElement))) { e.preventDefault(); first.focus(); }
});
document.querySelectorAll('.tabbar [role=tablist]').forEach(list => list.addEventListener('keydown', e => {   // tabs: the arrow keys move along
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const bs = [...list.querySelectorAll('[role=tab]')], i = bs.indexOf(document.activeElement);
  if (i < 0) return;
  e.preventDefault();
  const n = bs[(i + (e.key === 'ArrowRight' ? 1 : -1) + bs.length) % bs.length]; n.focus(); n.click();
}));
$('main').addEventListener('touchstart', swipeStart, {passive: true});
$('main').addEventListener('touchmove', swipeMove, {passive: true});
$('main').addEventListener('touchend', swipeEnd, {passive: true});
// The arrow keys move between games in One at a time (when not typing and nothing's open on top)
document.addEventListener('keydown', e => {
  if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.target.closest('input, select, textarea, .rvtrack, .race, .tabbar') || sheetOpen() || $('#ask').open) return;
  if ($('#picks').classList.contains('hide') || !$('#games .wz')) return;
  if (wzGo(e.key === 'ArrowLeft' ? -1 : 1)) e.preventDefault();
});
$('#sctable').addEventListener('click', e => { const b = e.target.closest('[data-cmp]'); if (b) openCompare(b.dataset.cmp, wk()); });
$('#sttable').addEventListener('click', e => { const b = e.target.closest('[data-cmp]'); if (b) openCompare(b.dataset.cmp, wk()); });
$('#wknext').onclick = () => setPeriod(PERIODS.indexOf(period) + 1, 1);
document.querySelectorAll('.ptabs [data-ptab]').forEach(b => b.onclick = () => { if (b.dataset.ptab === 'admin') showTab('admin'); else openProfile(); });
$('#elist').addEventListener('change', e => { const i = e.target.closest('[data-email]'); if (i) saveEmail(i); });
$('#elist').addEventListener('keydown', e => { if (enterKey(e) && e.target.matches('[data-email]')) e.target.blur(); });
$('#testmail').onclick = sendTestEmail;
$('#ns-save').onclick = saveNotify;
const saveNotifySoon = soon(saveNotify, 600);
$('#nsbox').addEventListener('change', e => {           // every change saves itself (pausing everything asks first)
  if (e.target.id === 'ns-paused' && e.target.checked) {
    const box = e.target; box.checked = false;
    ask('Pause everything?', 'No emails or notifications go to anyone until you turn this off.', {ok: 'Pause'})
      .then(yes => { if (yes) { box.checked = true; saveNotifySoon(); } });
    return;
  }
  saveNotifySoon();
});
$('#newdbbtn').onclick = createDatabase;
$('#pv-hide').addEventListener('change', savePickPrivacy);
$('#rkbox').addEventListener('change', e => { if (e.target.closest('.rkopts, #rkjoin')) rankChanged(e); });
$('#rksave').addEventListener('click', saveRanking);
$('#fxbox').addEventListener('change', e => { if (e.target.matches('[data-fx]')) saveFx(e.target); });
$('#admbox').addEventListener('change', e => { if (e.target.matches('[data-cx]')) saveCx(e.target); });
$('#rulesbtn').onclick = async () => { if (await ask('Install the latest rules?', 'This replaces the database rules in Firebase with the ones that came with this version of the app.', {ok: 'Install'})) checkRules(true); };
$('#newdb').addEventListener('keydown', e => { if (enterKey(e)) createDatabase(); });
$('#ns-now').onclick = sendReminderNow;
$('#ns-leads').addEventListener('click', e => {
  const b = e.target.closest('[data-lead]'); if (!b) return;
  if (!b.classList.contains('on') && $('#ns-leads').querySelectorAll('.on').length >= 4) { toast('Pick up to 4 reminder times'); return; }
  b.classList.toggle('on'); b.setAttribute('aria-pressed', String(b.classList.contains('on')));
  saveNotifySoon();
});
$('#plist').addEventListener('click', e => { const m = e.target.closest('[data-pmenu]'); if (m) openPlayerMenu(m.dataset.pmenu); });
$('#forgotbtn').onclick = () => { const f = $('#forgot'); f.classList.toggle('hide'); if (!f.classList.contains('hide')) { $('#fguser').value = $('#lguser').value; $('#fguser').focus(); } };
$('#fgbtn').onclick = requestReset;
$('#fguser').addEventListener('keydown', e => { if (enterKey(e)) requestReset(); });
$('#rpbtn').onclick = finishReset;
/** Fetches everything on screen again (pull down at the top of the page, or Try again on the banner). */
function refreshNow() {
  if (mode === 'cfp') return loadCfp(true);
  const jobs = [loadGames(false), pull()];
  if (!$('#stand').classList.contains('hide')) jobs.push(loadSeason(true));
  if (!$('#live').classList.contains('hide')) jobs.push(loadLive());
  return Promise.all(jobs);
}
$('#netbar').addEventListener('click', e => { if (e.target.closest('[data-retry]')) { $('#netbar').classList.add('busy'); Promise.resolve(refreshNow()).finally(() => $('#netbar').classList.remove('busy')); } });
// Pull down at the top of the page to refresh
const ptr = {y0: null, dy: 0, busy: false};
document.addEventListener('touchstart', e => {
  ptr.y0 = active() && e.touches.length === 1 && window.scrollY <= 0 && !document.body.classList.contains('noscroll') ? e.touches[0].clientY : null;
  ptr.dy = 0;
}, {passive: true});
document.addEventListener('touchmove', e => {
  if (ptr.y0 === null || ptr.busy) return;
  if (window.scrollY > 0) { ptr.y0 = null; return; }
  ptr.dy = Math.max(0, e.touches[0].clientY - ptr.y0);
  const el = $('#ptr');
  el.style.setProperty('--pull', Math.min(ptr.dy, 120) + 'px'); el.style.setProperty('--turn', Math.min(ptr.dy, 120) * 3 + 'deg');
  el.classList.toggle('on', ptr.dy > 12);
  if (ptr.dy > 80 && !el.classList.contains('ready')) haptic();
  el.classList.toggle('ready', ptr.dy > 80);
  $('#ptrtxt').textContent = ptr.dy > 80 ? 'Let go to refresh' : 'Pull down to refresh';
}, {passive: true});
document.addEventListener('touchend', () => {
  const el = $('#ptr'), go = ptr.y0 !== null && ptr.dy > 80 && !ptr.busy;
  ptr.y0 = null; ptr.dy = 0;
  if (!go) { if (!ptr.busy) { el.classList.remove('on', 'ready'); el.style.removeProperty('--pull'); } return; }
  ptr.busy = true; el.classList.add('busy'); $('#ptrtxt').textContent = 'Refreshing\u2026';
  Promise.resolve(refreshNow()).catch(() => {}).finally(() => { ptr.busy = false; el.classList.remove('busy', 'on', 'ready'); el.style.removeProperty('--pull'); });
}, {passive: true});
document.addEventListener('error', e => { const t = e.target; if (t && t.classList && t.classList.contains('hb')) t.style.visibility = 'hidden'; }, true);   // a team logo that fails to load
$('#m-nfl').onclick = () => setMode('nfl');
$('#m-cfp').onclick = () => setMode('cfp');
/** A notification was tapped while Pick'Em was already open (sw.js brings it forward): show what it's about,
 *  the CFP page for bracket notifications (their link has ?cfp=1), otherwise the NFL page. */
function openFromNotification(url) {
  let toCfp = false;
  try { toCfp = new URL(url, location.href).searchParams.has('cfp'); } catch (e) { /* not a link: stay put */ return; }
  if (screen !== 'app') { wantCfp = toCfp; return; }   // not logged in yet: opened once you are
  if (!toCfp) setMode('nfl');
  else if (cfp.s.on || isAdmin()) setMode('cfp');
}
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { const d = e.data || {}; if (d.type === 'open') openFromNotification(d.url); });
$('#c-live').onclick = () => { clive.game = null; setCfpTab('live'); loadCfbLive(); };
$('#c-top').onclick = () => setCfpTab('top');
$('#c-br').onclick = () => setCfpTab('br');
$('#c-lb').onclick = () => setCfpTab('lb');
$('#cfpbox').addEventListener('click', e => {
  const t = e.target.closest('[data-cs]');
  if (t && !t.disabled && t.classList.contains('wzteam') && cfp.draft && !cfpLocked()) {      // one at a time: the pick moment, then the next game
    if (wzBusy) return;
    wzBusy = true; t.classList.add('win'); t.closest('.wzteams').classList.add('chosen');
    const go = t.querySelector('.go'); if (go) go.textContent = 'PICKED';
    setTimeout(() => { wzBusy = false; pickCfp(t.dataset.cs, t.dataset.ct); }, reduced() ? 150 : 460);
    return;
  }
  if (t && !t.disabled) { pickCfp(t.dataset.cs, t.dataset.ct); return; }
  const hp = e.target.closest('[data-help]'); if (hp) { openHelp(hp.dataset.help); return; }
  const st = e.target.closest('[data-cfpstart]');
  if (st) { markSeen('cfpstart' + cfp.season); cfp.sub = st.dataset.cfpstart === 'full' ? 'full' : 'pick'; renderCfp(); scrollToContent(); return; }
  if (e.target.closest('[data-gobr]')) { cfp.sub = 'pick'; setCfpTab('br'); return; }
  const rc = e.target.closest('[data-round]');
  if (rc) {                                            // a round chip: its first game still to pick (or its first game)
    const r = +rc.dataset.round, sides = K.pickedSides(cfp.br, cfpPicksOf(null)), ks = K.ORDER.filter(k => K.roundOf(k) === r);
    const k = ks.find(x => sides[x][0] && sides[x][1] && !cfpPicksOf(null)[x]) || ks.find(x => sides[x][0] && sides[x][1]);
    if (k) { cfp.sub = 'pick'; cfp.focus = k; cfp.back = null; renderCfp(); } else toast('Pick the earlier rounds first');
    return;
  }
  const col = e.target.closest('[data-col]');
  if (col) {
    const tree = $('#cfpbox .tree'), c = tree && tree.querySelectorAll('.tcol')[+col.dataset.col];
    if (!c) return;
    tree.scrollTo({left: c.offsetLeft - 16, behavior: reduced() ? 'auto' : 'smooth'});
    const first = c.querySelector('.tbx, .tch'), r = first && first.getBoundingClientRect();      // and up or down, so its games are on screen
    if (r && Math.abs(r.top + r.height / 2 - innerHeight / 2) > 120) window.scrollBy({top: r.top + r.height / 2 - innerHeight / 2, behavior: reduced() ? 'auto' : 'smooth'});
    return;
  }
  if (e.target.closest('[data-tbsave]')) {
    const v = parseInt(($('#cfptb') || {}).value, 10);
    if (isNaN(v) || v < 0 || v > 250) { toast('Enter a number of points, like 52'); return; }
    cfp.draft.tb = v; saveCfpSoon(); renderCfp(); scrollToContent(); return;
  }
  const lv = e.target.closest('[data-clive]'); if (lv) { clive.game = lv.dataset.clive; renderCfp(); if (!isDuo) window.scrollTo(0, 0); loadCfbGame(clive.game); return; }
  if (e.target.closest('[data-cback]')) { clive.game = null; renderCfp(); return; }
  const v = e.target.closest('[data-view]'); if (v) { cfp.who = v.dataset.view; cfp.tab = 'br'; cfp.sub = 'full'; renderCfp(); window.scrollTo(0, 0); return; }
  const sub = e.target.closest('[data-sub]'); if (sub) { cfp.sub = sub.dataset.sub; cfp.focus = null; cfp.back = null; renderCfp(); window.scrollTo(0, 0); return; }
  const wz = e.target.closest('[data-wz]'); if (wz) { cfp.sub = 'pick'; cfp.focus = wz.dataset.wz; cfp.back = 'full'; renderCfp(); window.scrollTo(0, 0); return; }
  const sk = e.target.closest('[data-wzskip]'); if (sk) { cfp.skipped.add(sk.dataset.wzskip); cfp.focus = null; rerenderCfpPick(); return; }
  if (e.target.closest('[data-unskip]')) { cfp.skipped.clear(); renderCfp(); return; }
  const w = e.target.closest('[data-who]'); if (w) { cfp.who = w.dataset.who === myProfile() ? null : w.dataset.who; renderCfp(); return; }
  const pw = e.target.closest('[data-pw]'); if (pw && !pw.disabled) { cfp.proj.week += +pw.dataset.pw; renderCfp(); }
});
$('#cfpbox').addEventListener('change', e => {
  if (e.target.id !== 'cfptb' || !cfp.draft) return;
  const v = parseInt(e.target.value, 10);
  if (isNaN(v)) delete cfp.draft.tb; else cfp.draft.tb = Math.max(0, Math.min(250, v));
  if (Object.keys(cfp.draft.p).length) saveCfpSoon();
  else cfp.saveMsg = 'Pick a game first, then the tiebreaker saves too.';
});
$('#cs-save').onclick = saveCfpSettings;
$('#csbox').addEventListener('change', () => saveCfpSettings());
$('#arsave').onclick = saveArchive;
$('#arcsv').onclick = downloadCsv;
$('#bknow').onclick = backupNow;
$('#oslist').addEventListener('click', e => { const d = e.target.closest('[data-osdl]'); if (d && !d.disabled) downloadOffsite(d.dataset.osdl, d); });
$('#bklist').addEventListener('click', e => {
  const r = e.target.closest('[data-bkrestore]'); if (r && !r.disabled) { askRestore(r.dataset.bkrestore); return; }
  const d = e.target.closest('[data-bkdl]'); if (d && !d.disabled) downloadBackup(d.dataset.bkdl, d);
});
$('#arseason').addEventListener('change', renderArchiveAdmin);
$('#cs-scoring').addEventListener('change', () => { if (K) $('#cs-about').textContent = (K.SCORING[$('#cs-scoring').value] || K.SCORING.A).about; });
setInterval(() => {                                   // CFP Live tab: every 20 seconds
  if (document.hidden || !active() || mode !== 'cfp' || cfp.tab !== 'live') return;
  loadCfbLive();
  if (clive.game) loadCfbGame(clive.game);
}, 20000);
setInterval(() => {                                   // CFP page: live bracket games every minute, otherwise every 10
  if (document.hidden || !active() || mode !== 'cfp') return;
  const busyDay = cfp.br && cfp.br.games.some(g => g.state === 'in' || (g.state === 'pre' && Math.abs(Date.parse(g.date) - Date.now()) < 3 * 3600e3));
  if (busyDay || Date.now() - cfp.at > 600000) loadCfp(true);
}, 60000);
$('#skip').onclick = () => { const v = document.querySelector('main .view:not(.hide)') || $('main'); v.setAttribute('tabindex', '-1'); v.focus(); };
// Tapping the tab you're already on goes back to the top of it (as on iPhone and Android)
document.querySelectorAll('.tabbar [role=tab]').forEach(b => b.addEventListener('click', () => {
  if (b.classList.contains('on') && window.scrollY > 0) window.scrollTo({top: 0, behavior: reduced() ? 'auto' : 'smooth'});
}, true));
$('#t-picks').onclick = () => { resetWizard(); autoView(); animateList = true; renderPicks(); showTab('picks'); };
$('#t-score').onclick = () => showTab('score');
$('#t-stand').onclick = () => showTab('stand');
$('#sttitle').addEventListener('change', e => {
  if (e.target.id !== 'stseason') return;
  e.target.blur();                                   // the choice is made: let the title rebuild
  standSeason = +e.target.value === season ? null : +e.target.value; lastSeason = 0;
  renderStandings(); loadSeason(true);
});
$('#lgbtn').onclick = doLogin;
$('#lgpass').addEventListener('keydown', e => { if (enterKey(e)) doLogin(); });
$('#lguser').addEventListener('keydown', e => { if (enterKey(e)) { e.preventDefault(); $('#lgpass').focus(); } });
/** Every password box back to dots (after it's been saved, or when the page opens again). */
function hidePasswords() {
  document.querySelectorAll('[data-show]').forEach(b => { const i = document.getElementById(b.dataset.show); if (i) i.type = 'password';
    b.textContent = 'Show'; b.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-label', 'Show password'); });
}
document.addEventListener('click', e => {                 // Show / Hide on a password box
  const b = e.target.closest('[data-show]'); if (!b) return;
  const i = document.getElementById(b.dataset.show), show = i.type === 'password';
  i.type = show ? 'text' : 'password'; swapIn(b, show ? 'Hide' : 'Show');           // the word blurs from one to the other
  b.setAttribute('aria-pressed', String(show)); b.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
});
$('#acctbtn').onclick = () => {
  if (mode === 'cfp') { setMode('nfl'); openProfile(); return; } if (!$('#prof').classList.contains('hide') || !$('#admin').classList.contains('hide')) showTab(lastTab); else openProfile(); };
$('#t-live').onclick = () => { liveGame = null; showTab('live'); };
const rememberDrive = e => {                         // remember which drives are expanded
  const dr = e.target.closest && e.target.closest('[data-drive]'); if (!dr) return;
  const id = dr.dataset.drive, cur = dr.classList.contains('cur');
  if (cur) { if (dr.open) openDrives.delete('-' + id); else openDrives.add('-' + id); }
  else if (dr.open) openDrives.add(id); else openDrives.delete(id);
};
$('#livebox').addEventListener('toggle', rememberDrive, true);
$('#cfpbox').addEventListener('toggle', rememberDrive, true);
$('#livebox').addEventListener('click', e => {
  const c = e.target.closest('[data-live]'); if (c) { openGame(c.dataset.live); return; }
  if (e.target.closest('[data-back]')) { liveGame = null; renderLive(); }
});
$('#pfemailbtn').onclick = saveProfileEmail;
$('#pfemail').addEventListener('input', emailEdited);
$('#pfemail').addEventListener('keydown', e => { if (enterKey(e) && emailEdited()) $('#pfemailpw').focus(); });
$('#pfemailpw').addEventListener('keydown', e => { if (enterKey(e)) saveProfileEmail(); });
$('#pfpassbtn').onclick = changePassword;
$('#pushbtn').onclick = togglePush;
$('#pushtest').onclick = testPush;
$('#nebtn').onclick = submitNeedEmail;
$('#neemail').addEventListener('keydown', e => { if (enterKey(e)) submitNeedEmail(); });
$('#nelogout').onclick = () => { clearLocalData(); logout(''); };
$('#neskip').onclick = () => { setLS('emailskip.' + auth.user, Date.now()); afterLogin(); };   // asked again in 30 days; Profile has the email too
$('#acctlogout').onclick = manualLogout;
$('#layoutsel').addEventListener('change', e => { setLS('layout', e.target.value); checkDuo(); });
$('#themes').addEventListener('change', e => { setLS('theme', e.target.value); if (window.applyTheme) window.applyTheme(); renderSetValues(); haptic(); });
addEventListener('resize', checkDuo);
checkDuo();
if (window.ResizeObserver) new ResizeObserver(measureHeader).observe($('.top'));
addEventListener('orientationchange', () => setTimeout(checkDuo, 200));
document.querySelectorAll('#pfprefs [data-pref]').forEach(b => b.addEventListener('change', () => savePref(b)));
$('#nubtn').onclick = createLogin;
$('#nugen').onclick = () => { $('#nupass').value = newPassword(); };
$('#nucopy').onclick = copyLoginMessage;
$('#nuuser').addEventListener('input', () => $('#nudone').classList.add('hide'));
$('#dbsel').addEventListener('change', e => { if (e.target.value !== league) { showTab('picks'); enterLeague(e.target.value); } });
$('#nalogout').onclick = manualLogout;
$('#nacheck').onclick = async () => {
  try { leagues = await fetchLeagues(); setLS('leagues', leagues); await afterLogin(); }
  catch (e) { if (e.fatal) logout('Please log in again.'); else toast('Could not check right now'); }
};
// Back online: send what's waiting and catch up straight away, rather than at the next 30-second check
addEventListener('online', () => {
  showNet();
  if (!active()) return;
  pull(); loadGames(false); saveCfp();
  if (mode === 'cfp') loadCfp(true);
});
addEventListener('offline', showNet);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { closeStream(); return; }               // no open connection while Pick'Em is in the background
  if (active()) { loadGames(false); pull(); }
});
setInterval(() => {
  if (document.hidden || !active()) return;
  if (anyLive() || Date.now() - lastFetch > 300000) loadGames(false);
  pull();
  if (LS(cfpPendingKey())) saveCfp();                 // a bracket change still waiting to be saved
  updatePicksLeft();                                  // games lock as time passes
}, 30000);
setInterval(() => {                                   // live scores: every 20 seconds on the Live tab, every 2 minutes otherwise
  if (document.hidden || !active()) return;
  const onLive = !$('#live').classList.contains('hide');
  const gameDay = live.games.some(g => g.state === 'in' || (g.state === 'pre' && Math.abs(Date.parse(g.date) - Date.now()) < 3 * 3600e3));
  if (Date.now() - live.at > (onLive ? 18000 : gameDay ? 28000 : 115000)) loadLive();
  if (onLive && liveGame) { const s = gameSums[liveGame]; if (!s || Date.now() - s.t > 18000) loadGameSummary(liveGame); }
}, 5000);

(async function init() {
  showTestBar();
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* not supported */ }
  try { if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) { /* not supported */ }
  pruneCaches();
  fillLoginFields();
  if (resetToken) { showScreen('resetpw'); ensureConfig(); return; }   // opened from a password reset email
  if (cfg.url && cfg.key) ensureConfig(); else await ensureConfig();  // with settings saved, refresh them in the background
  if (auth && auth.refresh && cfg.url && cfg.key) {
    if (leagues.length) {             // open on what's saved on this phone straight away; the checks below follow it
      afterLogin();
      refreshAccess();
      return;
    }
    if (auth.user === firstAdmin && !claims().admin) await idToken(true).catch(() => {});   // marked since this login was saved?
    try { leagues = await fetchLeagues(); setLS('leagues', leagues); }
    catch (e) {
      if (e.fatal) { logout('Your session ended. Please log in again.'); return; }
      /* offline: carry on with the saved list of databases */
    }
    await afterLogin();
  } else {
    showScreen('login');
  }
})();
