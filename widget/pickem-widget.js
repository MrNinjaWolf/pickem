// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: red; icon-glyph: football-ball;

// Pick'Em widget for iPhone (Scriptable). See widget/README.md in the Pick'Em repository.
//
// Run it once in the Scriptable app to log in (your password is used once and never stored: only a Firebase
// refresh token is kept, in the iOS Keychain). Then add a Scriptable widget to the Home Screen or Lock Screen and
// pick this script.
//
// Pages: the widget's Parameter picks what it shows. Put several widgets of the same size on top of each other (a
// Smart Stack) and swipe between them:
//   home    this week at a glance (the default)       live    every game's score this week
//   week    the week's standings                       season  the season standings
//   picks   your picks still to make, with countdowns  chase   the players just above and below you, and who to root for
//   auto    whichever of those matters most right now
// Add a league after a comma to show another league ("season, family"), and "plain" to leave out the team logos
// (on the Clear and Tinted Home Screens iOS draws pictures as flat white or gray shapes): "live, plain".
//
// Sizes: small, medium and large Home Screen widgets, and the Lock Screen's circular, rectangular and inline ones.
// Tapping the widget opens Pick'Em.

const SITE_DEFAULT = 'https://dak-nfl.netlify.app';
const KEY = 'pickem.widget.auth';                 // Keychain item: {site, apiKey, user, refresh, idToken, exp, league}
const fm = FileManager.local();
const DIR = fm.joinPath(fm.cacheDirectory(), 'pickem-widget');
if (!fm.fileExists(DIR)) fm.createDirectory(DIR, true);

// The app's colors
const C = {
  bg: new Color('#060d1a'), bg2: new Color('#0f1726'), card: new Color('#16213a'),
  text: new Color('#f1f5fc'), muted: new Color('#a7b2c5'), dim: new Color('#6b7890'),
  edge: new Color('#a7b2c5', 0.4),
  red: new Color('#e23532'), win: new Color('#34c759'), loss: new Color('#ff5a52'), gold: new Color('#f5c542'), live: new Color('#ff3b30'),
};

// ---------------------------------------------------------------- login (Firebase, through the Pick'Em site)
class NeedLogin extends Error {}
const loadAuth = () => { try { return Keychain.contains(KEY) ? JSON.parse(Keychain.get(KEY)) : null; } catch (e) { return null; } };
const saveAuth = a => Keychain.set(KEY, JSON.stringify(a));

async function postJSON(url, body, form = false) {
  const r = new Request(url);
  r.method = 'POST';
  r.timeoutInterval = 20;
  r.headers = {'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json'};
  r.body = form ? Object.entries(body).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&') : JSON.stringify(body);
  let j = {};
  try { j = await r.loadJSON(); } catch (e) { if (!r.response || !r.response.statusCode) throw e; }
  return {status: (r.response && r.response.statusCode) || 0, j};
}

async function login(prev) {
  const a = new Alert();
  a.title = "Log in to Pick'Em";
  a.message = 'Your username and password for the Pick’Em app. The password is only used now and is never saved.';
  a.addTextField('Username', (prev && prev.user) || '');
  a.addSecureTextField('Password', '');
  a.addTextField('Site', (prev && prev.site) || SITE_DEFAULT);
  a.addAction('Log in');
  a.addCancelAction('Cancel');
  if (await a.presentAlert() === -1) return null;
  const user = a.textFieldValue(0).trim().toLowerCase(), pass = a.textFieldValue(1), site = (a.textFieldValue(2).trim() || SITE_DEFAULT).replace(/\/+$/, '');
  const cfg = await new Request(site + '/api/config').loadJSON();
  if (!cfg.apiKey) throw new Error('That site has no Pick’Em login set up.');
  const {status, j} = await postJSON(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(cfg.apiKey)}`,
    {email: user + '@pickem.app', password: pass, returnSecureToken: true});
  if (status !== 200) {
    const why = (j.error && j.error.message) || '';
    throw new Error(/INVALID|PASSWORD|NOT_FOUND|CREDENTIAL/.test(why) ? 'Wrong username or password.' : 'Couldn’t log in: ' + (why || status));
  }
  const auth = {site, apiKey: cfg.apiKey, user, refresh: j.refreshToken, idToken: j.idToken, exp: Date.now() + (+j.expiresIn || 3600) * 1000,
    league: (prev && prev.league) || ''};
  saveAuth(auth);
  return auth;
}

/** A fresh ID token (they last an hour), from the saved refresh token. */
async function idToken(auth, force = false) {
  if (!force && auth.idToken && Date.now() < auth.exp - 120e3) return auth.idToken;
  const {status, j} = await postJSON(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(auth.apiKey)}`,
    {grant_type: 'refresh_token', refresh_token: auth.refresh}, true);
  if (status >= 400 && status < 500) throw new NeedLogin('Log in again');    // password changed, login removed, ...
  if (status !== 200) throw new Error('Firebase HTTP ' + status);
  Object.assign(auth, {idToken: j.id_token, refresh: j.refresh_token || auth.refresh, exp: Date.now() + (+j.expires_in || 3600) * 1000});
  saveAuth(auth);
  return auth.idToken;
}

// ---------------------------------------------------------------- data (with the last good copy kept for offline)
const cacheFile = league => fm.joinPath(DIR, `stats-${(league || 'default').replace(/[^A-Za-z0-9_-]/g, '_')}.json`);

async function getStats(auth, league) {
  const file = cacheFile(league);
  try {
    let res = await postJSON(auth.site + '/api/widget', {idToken: await idToken(auth), league});
    if (res.status === 401) res = await postJSON(auth.site + '/api/widget', {idToken: await idToken(auth, true), league});
    if (res.status === 401) throw new NeedLogin('Log in again');
    if (res.status !== 200) throw new Error(res.j.error || 'HTTP ' + res.status);
    fm.writeString(file, JSON.stringify(res.j));
    return {data: res.j, stale: false};
  } catch (e) {
    if (e instanceof NeedLogin || !fm.fileExists(file)) throw e;
    return {data: JSON.parse(fm.readString(file)), stale: true, why: e.message};
  }
}

const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
let PLAIN = false;                                 // "plain" in the Parameter: no team logos (see readParam)
async function logo(url) {
  if (!url || PLAIN) return null;
  const f = fm.joinPath(DIR, 'logo-' + hash(url) + '.png');
  if (fm.fileExists(f)) return fm.readImage(f);
  try { const img = await new Request(url).loadImage(); fm.writeImage(f, img); return img; } catch (e) { return null; }
}

// ---------------------------------------------------------------- words and numbers
const ordinal = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
const fmtDate = (t, f) => { const d = new DateFormatter(); d.dateFormat = f; return d.string(new Date(t)); };
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
const kick = t => sameDay(t, Date.now()) ? fmtDate(t, 'h:mm a') : fmtDate(t, 'EEE h:mm a');
const place = (n, tied) => n ? (tied ? 'T-' : '') + ordinal(n) : '—';
const arrow = m => !m ? '' : m > 0 ? ` ▲${m}` : ` ▼${-m}`;
const MARK = {win: ['✓', C.win], loss: ['✗', C.loss], winning: ['▲', C.win], losing: ['▼', C.loss],
  tied: ['=', C.muted], tie: ['=', C.muted], pending: ['•', C.muted], none: ['–', C.dim]};
const urgent = t => t && t - Date.now() < 3 * 3600e3;

/** The one line that matters most right now. */
function headline(d) {
  const w = d.week;
  if (!w) return 'Offseason';
  if (w.left) return `${w.left} pick${w.left === 1 ? '' : 's'} left`;
  if (w.state === 'live') return w.leaders && w.leaders.names.includes(d.name) ? 'You’re leading' : `${w.me.c}-${w.me.l} so far`;
  if (w.state === 'final') return `Went ${w.me.c}-${w.me.l}`;
  return 'All picked';
}

// ---------------------------------------------------------------- drawing helpers
function txt(stack, s, size, color = C.text, weight = 'regular') {
  const t = stack.addText(String(s));
  t.font = weight === 'heavy' ? Font.heavySystemFont(size) : weight === 'bold' ? Font.boldSystemFont(size)
    : weight === 'semibold' ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  t.textColor = color;
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.6;
  return t;
}
function row(stack, spacing = 4) { const s = stack.addStack(); s.layoutHorizontally(); s.centerAlignContent(); s.spacing = spacing; return s; }
function col(stack, spacing = 2) { const s = stack.addStack(); s.layoutVertically(); s.spacing = spacing; return s; }
function header(w, d, size = 11) {
  const h = row(w, 5);
  const dot = h.addStack(); dot.size = new Size(size - 1, size - 1); dot.cornerRadius = (size - 1) / 2; dot.backgroundColor = C.red;
  txt(h, "PICK'EM", size, C.text, 'heavy');
  h.addSpacer();
  if (d.week && d.week.live) {
    const l = row(h, 3);
    const ld = l.addStack(); ld.size = new Size(6, 6); ld.cornerRadius = 3; ld.backgroundColor = C.live;
    txt(l, 'LIVE', size - 1, C.live, 'bold');
    h.addSpacer(4);
  }
  txt(h, d.week ? d.week.label : (d.season ? d.season.year : ''), size, C.muted, 'semibold');
  return h;
}
function footer(w, d, stale) {
  const f = row(w, 4);
  txt(f, d.leagues && d.leagues.length > 1 ? d.league : '', 9, C.dim);
  f.addSpacer();
  const t = txt(f, (stale ? '⚠ ' : '') + 'Updated ' + fmtDate(d.t, 'h:mm a'), 9, stale ? C.gold : C.dim);
  t.rightAlignText();
}
/** A labelled number: big value over a small caption. */
function tile(stack, value, caption, color = C.text, size = 22) {
  const s = col(stack, 0);
  txt(s, value, size, color, 'heavy');
  txt(s, caption, 10, C.muted, 'semibold');
  return s;
}
/** "Locks in 2 hr" with a live countdown (the widget's own clock keeps it current between refreshes). */
function lockLine(stack, t, size = 11, prefix = 'Locks ') {
  const s = row(stack, 3);
  txt(s, prefix, size, urgent(t) ? C.red : C.muted, 'semibold');
  const dt = s.addDate(new Date(t));
  dt.applyRelativeStyle();
  dt.font = Font.semiboldSystemFont(size);
  dt.textColor = urgent(t) ? C.red : C.muted;
  dt.lineLimit = 1;
  return s;
}
async function gameRow(stack, g, size = 12, logos = true) {
  const r = row(stack, 5);
  const mine = g.pick === g.away.abbr ? g.away : g.pick === g.home.abbr ? g.home : null;
  if (logos) {
    const img = await logo((mine || g.away).logo);
    if (img) { const i = r.addImage(img); i.imageSize = new Size(size + 6, size + 6); }
  }
  const score = g.state === 'pre' ? `${g.away.abbr} @ ${g.home.abbr}` : `${g.away.abbr} ${g.away.score}-${g.home.score} ${g.home.abbr}`;
  txt(r, score, size, C.text, 'semibold');
  r.addSpacer();
  const when = g.state === 'pre' ? kick(Date.parse(g.date)) : g.state === 'post' ? 'Final' : g.detail;
  txt(r, when, size - 2, g.state === 'in' ? C.live : C.muted);
  const [m, color] = MARK[g.status] || MARK.none;
  txt(r, mine ? mine.abbr + ' ' + m : m, size - 1, color, 'bold');
  return r;
}

// ---------------------------------------------------------------- the widgets
function base(d) {
  const w = new ListWidget();
  const g = new LinearGradient(); g.colors = [C.bg2, C.bg]; g.locations = [0, 1];
  w.backgroundGradient = g;
  w.url = d.site;
  return w;
}

async function small(d, stale) {
  const w = base(d), wk = d.week, s = d.season;
  w.setPadding(12, 12, 12, 12);
  header(w, d, 10);
  w.addSpacer();
  if (wk && wk.left) {
    txt(w, wk.left, 40, urgent(wk.nextLock) ? C.red : C.text, 'heavy');
    txt(w, `pick${wk.left === 1 ? '' : 's'} left of ${wk.total}`, 11, C.muted, 'semibold');
    lockLine(w, wk.nextLock, 11, 'Next locks ');
  } else if (wk && wk.state !== 'upcoming' && wk.me.c + wk.me.l) {
    txt(w, `${wk.me.c}-${wk.me.l}`, 36, C.text, 'heavy');
    txt(w, `${place(wk.me.place, wk.me.tied)} this week${wk.me.pending ? ` · ${wk.me.pending} to go` : ''}`, 11, C.muted, 'semibold');
    if (wk.leaders && !wk.leaders.names.includes(d.name)) txt(w, `${wk.leaders.names.join(', ')} ${wk.leaders.c}`, 10, C.dim);
  } else if (wk) {
    txt(w, '✓', 36, C.win, 'heavy');
    txt(w, 'All picked', 12, C.text, 'bold');
    if (wk.nextKick) lockLine(w, wk.nextKick, 10, 'Kickoff ');
  } else {
    txt(w, 'Offseason', 18, C.text, 'heavy');
  }
  w.addSpacer();
  if (s && s.rank) {
    const r = row(w, 4);
    txt(r, `#${s.rank}`, 14, s.rank === 1 ? C.gold : C.text, 'heavy');
    txt(r, `of ${s.players}${arrow(s.move)}`, 10, s.move > 0 ? C.win : s.move < 0 ? C.loss : C.muted, 'semibold');
    r.addSpacer();
    txt(r, s.score, 11, C.muted, 'semibold');
  }
  if (stale) txt(w, '⚠ offline', 9, C.gold);
  return w;
}

async function medium(d, stale) {
  const w = base(d), wk = d.week, s = d.season;
  w.setPadding(12, 14, 12, 14);
  header(w, d, 11);
  w.addSpacer(8);
  const body = row(w, 12);
  body.topAlignContent();
  // left: this week and the season
  const left = col(body, 3);
  left.size = new Size(118, 0);
  if (wk) {
    if (wk.left) {
      txt(left, `${wk.left} left`, 22, urgent(wk.nextLock) ? C.red : C.text, 'heavy');
      lockLine(left, wk.nextLock, 10, 'Locks ');
    } else {
      txt(left, `${wk.me.c}-${wk.me.l}`, 22, C.text, 'heavy');
      txt(left, wk.me.place ? `${place(wk.me.place, wk.me.tied)} of ${wk.me.of} this week` : `${wk.picked}/${wk.total} picked ✓`, 10, C.muted, 'semibold');
    }
    if (wk.leaders) txt(left, `👑 ${wk.leaders.names.join(', ')} (${wk.leaders.c})`, 10, C.gold);
  } else txt(left, 'Offseason', 18, C.text, 'heavy');
  left.addSpacer(6);
  if (s) {
    const r = row(left, 4);
    txt(r, s.rank ? `#${s.rank}` : '—', 18, s.rank === 1 ? C.gold : C.text, 'heavy');
    txt(r, `of ${s.players}${arrow(s.move)}`, 10, s.move > 0 ? C.win : s.move < 0 ? C.loss : C.muted, 'semibold');
    txt(left, `${s.score} · ${s.c}-${s.l}${s.hot === 'hot' ? ' 🔥' : s.hot === 'cold' ? ' 🧊' : ''}`, 10, C.muted);
  }
  // right: your games (being played, then next, then finished)
  const right = col(body, 5);
  const list = d.games.filter(g => g.pick || g.state !== 'post').slice(0, 4);
  if (!list.length) txt(right, d.last ? `${d.last.label}: ${d.last.winners.join(', ')} won` : 'No games', 11, C.muted);
  for (const g of list) await gameRow(right, g, 11, true);
  w.addSpacer();
  if (stale) footer(w, d, stale);
  return w;
}

async function large(d, stale) {
  const w = base(d), wk = d.week, s = d.season;
  w.setPadding(14, 16, 14, 16);
  header(w, d, 13);
  w.addSpacer(10);
  if (wk) {
    const tiles = row(w, 0);
    tile(tiles, wk.left ? wk.left : '✓', wk.left ? 'picks left' : 'all picked', wk.left ? (urgent(wk.nextLock) ? C.red : C.text) : C.win);
    tiles.addSpacer();
    tile(tiles, `${wk.me.c}-${wk.me.l}`, wk.me.pending ? `${wk.me.pending} to go` : 'this week');
    tiles.addSpacer();
    tile(tiles, place(wk.me.place, wk.me.tied), wk.me.of ? `of ${wk.me.of}` : 'place', wk.me.place === 1 ? C.gold : C.text);
    tiles.addSpacer();
    tile(tiles, s && s.rank ? `#${s.rank}` : '—', s ? `season${arrow(s.move)}` : 'season', s && s.rank === 1 ? C.gold : C.text);
    w.addSpacer(6);
    if (wk.left && wk.nextLock) lockLine(w, wk.nextLock, 11, `Next unpicked game (${kick(wk.nextLock)}) locks `);
    else if (wk.leaders) txt(w, `👑 ${wk.leaders.live ? 'Leading now' : 'Leader'}: ${wk.leaders.names.join(', ')} with ${wk.leaders.c}`, 11, C.gold, 'semibold');
    if (d.race) {
      const r = d.race;
      txt(w, r.clinched ? (r.clinched === d.name ? '🏆 You’ve clinched the week!' : `${r.clinched} has clinched the week`)
        : !r.alive ? 'You’re out of the running this week' : r.needs.length ? `To win you need: ${r.needs.join(', ')}` : `Still alive: ${r.of - r.out} of ${r.of} can win`, 11, r.alive ? C.muted : C.dim);
    }
  }
  w.addSpacer(10);
  const games = col(w, 6);
  const list = d.games.filter(g => g.pick || g.state !== 'post').slice(0, 6);
  for (const g of list) await gameRow(games, g, 12, true);
  if (!list.length) txt(games, 'No games this week', 12, C.muted);
  w.addSpacer(10);
  if (s && s.top.length) {
    const t = col(w, 3);
    const h = row(t, 4); txt(h, `${s.year} standings`, 11, C.muted, 'bold'); h.addSpacer();
    txt(h, [s.won ? `${s.won} week${s.won === 1 ? '' : 's'} won` : '', s.streak ? `🔥 ${s.streak} in a row` : ''].filter(Boolean).join(' · '), 10, C.gold);
    for (const p of s.top) {
      const r = row(t, 6);
      txt(r, p.rank, 11, p.rank === 1 ? C.gold : C.muted, 'bold').font = Font.boldMonospacedSystemFont(11);
      txt(r, p.p, 12, p.me ? C.text : C.muted, p.me ? 'bold' : 'regular');
      r.addSpacer();
      txt(r, `${p.c}-${p.l}`, 10, C.dim);
      txt(r, p.score, 12, p.me ? C.text : C.muted, 'semibold');
    }
    if (!s.top.some(p => p.me) && s.rank) txt(t, `… you: #${s.rank} ${s.score}`, 11, C.text, 'semibold');
  }
  if (d.last && d.last.winners.length) {
    w.addSpacer(6);
    const mine = d.last.me ? ` · you ${d.last.me.c}-${d.last.me.l} (${ordinal(d.last.me.place)})` : '';
    txt(w, `${d.last.label}: ${d.last.winners.join(', ')} won with ${d.last.best}${mine}`, 10, C.dim);
  }
  w.addSpacer();
  footer(w, d, stale);
  return w;
}


// ---------------------------------------------------------------- pages
const PAGES = ['home', 'live', 'week', 'season', 'picks', 'chase', 'auto'];
const PAGE_NAMES = {home: 'This week', live: 'Scores', week: 'Week standings', season: 'Season standings', picks: 'My picks', chase: 'The chase', auto: 'Auto'};

/** "auto": picks before a lock that's coming up, scores while games are on, the week's table once it's over, else the season. */
function autoPage(d) {
  const wk = d.week;
  if (!wk) return d.season ? 'season' : 'home';
  if (wk.live) return 'live';
  if (wk.left && wk.nextLock && wk.nextLock - Date.now() < 48 * 3600e3) return 'picks';
  if (wk.state === 'live' || (wk.state === 'final' && Date.now() - wk.last < 3 * 86400e3)) return 'week';
  return d.season ? 'season' : 'home';
}

/** Up to n rows of a table, always with the leader and your own row (with the one above you when there's room). */
function windowRows(rows, n) {
  if (rows.length <= n) return {rows, gap: -1};
  const me = rows.findIndex(r => r.me);
  if (me < n) return {rows: rows.slice(0, n), gap: -1};
  const tail = rows.slice(Math.max(me - 1, n - 2), me + 1).slice(-2);
  return {rows: [...rows.slice(0, n - tail.length), ...tail], gap: n - tail.length};
}
function pageHeader(w, d, title, extra, size = 11) {
  const h = row(w, 5);
  const dot = h.addStack(); dot.size = new Size(size - 1, size - 1); dot.cornerRadius = (size - 1) / 2; dot.backgroundColor = C.red;
  txt(h, title.toUpperCase(), size, C.text, 'heavy');
  h.addSpacer();
  if (d.week && d.week.live) {
    const l = row(h, 3);
    const ld = l.addStack(); ld.size = new Size(6, 6); ld.cornerRadius = 3; ld.backgroundColor = C.live;
    txt(l, `${d.week.live} LIVE`, size - 1, C.live, 'bold');
    h.addSpacer(4);
  }
  if (extra) txt(h, extra, size, C.muted, 'semibold');
  return h;
}
const sizeOf = fam => fam === 'large' || fam === 'extraLarge' ? 'large' : fam === 'medium' ? 'medium' : 'small';
const STATUS_COLOR = {win: () => C.win, winning: () => C.win, loss: () => C.loss, losing: () => C.loss, pending: () => C.gold};

/** A score bug: both teams with logos and scores, then the clock (or kickoff) and how your pick is doing. */
async function scoreBug(stack, g, width, size) {
  const b = col(stack, 1);
  b.size = new Size(width, 0);
  // an outline, not a fill: iOS's Clear and Tinted Home Screens paint every fill solid white, hiding the text on it
  b.borderWidth = 1; b.borderColor = C.edge; b.cornerRadius = 9; b.setPadding(5, 7, 5, 7);
  const lead = g.state === 'pre' ? null : g.away.score > g.home.score ? 'away' : g.home.score > g.away.score ? 'home' : null;
  for (const side of ['away', 'home']) {
    const t = g[side], r = row(b, 4), mine = g.pick === t.abbr;
    const img = await logo(t.logo);
    if (img) { const i = r.addImage(img); i.imageSize = new Size(size + 3, size + 3); }
    txt(r, t.abbr, size, mine ? C.gold : C.text, mine ? 'heavy' : 'semibold');
    if (mine) txt(r, '\u25CF', size - 6, C.gold);              // your pick, marked by more than its color
    r.addSpacer();
    if (g.state !== 'pre') txt(r, t.score, size, lead && lead !== side ? C.muted : C.text, 'heavy');
  }
  const s = row(b, 3);
  const when = g.state === 'pre' ? kick(Date.parse(g.date)) : g.state === 'post' ? 'Final' : g.detail || 'Live';
  txt(s, when, size - 3, g.state === 'in' ? C.live : C.muted, 'semibold');
  s.addSpacer();
  if (g.pick) { const [m] = MARK[g.status] || MARK.none; txt(s, m, size - 2, (STATUS_COLOR[g.status] || (() => C.muted))(), 'bold'); }
  return b;
}

async function livePage(d, fam, stale) {
  const sz = sizeOf(fam), w = base(d), wk = d.week;
  const cols = sz === 'large' ? 2 : sz === 'medium' ? 3 : 1, rowsN = sz === 'large' ? 6 : 2, max = cols * rowsN;
  const width = sz === 'large' ? 144 : sz === 'medium' ? 94 : 120, fs = sz === 'small' ? 12 : sz === 'medium' ? 12 : 13;
  w.setPadding(10, 12, 10, 12);
  const list = d.games, more = list.length - max;
  pageHeader(w, d, 'Scores', wk ? wk.label + (more > 0 ? ` · +${more}` : '') : '', sz === 'small' ? 10 : 11);
  w.addSpacer(6);
  if (!list.length) { txt(w, 'No games this week', 12, C.muted); w.addSpacer(); return w; }
  const grid = col(w, 6);
  for (let r = 0; r < rowsN && r * cols < list.length; r++) {
    const line = row(grid, 6);
    for (let c = 0; c < cols; c++) { const g = list[r * cols + c]; if (g) await scoreBug(line, g, width, fs); }
  }
  w.addSpacer();
  if (sz === 'large') footer(w, d, stale);
  return w;
}

function tableRow(t, cells, me, fs) {
  const r = row(t, 6);
  if (me) { r.borderWidth = 1; r.borderColor = C.edge; r.cornerRadius = 6; }      // outlined, not filled (see scoreBug)
  r.setPadding(2, 4, 2, 4);
  for (const [v, color, weight, width, right] of cells) {
    if (v === null) { r.addSpacer(); continue; }
    const cell = r.addStack(); if (width) cell.size = new Size(width, 0);
    if (right) cell.addSpacer();
    txt(cell, v, fs, color, weight);
  }
  return r;
}

async function weekPage(d, fam, stale) {
  const sz = sizeOf(fam), w = base(d), wk = d.week;
  w.setPadding(10, 12, 10, 12);
  pageHeader(w, d, 'Week', wk ? wk.label : '', sz === 'small' ? 10 : 11);
  w.addSpacer(6);
  if (!wk || !wk.table || !wk.table.length) { txt(w, wk ? 'Nobody has picked yet' : 'Offseason', 12, C.muted); w.addSpacer(); return w; }
  const n = sz === 'large' ? 14 : sz === 'medium' ? 5 : 4, fs = sz === 'small' ? 11 : 12, live = wk.live > 0;
  const {rows, gap} = windowRows(wk.table, n);
  const t = col(w, 1);
  if (sz !== 'small') tableRow(t, [['', C.dim, 'bold', 22], ['PLAYER', C.dim, 'bold'], [null], [live ? 'NOW' : '', C.dim, 'bold', 30, true],
    ['W-L', C.dim, 'bold', 40, true], [wk.me.d !== null ? '+/-' : '', C.dim, 'bold', 34, true], ['PICKED', C.dim, 'bold', 44, true]], false, 8);
  rows.forEach((x, i) => {
    if (i === gap) txt(t, '  ⋯', 9, C.dim);
    const lead = x.place === 1;
    if (sz === 'small') tableRow(t, [[x.place ? ordinal(x.place) : '–', lead ? C.gold : C.muted, 'bold', 28], [x.p, x.me ? C.text : C.muted, x.me ? 'bold' : 'regular'], [null],
      [`${x.c}-${x.l}`, C.text, 'semibold']], x.me, fs);
    else tableRow(t, [[x.place ? ordinal(x.place) : '–', lead ? C.gold : C.muted, 'bold', 22], [(lead ? '👑 ' : '') + x.p, x.me ? C.text : C.muted, x.me ? 'bold' : 'regular'], [null],
      [live ? `→${x.now}` : '', C.live, 'semibold', 30, true], [`${x.c}-${x.l}`, C.text, 'semibold', 40, true],
      [x.d === null ? '' : (x.d > 0 ? '+' : '') + x.d, C.muted, 'regular', 34, true], [`${x.picked}/${wk.total}`, x.picked === wk.total ? C.win : C.dim, 'regular', 44, true]], x.me, fs);
  });
  w.addSpacer();
  if (sz === 'large') {
    if (live) txt(w, '→ = correct picks if the games being played ended now', 9, C.dim);
    footer(w, d, stale);
  }
  return w;
}

async function seasonPage(d, fam, stale) {
  const sz = sizeOf(fam), w = base(d), s = d.season;
  w.setPadding(10, 12, 10, 12);
  pageHeader(w, d, 'Season', s ? s.year : '', sz === 'small' ? 10 : 11);
  w.addSpacer(6);
  if (!s || !s.table || !s.table.length) { txt(w, 'No standings yet', 12, C.muted); w.addSpacer(); return w; }
  const n = sz === 'large' ? 14 : sz === 'medium' ? 5 : 4, fs = sz === 'small' ? 11 : 12;
  const {rows, gap} = windowRows(s.table, n);
  const t = col(w, 1);
  if (sz !== 'small') tableRow(t, [['', C.dim, 'bold', 22], ['PLAYER', C.dim, 'bold'], [null], ['W-L', C.dim, 'bold', 50, true],
    ['WON', C.dim, 'bold', 30, true], [s.mode === 'pct' ? 'PCT' : 'PTS', C.dim, 'bold', 42, true]], false, 8);
  rows.forEach((x, i) => {
    if (i === gap) txt(t, '  ⋯', 9, C.dim);
    const mv = x.move ? (x.move > 0 ? ` ▲${x.move}` : ` ▼${-x.move}`) : '';
    const tag = x.hot === 'hot' ? ' 🔥' : x.hot === 'cold' ? ' 🧊' : '';
    const nm = `${x.p}${tag}${x.streak ? ` ×${x.streak}` : ''}`;
    if (sz === 'small') tableRow(t, [[x.rank, x.rank === 1 ? C.gold : C.muted, 'bold', 18], [x.p, x.me ? C.text : C.muted, x.me ? 'bold' : 'regular'], [null],
      [x.score, C.text, 'semibold']], x.me, fs);
    else {
      const r = tableRow(t, [[x.rank, x.rank === 1 ? C.gold : C.muted, 'bold', 22], [nm, x.me ? C.text : C.muted, x.me ? 'bold' : 'regular'], [null]], x.me, fs);
      if (mv) txt(r, mv, fs - 3, x.move > 0 ? C.win : C.loss, 'bold');
      for (const [v, color, width] of [[`${x.c}-${x.l}`, C.dim, 50], [x.won || '', C.gold, 30], [x.score, C.text, 42]]) {
        const cell = r.addStack(); cell.size = new Size(width, 0); cell.addSpacer(); txt(cell, v, fs, color, 'semibold');
      }
    }
  });
  w.addSpacer();
  if (sz === 'large') { txt(w, `Ranked by ${s.by}. ▲▼ since last week, × weeks won in a row.`, 9, C.dim); footer(w, d, stale); }
  return w;
}

async function picksPage(d, fam, stale) {
  const sz = sizeOf(fam), w = base(d), wk = d.week;
  w.setPadding(10, 12, 10, 12);
  pageHeader(w, d, 'My picks', wk ? `${wk.picked}/${wk.total}` : '', sz === 'small' ? 10 : 11);
  w.addSpacer(6);
  const open = d.games.filter(g => g.state === 'pre' && Date.parse(g.date) > Date.now());
  if (!wk || !open.length) {
    txt(w, wk ? 'Every game has kicked off' : 'Offseason', 13, C.text, 'bold');
    if (wk && wk.state !== 'upcoming') txt(w, `You're ${wk.me.c}-${wk.me.l} this week`, 11, C.muted);
    w.addSpacer(); return w;
  }
  if (wk.left) lockLine(w, wk.nextLock, sz === 'small' ? 11 : 12, `${wk.left} to pick · next locks `);
  else txt(w, '✓ All picked', 12, C.win, 'bold');
  w.addSpacer(6);
  const n = sz === 'large' ? 12 : sz === 'medium' ? 4 : 3, fs = sz === 'small' ? 11 : 12;
  // unpicked games first, then your picks still to kick off
  const list = [...open.filter(g => !g.pick), ...open.filter(g => g.pick)].slice(0, n);
  const t = col(w, 4);
  for (const g of list) {
    const r = row(t, 5);
    const mine = g.pick === g.away.abbr ? g.away : g.pick === g.home.abbr ? g.home : null;
    if (sz !== 'small') {
      const img = await logo((mine || g.away).logo);
      if (img) { const i = r.addImage(img); i.imageSize = new Size(fs + 4, fs + 4); }
    }
    txt(r, `${g.away.abbr} @ ${g.home.abbr}`, fs, C.text, 'semibold');
    r.addSpacer();
    if (sz !== 'small') txt(r, kick(Date.parse(g.date)), fs - 2, urgent(Date.parse(g.date)) && !mine ? C.red : C.muted);
    txt(r, mine ? mine.abbr : 'PICK', fs - 1, mine ? C.gold : C.red, 'heavy');
  }
  w.addSpacer();
  if (sz === 'large') footer(w, d, stale);
  return w;
}

async function chasePage(d, fam, stale) {
  const sz = sizeOf(fam), w = base(d), ch = d.chase;
  w.setPadding(10, 12, 10, 12);
  pageHeader(w, d, 'The chase', ch ? `#${ch.me.rank}` : '', sz === 'small' ? 10 : 11);
  w.addSpacer(6);
  if (!ch) { txt(w, 'You’re not ranked yet', 12, C.muted); w.addSpacer(); return w; }
  const gap = x => ch.mode === 'pct' ? Math.abs(x.gap).toFixed(3).replace(/^0/, '') : Math.abs(x.gap);
  const fs = sz === 'small' ? 11 : 12;
  const line = (x, up) => {
    const r = row(w, 5);
    txt(r, up ? '▲' : '▼', fs - 2, up ? C.win : C.loss, 'bold');
    txt(r, `#${x.rank} ${x.p}`, fs, C.text, 'semibold');
    r.addSpacer();
    txt(r, x.gap === 0 ? 'level' : `${gap(x)} ${up ? 'ahead' : 'behind'}`, fs - 1, C.muted);
  };
  if (ch.above) line(ch.above, true); else txt(w, '👑 You’re in first', fs, C.gold, 'bold');
  if (ch.below) line(ch.below, false);
  w.addSpacer(6);
  if (sz !== 'small') {
    txt(w, ch.splits.length ? 'ROOT FOR (your pick vs theirs)' : 'No games left where your picks differ', 9, C.dim, 'bold');
    const t = col(w, 3);
    for (const g of ch.splits.slice(0, sz === 'large' ? 10 : 3)) {
      const r = row(t, 5);
      txt(r, g.pick, fs, C.gold, 'heavy');
      txt(r, `vs ${g.vs.join(', ')}`, fs - 1, C.muted);
      r.addSpacer();
      txt(r, g.state === 'in' ? `${g.away} ${g.as}-${g.hs} ${g.home} ${g.detail}` : `${g.away} @ ${g.home} ${kick(Date.parse(g.date))}`, fs - 2, g.state === 'in' ? C.live : C.dim);
    }
  } else if (ch.splits.length) txt(w, `Root for ${[...new Set(ch.splits.map(g => g.pick))].slice(0, 3).join(', ')}`, 11, C.gold, 'bold');
  w.addSpacer();
  if (sz === 'large') footer(w, d, stale);
  return w;
}

/** Lock Screen versions of each page (iOS draws them in one color). */
function lockPage(d, fam, page) {
  const w = new ListWidget(), wk = d.week, s = d.season, ch = d.chase, W = Color.white();
  w.url = d.site;
  const me = wk && wk.table && wk.table.find(x => x.me);
  if (fam === 'accessoryCircular') {
    w.addAccessoryWidgetBackground = true;
    const c = col(w, 0);
    const [big, small] = page === 'live' ? [wk ? wk.live : 0, 'LIVE'] : page === 'week' ? [me && me.place ? ordinal(me.place) : '–', 'WEEK']
      : page === 'season' || page === 'chase' ? [s && s.rank ? `#${s.rank}` : '–', 'RANK'] : [wk && wk.left ? wk.left : '✓', wk && wk.left ? 'LEFT' : 'SET'];
    txt(c, big, 18, W, 'heavy').centerAlignText(); txt(c, small, 8, W, 'bold').centerAlignText();
    return w;
  }
  const lines = [];
  if (page === 'live') {
    const ls = d.games.filter(g => g.state === 'in');
    (ls.length ? ls : d.games.filter(g => g.state === 'pre')).slice(0, 3).forEach(g => lines.push(g.state === 'in'
      ? `${g.away.abbr} ${g.away.score}-${g.home.score} ${g.home.abbr} ${g.pick ? (MARK[g.status] || MARK.none)[0] : ''}` : `${g.away.abbr}@${g.home.abbr} ${kick(Date.parse(g.date))}`));
  } else if (page === 'week' && wk) {
    if (me) lines.push(`${wk.label}: ${me.c}-${me.l}, ${me.place ? ordinal(me.place) : '–'}`);
    wk.table.slice(0, 2).filter(x => !x.me).forEach(x => lines.push(`${x.place ? ordinal(x.place) : '–'} ${x.p} ${x.c}-${x.l}`));
  } else if ((page === 'season' || page === 'chase') && s) {
    lines.push(`#${s.rank || '–'} of ${s.players} · ${s.score}`);
    if (ch && ch.above) lines.push(`${ch.above.gap === 0 ? 'Level with' : (ch.mode === 'pct' ? Math.abs(ch.above.gap).toFixed(3).replace(/^0/, '') : Math.abs(ch.above.gap)) + ' behind'} ${ch.above.p}`);
    if (page === 'chase' && ch && ch.splits.length) lines.push(`Root for ${[...new Set(ch.splits.map(g => g.pick))].slice(0, 3).join(', ')}`);
    else if (ch && ch.below) lines.push(`${ch.below.p} ${ch.below.gap === 0 ? 'level' : 'behind you'}`);
  } else return null;
  if (fam === 'accessoryInline') { txt(w, '🏈 ' + (lines.slice(0, 2).join(' · ') || headline(d)), 12, W); return w; }
  lines.slice(0, 3).forEach((l, i) => txt(w, l, i ? 12 : 13, W, i ? 'regular' : 'bold'));
  return w;
}

// Lock Screen (drawn in one color by iOS)
function lockCircular(d) {
  const w = new ListWidget(), wk = d.week, s = d.season;
  w.addAccessoryWidgetBackground = true;
  w.url = d.site;
  const c = col(w, 0); c.centerAlignContent();
  const t1 = txt(c, wk && wk.left ? wk.left : s && s.rank ? `#${s.rank}` : '✓', 20, Color.white(), 'heavy'); t1.centerAlignText();
  const t2 = txt(c, wk && wk.left ? 'LEFT' : s && s.rank ? 'RANK' : 'SET', 8, Color.white(), 'bold'); t2.centerAlignText();
  return w;
}
function lockRect(d) {
  const w = new ListWidget(), wk = d.week, s = d.season;
  w.url = d.site;
  txt(w, `🏈 ${wk ? wk.label : 'Pick’Em'}${s && s.rank ? ` · #${s.rank} of ${s.players}` : ''}`, 13, Color.white(), 'bold');
  if (wk && wk.left) lockLine(w, wk.nextLock, 12, `${wk.left} left · locks `);
  else if (wk) txt(w, `${wk.me.c}-${wk.me.l} · ${place(wk.me.place, wk.me.tied)} this week`, 12, Color.white());
  const g = d.games.find(x => x.state === 'in' && x.pick) || d.games.find(x => x.state === 'pre' && x.pick);
  if (g) {
    const [m] = MARK[g.status] || MARK.none;
    txt(w, g.state === 'in' ? `${g.away.abbr} ${g.away.score}-${g.home.score} ${g.home.abbr} ${m} ${g.detail}` : `Next: ${g.pick} · ${kick(Date.parse(g.date))}`, 12, Color.white());
  }
  return w;
}
function lockInline(d) {
  const w = new ListWidget(), wk = d.week, s = d.season;
  w.url = d.site;
  const bits = [];
  if (wk && wk.left) bits.push(`${wk.left} left, locks ${kick(wk.nextLock)}`);
  else if (wk && wk.me.c + wk.me.l) bits.push(`${wk.me.c}-${wk.me.l} ${place(wk.me.place, wk.me.tied)}`);
  if (s && s.rank) bits.push(`#${s.rank} season`);
  txt(w, '🏈 ' + (bits.join(' · ') || headline(d)), 12, Color.white());
  return w;
}

function message(title, body) {
  const w = new ListWidget();
  w.backgroundColor = C.bg;
  w.setPadding(12, 12, 12, 12);
  const h = row(w, 5);
  const dot = h.addStack(); dot.size = new Size(9, 9); dot.cornerRadius = 4.5; dot.backgroundColor = C.red;
  txt(h, "PICK'EM", 10, C.text, 'heavy');
  w.addSpacer();
  const t = txt(w, title, 14, C.text, 'bold'); t.lineLimit = 2;
  const b = txt(w, body, 11, C.muted); b.lineLimit = 4;
  w.addSpacer();
  return w;
}

/** When to draw again: soon while games are on, else by the next kickoff (iOS decides in the end). */
function nextRefresh(d) {
  const t = Date.now(), wk = d.week;
  if (wk && wk.live) return new Date(t + 5 * 60e3);
  const soon = wk && wk.nextKick ? Math.max(t + 5 * 60e3, Math.min(wk.nextKick + 60e3, t + 60 * 60e3)) : t + 60 * 60e3;
  return new Date(soon);
}

async function build(family, d, stale, page = 'home') {
  if (page === 'auto') page = autoPage(d);
  if (family && family.startsWith('accessory') && page !== 'home' && page !== 'picks') {
    const w = lockPage(d, family, page);
    if (w) return w;
  }
  if (page === 'live') return livePage(d, family, stale);
  if (page === 'week') return weekPage(d, family, stale);
  if (page === 'season') return seasonPage(d, family, stale);
  if (page === 'picks') return family && family.startsWith('accessory') ? build(family, d, stale, 'home') : picksPage(d, family, stale);
  if (page === 'chase') return chasePage(d, family, stale);
  switch (family) {
    case 'accessoryCircular': return lockCircular(d);
    case 'accessoryRectangular': return lockRect(d);
    case 'accessoryInline': return lockInline(d);
    case 'medium': return medium(d, stale);
    case 'large': case 'extraLarge': return large(d, stale);
    default: return small(d, stale);
  }
}

// ---------------------------------------------------------------- run
async function render(auth, family, league, page) {
  try {
    const {data, stale} = await getStats(auth, league);
    data.site = auth.site;
    const w = await build(family, data, stale, page);
    w.refreshAfterDate = nextRefresh(data);
    return w;
  } catch (e) {
    const w = e instanceof NeedLogin ? message('Log in again', 'Open Scriptable and run this script to log in to Pick’Em.')
      : message('Can’t reach Pick’Em', e.message || String(e));
    w.refreshAfterDate = new Date(Date.now() + 15 * 60e3);
    return w;
  }
}

async function choose(title, message, labels) {
  const a = new Alert();
  a.title = title; if (message) a.message = message;
  for (const l of labels) a.addAction(l);
  a.addCancelAction('Back');
  return a.presentSheet();
}
async function menu(auth) {
  const i = await choose("Pick'Em widget", `Logged in as ${auth.user}${auth.league ? ` · ${auth.league}` : ''}`,
    ['Preview a page', 'How to set up pages', 'Choose league', 'Log out']);
  if (i < 0) return;
  if (i === 3) { Keychain.remove(KEY); for (const f of fm.listContents(DIR)) fm.remove(fm.joinPath(DIR, f)); return; }
  if (i === 1) {
    const a = new Alert();
    a.title = 'Pages';
    a.message = 'Each widget shows one page. Long-press the widget, tap Edit Widget, and type the page in Parameter:\n\n' +
      PAGES.map(p => `${p}: ${PAGE_NAMES[p]}`).join('\n') +
      '\n\nAdd a league after a comma, e.g. "season, family". Add "plain" to leave out team logos (for the Clear and Tinted Home Screen styles), e.g. "live, plain". To swipe between pages, add several widgets of the same size and drag one on top of another to make a Smart Stack.';
    a.addAction('OK'); await a.presentAlert();
    return menu(auth);
  }
  if (i === 2) {
    const {data} = await getStats(auth, auth.league);
    const j = await choose('Default league', 'Used when a widget doesn’t name one.', data.leagues.map(lg => lg === data.league ? `${lg} ✓` : lg));
    if (j >= 0) { auth.league = data.leagues[j]; saveAuth(auth); }
    return menu(auth);
  }
  const p = await choose('Which page?', null, PAGES.map(x => `${PAGE_NAMES[x]} (${x})`));
  if (p < 0) return menu(auth);
  const sizes = [['Small', 'small'], ['Medium', 'medium'], ['Large', 'large'], ['Lock Screen', 'accessoryRectangular']];
  const z = await choose(PAGE_NAMES[PAGES[p]], null, sizes.map(x => x[0]));
  if (z < 0) return menu(auth);
  const w = await render(auth, sizes[z][1], auth.league, PAGES[p]);
  const how = {small: 'presentSmall', medium: 'presentMedium', large: 'presentLarge', accessoryRectangular: 'presentAccessoryRectangular'}[sizes[z][1]];
  await w[how]();
  return menu(auth);
}

/** The widget's Parameter: a page name and/or a league, in either order, separated by a comma. */
function readParam(text) {
  let page = 'home', league = '', plain = false;
  for (const bit of String(text || '').split(',').map(x => x.trim()).filter(Boolean)) {
    const b = bit.toLowerCase();
    if (PAGES.includes(b)) page = b; else if (b === 'plain' || b === 'nologos') plain = true; else league = bit;
  }
  return {page, league, plain};
}

const param = readParam(args.widgetParameter);
PLAIN = param.plain;
let auth = loadAuth();
if (config.runsInWidget || config.runsInAccessoryWidget) {
  const w = auth ? await render(auth, config.widgetFamily, param.league || auth.league, param.page)
    : message('Set up Pick’Em', 'Open Scriptable and run this script once to log in.');
  Script.setWidget(w);
} else {
  if (!auth) {
    try { auth = await login(null); }
    catch (e) { const a = new Alert(); a.title = 'Couldn’t log in'; a.message = e.message; a.addAction('OK'); await a.presentAlert(); }
  }
  if (auth) {
    try { await menu(auth); }
    catch (e) {
      if (e instanceof NeedLogin) { auth = await login(auth).catch(() => null); if (auth) await menu(auth); }
      else { const a = new Alert(); a.title = 'Pick’Em'; a.message = e.message || String(e); a.addAction('OK'); await a.presentAlert(); }
    }
  }
}
Script.complete();
