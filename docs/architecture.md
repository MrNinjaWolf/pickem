# How Pick'Em is built

A short map of the moving parts, for whoever works on the app next. The README covers setting it up; the decisions
behind the design are in [decisions/](decisions/).

## The pieces

```mermaid
flowchart LR
  subgraph Phone["Phone or computer"]
    App["Web app (phone-app/)<br>index.html, app.js, sw.js"]
  end
  subgraph Netlify
    Static["Static files<br>(publish = phone-app)"]
    Fns["Functions /api/*<br>(netlify/functions)"]
    Job["Scheduled job<br>pickem-mail, every 15 min"]
    Blobs[("Netlify Blobs<br>weekly offsite copies")]
  end
  subgraph Firebase
    Auth["Authentication<br>username@pickem.app logins"]
    DB[("Realtime Database<br>+ security rules")]
  end
  ESPN["ESPN public API<br>schedule, scores, logos"]
  Gmail["Gmail (SMTP)"]
  Push["Push services<br>Google, Apple, Mozilla, Microsoft"]

  App -- "HTML, JS, CSS" --> Static
  App -- "sign in, token refresh" --> Auth
  App -- "picks, settings (REST + live stream)" --> DB
  App -- "games and scores" --> ESPN
  App -- "admin tools, hidden picks, widget, error reports" --> Fns
  Fns -- "checks the caller's token" --> Auth
  Fns -- "as the mailer login or the service account" --> DB
  Job -- "kickoff times and teams, sent records, backups" --> DB
  Job -- "this week's games" --> ESPN
  Job -- "results and reminders" --> Gmail
  Job -- "notifications" --> Push
  Job -- "weekly copy" --> Blobs
```

- **The app** has no build step. `index.html` loads `theme.js` (colors before the page draws) and `app.js` (an ES
  module) which imports `pickem-core.js` (rules of the game, shared with the server) and `fx.js` (motion);
  `cfp-core.js` (the college playoff bracket) loads the first time its page opens. `sw.js` keeps a copy on the phone.
- **Firebase** holds everything that changes. The app talks to it directly over REST; the database rules
  (`database.rules.json`) decide who may read and write what, so the app needs no server for picks.
- **Netlify functions** do what a player's own login can't: anything with the administrator's Firebase credential
  (creating, renaming and deleting logins, installing the rules, restoring backups), anything as the read-only
  `mailer` login (other players' picks before kickoff are hidden from players), and sending email and notifications.
- **The scheduled job** (`pickem-mail.mjs`, every 15 minutes) saves each game's kickoff time and teams (the rules use
  them to lock picks and to accept only a real team), sends the emails and notifications, saves the daily backup and
  the weekly offsite copy, tidies up old records, and records any step that failed under Settings > Activity.

## The database

| Path | What | Read by | Written by |
| --- | --- | --- | --- |
| `access/<user>/leagues/<league>` | which leagues a login sees | the login, admins, mailer | admins |
| `leagues/<league>/profiles` | the player list | the league | admins |
| `leagues/<league>/picks/<week>/<player>/<game>` | a pick: one of the game's two teams | the league (unless picks are hidden) | that player before kickoff; admins |
| `leagues/<league>/settings`, `names`, `archive` | league settings, team names, past seasons | the league | admins |
| `emails/<user>` | email address | that login, admins, mailer | that login, admins |
| `push/<user>/<id>` | a phone's notification subscription (known push services only) | that login, mailer | that login; mailer deletes |
| `prefs/<user>` | which emails and notifications a player wants | that login, mailer | that login |
| `kickoffs/<week>/<game>` | kickoff time (locks picks) | signed-in logins | mailer |
| `teams/<week>/<game>` | the two teams `{a, h}` (a pick must be one) | mailer | mailer |
| `settings/notify`, `settings/cfp` | admin settings for messages and the CFP page | admins, mailer (cfp: everyone) | admins |
| `cfp/<season>/lock`, `cfp/<season>/brackets/<league>/<player>` | CFP bracket lock time, brackets | private until the lock | the player before the lock |
| `mail/sent`, `mail/final`, `mail/cleaned` | what was sent to whom | admins, mailer | mailer |
| `resets/<hash>`, `resetlog/<user>` | password reset links (hashed), last request time | mailer | mailer |
| `log/<id>` | admin activity, kept 180 days | admins, mailer | admins and mailer, add only |
| `errors/<day-hash>` | problems reported by phones and the job, kept 14 days, nothing personal | admins, mailer | mailer |
| `backups/<id>`, `backupIndex/<id>` | daily copies, kept 30 days | admins (index: mailer too) | mailer, add only |
| `once/<key>` | idempotency keys for admin buttons, kept a day | mailer | mailer |
| `vapid` | the push keys | mailer | mailer, once |

Everything else is refused (`.read` and `.write` are false at the top). The rules are tested against Firebase's
emulator in `tests/rules/rules.test.mjs`.

## Server API

Every function answers POST only, with JSON, and has a per-address rate limit (Netlify). `idToken` is the caller's
Firebase ID token; the function asks Firebase who it belongs to before trusting anything in it.

| Path | Body | Who | Answer | Limit / min |
| --- | --- | --- | --- | --- |
| `/api/config` (GET) | | anyone | `{databaseUrl, apiKey, vapidPublicKey, admin, context}` | 60 |
| `/api/picks` | `{idToken, league}` | a player in that league | the league's picks, others' hidden before kickoff (`{picks, hidden}`) | 120 |
| `/api/widget` | `{idToken, league?}` | a player | this week, last week and the season for a home-screen widget | 30 |
| `/api/report` | `{what, page?}` | anyone | `{ok}`; the error is stored scrubbed of personal data | 10 |
| `/api/reset-request` | `{username}` | anyone | always the same answer; emails a one-hour link if there's an email | 6 |
| `/api/reset` | `{token, password}` | holder of a link | `{ok, user}` | 12 |
| `/api/test-push` | `{idToken}` | a player | sends a test notification to their phones | 6 |
| `/api/test-email` | `{idToken}` | admin | sends a test email to the admin | 6 |
| `/api/admin-send` | `{idToken, key}` | admin | sends reminders now; `key` makes a retried tap safe | 10 |
| `/api/admin-create-login` | `{idToken, user, password}` | admin | `{ok}` or `EMAIL_EXISTS` | 20 |
| `/api/admin-password` | `{idToken, user, password}` | admin | `{ok}` | 20 |
| `/api/admin-rename` | `{idToken, league, from, to}` | admin | `{ok, moved}`: picks, brackets and settings move in one update | 20 |
| `/api/admin-remove-login` | `{idToken, user, league}` | admin | `{ok, login}`: deletes a login in no other league, with its email, push, prefs and reset links | 20 |
| `/api/admin-rules` | `{idToken, install?}` | admin | `{ok, upToDate, installed}` | 20 |
| `/api/admin-backup` | `{idToken, action: 'now' \| 'restore' \| 'offsite' \| 'offsite-get', id?, league?, key?}` | admin | a new copy; a restore (after a copy of now); the offsite list; one offsite copy | 10 |

Errors come back as `{error}` with 400 (bad input), 401 (log in again), 403 (not allowed), 404, 409 (conflict, such as
a login still in another league), 405 (not POST), 413 (too long) or 5xx (a service is down or not set up). Every call
to another service gives up after a few seconds (`TIMEOUT` in `lib/pickem.mjs`), so a slow ESPN or Gmail never holds a
function until Netlify stops it.

## Security in layers

1. **Database rules**: who reads and writes each path, the shape and type of every value players can write, picks
   locked at kickoff and limited to the game's teams, notification addresses limited to the real push services.
2. **Functions**: check the caller's token with Firebase, refuse non-administrators before touching anything, limit
   requests per address, and check names and keys before using them in a path (`tests/functions.test.mjs`).
3. **The page**: a strict Content-Security-Policy (`phone-app/_headers`), no inline scripts, every name escaped before
   it goes into the page (`tests/visual/shoot.mjs` names a player like an HTML tag to prove it).
4. **Secrets** live only in Netlify's environment variables; nothing secret is in the app or the repository.

## Tests

| Command | What |
| --- | --- |
| `npm test` / `npm run coverage` | unit tests and the functions' checks, with coverage limits (CI runs coverage) |
| `npm run test:rules` | the database rules, on Firebase's emulator |
| `npm run shots -- --replay` | every page in a browser with ESPN's saved answers: layout, console errors, XSS, accessibility |

## If something breaks

Settings > Activity lists problems from phones and the scheduled job for 14 days. Settings > Backups restores a league
from a daily copy; the README's "If the database is lost" section covers starting again from an offsite copy.
