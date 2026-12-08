# NFL Pick'Em

A web app for weekly NFL picks, plus a College Football Playoff page. Netlify publishes the
`phone-app` folder (see `netlify.toml`). Logins and picks are stored in Firebase. Files outside
`phone-app` never go on the website.

## Where things are

- `phone-app/index.html` (the page and its icon set), `app.css` and `app.js` (the app, loaded as a module). There's no build step.
  `fx.js` has the motion and feedback helpers, `fonts/` the self-hosted Archivo (with its license, `OFL.txt`), and
  `404.html` the page for an address that doesn't exist. `theme.js` applies Settings > Appearance before the page
  draws. `privacy.html` and `terms.html` are the privacy policy and terms (linked from the login screen, Settings and
  How it works; read them over and change anything that doesn't match how you run the league). `robots.txt` and
  `sitemap.xml` are for search engines (they name `https://dak-nfl.netlify.app`, like the link previews).
- `phone-app/pickem-core.js`: the logic the app and the server share, so they always agree (the weeks of a
  season, reading ESPN's games, standings and their ranking, which picks to show while picks are hidden).
- `phone-app/cfp-core.js`: the College Football Playoff bracket, also shared with the server.
- `netlify/functions/`: the server side (emails, notifications, backups, admin tools, `/api/picks`, `/api/config`, `/api/widget`).
- `database.rules.json`: the database's security rules. `tests/`: the tests (see Tests below).
- `docs/architecture.md`: how the pieces fit (a diagram, the database's paths, every `/api/...` call and its answer,
  the layers of security). `docs/decisions/`: short records of the choices behind it.
  `docs/redesign-plan.md`: the plan behind the current look, from seven videos on app polish.
- `widget/`: the iPhone Home Screen and Lock Screen widget (a [Scriptable](https://scriptable.app) script) and its
  setup steps; it reads `/api/widget` (`netlify/functions/widget.mjs`).

## How access works

- **Logins:** usernames become Firebase accounts named `<username>@pickem.app`.
- **Databases:** a login only sees a database (league) when it's tagged with
  `access/<username>/leagues/<league> = true`. A login with no tag sees nothing.
- **Players:** a name on a league's list belongs to the login with the same name (capitals
  don't matter). Each person can only make picks for their own name, and the database rules
  enforce this.
- **Administrator:** taps their picture at the top right for **Settings**; the administrator's pages are listed under
  **League admin**, **League rules**, **Messages** and **Maintenance**. Administrators carry a mark on their Firebase login, which the database rules and the
  server check. The first administrator is `PICKEM_ADMIN` in Netlify (`dakota` unless set); installing the
  database rules from Settings > Database rules gives that login the mark. To add another administrator, set
  `PICKEM_ADMIN` to their username, redeploy, and install the rules again (the earlier administrator keeps
  their mark).
- The app reads the Firebase database URL and Web API key from Netlify (`PICKEM_DB_URL`,
  `PICKEM_API_KEY`, through `/api/config`), so the login screen only asks for a username and password.

## Two columns: iPhone Duo, iPads and computers

The iPhone Duo gets two columns when it's unfolded (its 7.6" inner screen, about 626 x 890
points). Safari doesn't say which iPhone it is, so the app recognises the Duo by that screen size on
an iPhone touch screen. Folded (the 5.4" cover screen), it uses one column like every other phone. Any screen
1,024 points wide or more (an iPad in landscape, a computer) gets the same two columns. With two columns:

- **Picks:** every game in a list on the left; the chosen game's matchup and stats on the right.
  Picking moves on to the next open game.
- **Live** (NFL and CFP): live games on the left; the chosen game's page with play-by-play on the right.
- **CFP bracket:** the whole bracket fits on screen without scrolling sideways.
- **Profile and Admin:** settings in two columns.

On the Duo, folded or unfolded, the tabs sit in the strip down the right edge, under the clock, instead of a row at
the bottom (the app spots the strip as a right safe-area inset with none on the left; `checkRail()` in `app.js`).

**Settings > Layout** (on those screens) can force one or two columns, and shows the screen size the app
sees (useful if a future model needs the numbers adjusted in `duoScreen()` in `phone-app/app.js`).

## On the phone

- **Getting around:** a bar at the top (the Pick'Em mark, NFL | CFP, the week with ‹ ›, and your picture) and the
  tabs at the bottom (Live, Picks, Scorecard, Standings; on the CFP page Live, Top 25, Bracket, Standings). The mark
  goes back to this week's picks from anywhere. Your picture opens **Settings**.
- **Learning the game:** the first time a player opens Picks, a welcome card shows their league and who's in it, with
  one button, **Make your picks**. The first game then has a hint on what to tap; after the first pick, a one-line tip
  says picks lock at kickoff (until it's put away); and a line on moving between games shows until the first swipe.
  **How it works** (in Settings, and behind the ⓘ chips) covers picking, locks, how standings are ranked, week
  winners, pick privacy, and the bracket's scoring and tiebreaker. The CFP bracket has its own first-time card.
- **Picks** has two views, switched by the two icons beside the status line ("13 left · next locks Sun 12:00 PM"):
  **One at a time** (each game's teams, ESPN's win chance, and More stats folded below) and **All games** (one compact
  row per game, open games first: tap a team to pick it, or the time in the middle for the matchup and stats).
  The teams in One at a time are on the first screen, even on the smallest iPhones. Picks opens on One at a time while
  there are games left to pick, and on All games once they're all picked; finishing your picks in One at a time
  switches to All games. A view chosen by hand holds until you leave Picks or change weeks. Tapping a team picks
  it; tapping the other team changes it (tapping your pick again doesn't clear it). **Matchup & stats** on each
  open game in the list shows the details, with the teams to pick from. **Clear my picks for this week** is at the
  bottom. When every open game is picked, a **You're all set** card says so.
- While you're picking, **One at a time** goes through every game you can still pick or change, in kickoff order
  ("Game 3 of 11"). It opens on the first game without a pick; **swipe** sideways, tap the **‹ ›** arrows (or use
  the arrow keys) to go to the game before or after. Picking a team moves on to the next game without a pick; a
  game you've already picked shows your pick, and tapping the other team changes it.
- Once everything is picked (and for past weeks), **One at a time** shows **your picks, game by game**: a card per
  game in kickoff order to swipe through (or use the arrows or the dots). Your team is ringed in gold; before
  kickoff there's a countdown, ESPN's win chance and a **Switch** to the other team; during the game the score and
  whether your pick is winning; after it, a ✓ or ✗. It opens on the game being played, else the next to kick off,
  and the dots underneath show each game's result.
- Picks shows how many picks you have left and when the next one locks; the Picks tab and the Home Screen
  icon show the count too (the icon where the phone supports it). Looking at another week shows a **Back to
  this week** button. Kickoff times are in the phone's own time zone.
- After a player's first picks, Picks asks for their email if their account has none (**Not now** asks again in 30
  days; nothing asks for it before then, so a new player gets straight to picking), then offers reminders once (on
  iPhone Safari, it explains Add to Home Screen first, which notifications need).
- **Weeks:** tap the week's name for the whole season, or swipe sideways on the Scorecard or Picks > All games.
  (In One at a time, a sideways swipe moves between that week's games instead.)
- **Scorecard:** one compact column per player, with the names pinned at the top while it scrolls. Your column comes
  first, then everyone who picked that week; players who haven't picked go last, dimmed.
- **Standings:** a line at the top says how the league ranks (see below). Arrows show who moved since before
  the latest week, and the **Season race** chart follows everyone's ranking number week by week (tap it for each
  player's number). Tap a player's name (here or on the Scorecard) to compare their picks with yours: how often
  you agree, and who was right when you didn't.
- Picks arrive live: the app keeps a connection open to the database while it's on screen, so a pick shows
  up on everyone's phone as soon as it's made (with pick privacy on, it checks every 30 seconds instead).
- Everything updates by itself; **pull down** at the top of a page to check again. A banner appears only when
  something's wrong (offline, or ESPN can't be reached), with **Try again**.
- **Opening the app** shows what's saved on the phone straight away (this week's games, the league's picks), then
  checks for anything newer: it doesn't wait on the network first, so a weak signal at the stadium still opens
  straight to the picks. It opens on the week ESPN last gave as the current one.
- **Offline:** picks made with no signal show at once and wait on the phone (the banner counts them: "Your 2 picks
  will be saved when you're back online"). When the phone reconnects they're sent straight away, with a message
  that they're saved. CFP bracket picks work the same way, and a bracket waiting to be saved survives closing the
  app.
- Every password box has a **Show** button, and in Settings > Account the password is asked for only when you change
  your email.
- **Settings** is a list of rows, each opening its own page (with a ⓘ for what the page is for): Account,
  Notifications, Appearance, League (in more than one), Layout (two-column screens), How it works and Log out; then,
  for the administrator, the Admin pages (see Admin tools). Every switch and choice saves itself as you change it, and
  says so; a new league shows a short checklist (add players, your email, install the database rules).
- **Appearance:** Dark (the original look, and the default), Light, or Match phone (follows the phone's own dark
  mode, switching as it does). Each phone keeps its own choice. The light page uses ESPN's regular team logos, since
  the dark-background versions have white outlines.
- **Search** (Settings > Search on a phone; the magnifier at the top on a wider screen) finds any Settings page, a
  week, this week's teams and the league's players, and jumps there. With a keyboard: **/** or **Ctrl+K** (⌘K)
  opens it, **1-4** switch tabs, **[ ]** change weeks, **← →** move between games in One at a time, **t** goes to
  this week's picks, **r** checks for new scores and picks, **,** opens Settings, **Esc** closes what's open, and
  **?** lists them all. Buttons with a shortcut show it when the pointer rests on them.
- **Asking first:** anything hard to take back (removing a player or a team-names profile, a new password, a send to
  everyone, restoring a backup, logging out with picks still waiting to send) asks in the app's own dialog, with the
  risky button in red. A tap on the dimmed page around it (or Escape) is the same as Cancel; a tap inside it never is.
  **Clear my picks for this week** doesn't ask: it clears at once and the message at the bottom has **Undo**.
- **Back and closing:** sheets follow your finger and can be flicked down to close; Android's back gesture (and the
  browser's Back) closes the open sheet or dialog first, then steps back through Settings pages and tabs to Picks,
  before it leaves the app. Tapping the tab you're on scrolls it back to the top.
- **Help:** How it works ends with common questions (a forgotten password, the wrong team picked, why a pick can't
  change, a score that looks wrong, who sees your picks, stopping emails or notifications) and who to ask: the
  league's administrator.
- **When something breaks:** if part of the app hits an error, a red bar says so with a **Reload** button (picks are
  already saved). Printing a page (the Scorecard or Standings, say) gives a plain black-on-white copy without the
  bars and buttons.
- **Speed:** the weeks either side of the one you're looking at load in the background (and when your finger heads
  for the arrows), so changing weeks is instant. If the network takes more than a couple of seconds when the app
  opens, the copy saved on the phone opens instead and the new version is kept for next time.
- **Feel** (`phone-app/fx.js` has the helpers; the rest is CSS in `app.css`). Everything you can tap shrinks a little
  and springs back; things that move to a place use one spring. Scores and totals roll to their new numbers. A tap
  you can feel (Android, and iPhone with Safari 18 or later) marks a pick, finishing the week's picks, pull to refresh
  catching, and a result landing while you watch. Only the LIVE dot keeps moving; each page has one arrival moment.
  Lists that scroll sideways fade at whichever edge has more.
  - Picking in One at a time: the chosen team springs up with a check and the other fades, then the next game
    slides in and the progress bar grows. The picks-left badge bounces as it counts down and turns into a ✓.
    In All games and Matchup & stats a short message shows the team's logo.
  - When a game goes final while you're watching, a right pick pulses green and a wrong one shakes (Picks and
    the Scorecard).
  - **Live:** the LIVE dot pulses, a football marks who has the ball (sliding over when it changes), and a game in
    the red zone glows. With nothing on, a countdown ticks to the next kickoff, with what's coming up and the
    latest results.
  - **Standings:** the race lines draw in when you arrive, and rows slide when the order changes.
  - **CFP bracket:** lines join each game to the next round, with your winners' path in gold; a pick slides
    the team into its next spot; round chips fill as you go and get a ✓.
  - **Celebrations** (each one switched on or off in Settings > Celebrations): confetti when you finish the week's picks, a card
    with confetti for winning the week or a perfect week (once, within a week of it ending), and a trophy card for
    your CFP national champion pick.
  - Loading shows placeholders shaped like what's coming (a game row, a live card, a table row); sheets can be
    dragged down to close; the football turns as you pull to refresh; a short opening screen shows while the app
    starts.
  - Phones set to **Reduce Motion** get fades instead of movement, and no confetti.
- **Bragging rights** (each one switched on or off in **Settings > Competition**; the rules are in `pickem-core.js`):
  - 👑 beside the latest week's winner (Scorecard, Standings, Compare) until the next week is final, and 🏆 beside the
    defending champion all next season (from the season archive; once the Super Bowl is final, the new champion).
  - **Winner card:** for four days after a week ends, Picks opens with who won it for everyone: their score, the
    tiebreaker when it decided it, weeks won in a row, and their best call (a right pick few others made). **See the
    week** opens it on the Scorecard; the × puts it away.
  - **Gold column** on the Scorecard for the week's winner once the week is final.
  - **Weeks won in a row** in the trophy case (and on the winner card).
  - **Week race** on the Scorecard while the week is being played: who would win if the games being played ended now,
    who can still win, who's out, who has clinched, and the teams each player needs. It counts the +/- tiebreaker: when
    players could finish level on correct picks, any final margin is possible in the unfinished games, so a player
    only stays in if they can still come out ahead (or level) on +/-, and a player who can't lose on +/- has clinched
    (`weekRace` in `pickem-core.js`).
    With pick privacy on, the part that needs picks waits until every game has kicked off.
  - **⚡ Lone-wolf picks:** a team only one player picked, in a game three or more picked; it glows if it wins.
  - **Weekly awards** once a week is final, on the Scorecard and in the results email: Upset of the week (the winning
    pick the smallest share of the league made, under half) and Ouch (another game most of the league got wrong).
  - **🔥 / 🧊 hot and cold** on Standings: a player's share of right picks over the last three finished weeks, 10 points
    better or worse than the league's (players need two of the three weeks).
  - **Hall of Champions** on Standings: each saved season's champion, CFP bracket winner and most weeks won.
  - **The end of the season:** when the Super Bowl is final, the champion gets a trophy card with confetti and everyone
    else a card saying who won and where they finished (Settings > Celebrations); the results email leads with the
    champion. The season then saves itself to the archive (see Season archive).
- **Team names:** when the league uses custom team names, a chip on Picks (beside the view icons) shows which names
  you see; tap it to choose the league default, Regular names, or any of the league's profiles. The choice is kept
  on that phone. If the administrator makes everyone use one profile, the chip shows it with a lock.
- **Logos and colors:** team logos are ESPN's versions made for dark backgrounds (the regular ones on the light
  page), resized by ESPN's image service (much smaller downloads); if a team has none, the regular logo is used. The Scorecard shows each pick's
  logo on a white circle, so it uses the regular logo there. Near-black team colors (Pittsburgh,
  Houston, Las Vegas) give way to the team's other color, and dark navies are lightened, so they show up.

## Database rules

`database.rules.json` holds the database's security rules. After an update, install them from the
app: **Settings > Database rules > Install** (it also says whether the installed rules are up to date).
This needs `FIREBASE_SERVICE_ACCOUNT` (see Password resets below). Install new rules after the new
version of the app is live: a phone still running an older copy may show the red sync dot until the
app is reopened.

## Things to know

- Creating logins (Settings > Add a player) goes through the server (it needs `FIREBASE_SERVICE_ACCOUNT`).
  With that set up, switch off Firebase's public sign-up so nobody else can make accounts:
  Authentication > Settings > User actions > untick **Enable create (sign-up)**. Settings > Database rules checks
  whether it's on (without creating anything) and, if it is, says so there and in **Get your league ready**.
- Picks lock at kickoff, in the app and in the database rules, and a pick must be one of the game's two teams. The
  scheduled job saves each game's kickoff time and teams every 15 minutes (`/kickoffs` and `/teams`); that part only
  needs `PICKEM_DB_URL`, `PICKEM_API_KEY` and `PICKEM_MAILER_PASSWORD`, so picks lock even before Gmail is set up.
- Everything players can write is checked by the database rules for its type and size: picks (a team, for a real
  week and game), email addresses, notification choices, CFP brackets and phone notification subscriptions. A
  subscription must point at one of the push services phones use (Google, Apple, Mozilla, Microsoft); the server
  checks the same before sending, so a made-up one can't make it call another site.
- Every call the server makes to another service (ESPN, Firebase, Gmail, a push service) gives up after a few
  seconds. If one is down, the scheduled job does the rest of its work, records the problem (Settings > Activity)
  and tries again 15 minutes later.
- Speed: `index.html` asks for `app.js` and the files it imports at the same time (`modulepreload`; in a test with
  150 ms per request they finished in 329 ms instead of 502 ms) and opens the connections to ESPN and Google early.
  The font is cached for a year (`_headers`). Netlify compresses the files it sends (Brotli or gzip) on its own, and
  the server's answers are small JSON.
- **Week winner:** the most correct picks once every game of the week is final. From Week 12 of 2026 on, a tie
  goes to +/− for the week: each pick adds the points its team won by or subtracts the points it lost by, and a game
  you didn't pick counts as a loss by its margin (so skipping never helps). Still tied: they share the week. Weeks
  before then keep their shared wins (`WEEK_TB_FROM` in `pickem-core.js`). The Scorecard's leader line shows the
  tiebreaker when it decides it, and the trophy case, weeks won, the week's celebration and the results email all
  use it.
- **Standings** rank the way each league chooses (**Settings > Standings**), so players who join late aren't
  punished for the weeks they missed. The app, the results emails, the season archive and the CSV all use it:
  - **Pct since joining** (the default): correct picks ÷ the games played since the player's first week.
    Weeks before then don't count (they show — on Standings); a skipped game, or a forgotten week, counts as a
    miss, so skipping hard games doesn't help. A player needs 3 weeks to be ranked (1-8, your choice; early in
    the season, as many weeks as anyone has). Ties go to +/− per game, then more correct picks.
  - **Fill in weeks before joining:** correct picks, with each week before a player joined counted as that
    week's league average (rounded) or lowest score, among the players who picked that week (shown in italics).
  - **Drop worst weeks:** correct picks, leaving out each player's 1-8 worst finished weeks (crossed out). A
    missed week counts as 0, so it's left out first.
  - **Total correct picks:** the most correct picks for the season; a missed week counts as 0.

  For the last three, ties go to +/− (each pick adds the margin its team won by, or subtracts the margin it lost
  by), then Pct. A player joins in the first week they pick anything; under **When each player joined** you can
  choose another week for someone (an earlier week makes the weeks they missed count). Changing the ranking
  re-ranks the whole season at once; weekly winners, perfect weeks and streaks are the same either way. Saving it
  needs the latest database rules. Preseason rankings always go by correct picks.
- The weeks come from ESPN's calendar: preseason, Weeks 1-18, then Wild Card, Divisional,
  Conference Championship and Super Bowl. The Pro Bowl is skipped.
- Preseason picks count only toward the **Preseason rankings** on Standings, and no emails or
  notifications go out for the preseason.
- In the offseason the app opens on last season's Super Bowl with an offseason note.
- `phone-app/_headers` adds security headers to every page: the app can't be shown inside another
  site, and scripts and connections are limited to this site, Firebase and ESPN. If the app ever
  needs a new outside address, add it to the `Content-Security-Policy` line there. (Styles still allow inline
  `style` attributes, because the app sets team colors that way.)
- Every function at `/api/...` has a per-address rate limit (`rateLimit` in its `config`), and the settings the tests
  use to point the server at fake services (`ESPN_BASE`, `PICKEM_AUTH_BASE`, `SMTP_HOST`, `PICKEM_NOW`,
  `PICKEM_ADMIN_TEST_TOKEN`) only take effect when they point at the machine itself, so one left in Netlify by mistake
  can't change the live site.
- Link previews (a Pick'Em card when the link is pasted into a message) come from the Open Graph tags in
  `index.html`, with `og.png`. They name `https://dak-nfl.netlify.app`: change them if the site moves to another
  address.

## Reminder emails (one-time setup)

A scheduled Netlify function (`netlify/functions/pickem-mail.mjs`) runs every 15 minutes. It sends
**results emails** once a week is final and **reminders** before kickoff to players still missing
picks. The results email has your record, the week's winner, the weekly awards (when the league shows them) and the
season standings; after the Super Bowl it leads with the season's champion. The results notification says your place
too ("You went 9-5, 2nd this week. Jordan won with 11."). Each email goes to each person once. Players add their own email (they're asked for one
after their first picks, and can change it in Settings > Account), and the administrator can also set them in
Settings > Player emails.

1. **Gmail app password.** In the Google account you want to send from, turn on 2-Step Verification,
   then open *Security > App passwords*, create one named "Pick'Em", and copy the 16 letters.
2. **Mailer login.** In Firebase: *Authentication > Users > Add user*, email `mailer@pickem.app`, with
   a password of your choice. It's a read-only login for the email job. Don't add it as a player.
3. **Netlify settings.** *Site configuration > Environment variables*, add:

   | Name | Value |
   |---|---|
   | `PICKEM_DB_URL` | your Realtime Database URL |
   | `PICKEM_API_KEY` | Firebase Web API key |
   | `PICKEM_MAILER_PASSWORD` | the mailer login's password |
   | `GMAIL_USER` | the Gmail address that sends |
   | `GMAIL_APP_PASSWORD` | the app password from step 1 |

   Then redeploy (*Deploys > Trigger deploy*).
4. **Test it.** In Settings > Player emails, save your own email, then tap **Send a test email to me**.

Scheduled functions only run on the live site, not on deploy previews. Netlify's *Logs > Functions*
page shows each run.

## Password resets (one-time setup)

- **Forgot password?** on the login screen emails a one-hour reset link to the player's saved address.
  The player always sees the same reply, but **Settings > Activity** (and the `reset-request`
  log under *Netlify > Logs > Functions*) says what happened.
- In Settings > Players, **…** > **Set a new password** beside a player lets the administrator set one for them.

Both need `FIREBASE_SERVICE_ACCOUNT`: in Firebase, *Project settings > Service accounts > Generate new
private key*, then paste **all** of the downloaded file's text into a Netlify environment variable
with that name and redeploy. Keep that file private (anyone who has it can manage your Firebase
project) and delete the download once it's in Netlify.

## Phone notifications

Each player turns them on in **Settings > Notifications**. On iPhone, notifications only work when Pick'Em
is opened from the Home Screen (Share > Add to Home Screen). The scheduled job sends them; its push
keys are created automatically on the first run and stored under `/vapid`.

## Who gets what

- **Settings > Emails & notifications** (`/settings/notify`) sets what goes out for everyone: pause
  everything, results and reminders (email and/or notification, timing, up to four reminders), the
  "your pick won/lost" notification, the sender name and a note, and **Send a reminder now**.
- **Settings > Notifications** (`/prefs/<username>`) lets each player turn off any email or
  notification for themselves (NFL results, reminders, game results, CFP bracket). Anything a player
  hasn't turned off is on.

## College Football Playoff page

The **NFL | CFP** switch at the top opens the CFP page (the app always opens on NFL). It uses the
same logins and player list as the Pick'Em database. Its tabs:

- **Live:** College Football Playoff games and games with a Top 25 team, with play-by-play. (The NFL
  Live tab stays NFL-only.)
- **Top 25:** the AP Top 25 until the committee's first CFP ranking of the season; from then on, the latest CFP
  ranking for the rest of that season, never the AP poll again (`topPoll` in `cfp-core.js`). ESPN's list of current
  rankings leaves the CFP ranking out between Sunday's polls and the committee's Tuesday release, and in bowl season,
  so the app keeps the latest CFP ranking it has seen on the phone, and a phone that hasn't seen one looks back a
  few weeks for it. Each row uses the team's dark-background logo and a team color that shows on the dark screen
  (`teamLogo` and `teamColor`), like the bracket.
- **Bracket:** before Selection Sunday, a card explains the bracket challenge above a projected bracket "if
  the season ended this week" from that week's Top 25, with arrows to earlier weeks. Once ESPN lists all 12
  teams, everyone gets an email and a notification. Opening the bracket the first time shows how it works and
  **Start my bracket**. Each player picks all 11 games, one at a time with each matchup's stats or on the full
  bracket, with progress shown by round; the tiebreaker (title-game total) is the last step, and the bracket
  is complete once it's in. On a phone, the full bracket has a round bar to get to the later rounds. Brackets
  lock at the first kickoff (in the database rules too) and stay hidden from other players until then.
- **Standings:** points, then most points still possible, then the closest tiebreaker.

**Settings > College Football Playoff** turns the page on or off, picks the scoring (classic doubling
1/2/4/8, flat, gentle ramp 1/2/3/5, upset bonus, or seed multiplier), and shows who has finished.
The bracket logic is in `phone-app/cfp-core.js`, shared by the app and the email job.

## Admin tools

- **Leagues** (the app calls each database a league): create a new one (you're added to it) and switch between
  them in Settings > League.
- **Add a player:** one form creates their login (with an easy starting password, or type your own), gives it
  access to the league and adds them to the players. **Copy login details** then copies a ready message with
  the link, username, password and the iPhone Home Screen steps, to paste into a text or email. Someone who
  already has a login (in another league) keeps their password.
- **Players:** the **…** beside a name has everything for that player:
  - **Make or change their picks** for the week shown on Picks (for someone who sent you their picks). Each
    game locks at kickoff, as it does for the player (the database rules check it), and every change is listed under
    Activity.
  - **Set aside** (inactive): they're left off the Scorecard (except in weeks they picked) and Standings,
    get no reminders, results or game notifications, and can't pick until **Bring back**. Their picks are kept, so
    past weeks keep the winners they had (and the message at the bottom has **Undo**). Stored in `settings/inactive`;
    needs the latest database rules.
  - **Set a new password**, **Rename** (moves all their picks and brackets) and **Remove from the league** (their
    picks, CFP bracket and place on the list go in one update). When the league was their login's only one,
    **Also delete the login** removes it from Firebase too, with their email address, phone notification
    subscriptions, notification choices and reset links (`/api/admin-remove-login`; needs `FIREBASE_SERVICE_ACCOUNT`).
    A login that's in another league only loses access to this one. Administrators' logins are never deleted.
- **Pick privacy** (each database): off by default, so everyone sees all picks as soon as they're made. Turned on,
  each player's picks stay hidden from the others until that game kicks off (the Scorecard shows 🔒 for a game
  someone has picked). The database rules then refuse to send other players' picks, and the app gets them
  from `/api/picks` instead (`netlify/functions/picks.mjs`), which leaves out games that haven't started. It
  needs the latest database rules and the mailer settings (`PICKEM_MAILER_PASSWORD`); the switch checks both
  before it turns on.
- **Standings:** how this league ranks players for the season, and the week each player joined (see
  Things to know).
- **Team names** (each league, NFL only): naming profiles that give the teams custom names, such as "Detroit
  Tigers" for the Lions.
  - **New profile** asks for a name, then goes through all 32 teams one at a time in division order, showing each
    team's logo only. Type a custom name for it (saved as you type; Enter moves on) or leave it blank to keep the
    real name. Profiles can be edited, renamed, duplicated and deleted, with no limit.
  - **Use custom team names in this league** turns the feature on or off. Off hides the chip and shows the real
    names; the profiles are kept.
  - **League default** is what players see until they choose their own (Regular names to start with). Changing it
    only affects players who haven't chosen their own.
  - **Make everyone use** forces one profile on everyone: the chip shows it with a lock. Set it back to "Nobody" and
    each player's own choice returns.
  - Custom names replace the full team name on the Picks cards (All games, One at a time, the game-by-game cards and
    Matchup & stats), with the real name in small print underneath. Abbreviations, logos, colors, emails and
    notifications don't change, and picks are always saved under the real team.
  - Stored in `/leagues/<db>/names` and `settings/names`; needs the latest database rules.
- **Celebrations** (each league): which moments get confetti: a player finishing the week's picks, winning the
  week, a perfect week, picking a CFP national champion, and the end of the season. All are on until switched off; each switch saves
  right away. Needs the latest database rules.
- **Competition** (each league): the bragging rights above, each on until switched off (`settings/extras`). Needs the
  latest database rules.
- **Season archive:** save a season's final standings for good (they show under **Past seasons** on
  Standings for everyone, with how that season was ranked, and in the Hall of Champions), or download any season's
  standings as a CSV spreadsheet. Once the Super Bowl is final, the season saves itself the next time an
  administrator opens the app, with its champion (and the CFP bracket winner when the CFP page is on); a switch in
  the box turns that off.
- **Activity:** **Problems** from the last 14 days (errors on players' phones and steps of the scheduled job that
  failed, the same one counted rather than repeated), then admin changes, password resets and manual sends from the
  last 6 months. Problems keep nothing personal: no login, no IP address, and email addresses, long codes and player
  names are taken out of the message (`/api/report`, `/errors`; needs the latest database rules).
- **Sent once, even on a bad connection:** each tap of a send, **Back up now** or **Restore** carries its own key
  (`netlify/functions/lib/once.mjs`). If the answer is lost and the button is tapped again, the server sees the same
  key and returns the first answer instead of sending the emails twice or making a second copy. Keys are kept in
  `/once` for a day (the scheduled job deletes older ones). This needs the latest database rules; with older ones the
  buttons work as before, without the check.
- **Backups:** a copy of every league is saved once a day and kept for 30 days (see Backups below).
- The scheduled job tidies up once a day, in a single request: sent-email records and team records for weeks over
  60 days old, used or expired reset links, activity older than 6 months and problems older than 14 days.

## Backups

The scheduled job saves a copy of every league once a day (`netlify/functions/lib/backup.mjs`), so a bad change can
be undone: picks wiped by a bug, a player removed by mistake, a test that went wrong on the live league.

- **What's in a copy:** each league (players, picks, settings, team names, the season archive), who can see which
  league, player emails, the settings for emails and the CFP page, and the CFP brackets. Not login details, phone
  notification subscriptions, password reset links or the activity log.
- **Settings > Backups** lists the copies, newest first, with each one's players and picks for the league you're in
  ("40 picks, 26 more than now" is a sign picks went missing since). **Back up now** saves one straight away (worth
  doing before a big change).
- **Restore** puts the league you're in back the way it was in that copy: its players, picks, settings, team names,
  season archive and CFP brackets, in one update. Anything changed since is undone; other leagues aren't touched. A
  copy of everything as it was just before is saved first, so a restore can itself be undone by restoring that copy.
  Restoring needs `FIREBASE_SERVICE_ACCOUNT` (it puts back picks for games that have kicked off, which the database
  rules would refuse).
- **Download** saves a copy as a file (every league, with player emails, so keep it private).
- **Outside Firebase:** the daily copies live in the same Firebase database, so once a week the scheduled job also
  saves a copy in Netlify's own storage (Netlify Blobs, store `pickem-backups`; nothing to set up). The newest four
  are kept, and none older than 30 days. Settings > Backups lists them under **Outside Firebase** with a download
  button; a download is the database's own shape, ready to import. Downloading one now and then (say monthly) keeps a
  third copy on your computer.
- Copies are kept in `/backups` (only administrators can read them) with a summary of each in `/backupIndex`. The
  database rules let the mailer login add a copy but never change one, and delete a copy only once it's 30 days old;
  the newest five always stay. Backups need the latest database rules (Settings > Database rules > Install).

### If the database is lost

How much could be lost: a day of changes to a league (restore from the daily copy), or a week if the whole database
is gone (the latest outside copy), less if you downloaded one since. How long it takes to be back: about 15 minutes.

1. In Settings > Backups, under **Outside Firebase**, download the newest copy (or use one you downloaded).
2. If the Firebase project itself is gone, make a new one (Realtime Database, Email/Password sign-in), add the
   `mailer@pickem.app` login and your own, and put its database URL and Web API key (and a new service account) in
   Netlify's environment variables; redeploy.
3. In the Firebase console, open the Realtime Database, **⋮ > Import JSON**, and choose the file. It puts back every
   league, who can see which, player emails, the email and CFP settings, the CFP brackets and the kickoff times
   (so every old pick stays locked). (Import replaces
   everything in the database, so only do this into an empty or broken one; to fix one league, use **Restore**.)
4. Open the app, Settings > Database rules > **Install**. The scheduled job saves this week's teams again within
   15 minutes; players turn phone notifications back on (subscriptions aren't in copies), and logins need their
   passwords set again only if the project was new (Settings > Players > Set a new password).

## Test copy, then live

Changes to the app go to a copy first and reach the league only once they've been tried.

1. **A test copy for every change.** Each pull request gets a Netlify deploy preview (Netlify comments its link on the
   pull request). Anything that isn't the live site shows a **Test copy** strip across the top, with the name of
   the database it saves to, and "TEST" in the tab's title (`/api/config` passes on Netlify's deploy context).
2. **Test data, not the league's.** Out of the box a deploy preview uses the same Netlify settings as the live site,
   so it saves to the real league (the strip names that database, so you can tell). To give previews their own:
   - Make a second Firebase project (the free plan is fine) with a Realtime Database and Email/Password sign-in,
     and add a `mailer@pickem.app` login and your own login to it.
   - In Netlify, *Site configuration > Environment variables*, give `PICKEM_DB_URL`, `PICKEM_API_KEY` and
     `PICKEM_MAILER_PASSWORD` (and `FIREBASE_SERVICE_ACCOUNT` if you use the admin tools there) a different value
     for **Deploy Previews** and **Branch deploys** than for **Production**. Redeploy the preview.
   - Open the preview, install the database rules from Settings, and create a league to play with.

   Without a second project, at least try changes in a league made for testing (Settings > Leagues), not the real one.
   Either way, **Back up now** first: then nothing a test does is permanent.
3. **On a real phone.** Open the preview's link on your iPhone (Add to Home Screen to try it as the app) and make a
   pick, switch tabs and open Settings. `npm run shots` checks every page at phone sizes, but a real phone is what
   shows how it feels and how fast it opens.
4. **Then live.** Merge the pull request; Netlify publishes `main` to the live site. The tests on GitHub run on every
   pull request first.
5. **Rolling back.** If a change goes wrong on the live site: in Netlify, *Deploys*, open the last good deploy and
   choose **Publish deploy** (the site goes back to it at once; new merges publish again as normal). If data went
   wrong too, restore the league from Settings > Backups.

Changes to the live site never go straight to `main`: they're made on a branch, checked by the tests and the
preview, and merged by a person. Branch protection on `main` (GitHub: *Settings > Branches*, require a pull
request and the Tests checks) makes that the rule rather than a habit.

## Tests

- `npm test`: unit tests for the shared logic (standings, weeks, hidden picks), the CFP bracket, the reminder
  timing and backups, and the server functions' own checks (`tests/functions.test.mjs`: a player calling an
  administrator's function, a forged token, another league's picks, deleting a login, error reports, and the
  scheduled job carrying on when ESPN doesn't answer), against stand-ins for Firebase and ESPN on the machine itself.
  Needs only Node (`npm ci` first). `npm run coverage` runs the same tests and fails if they cover less than 75% of
  the lines (72% of branches, 70% of functions); GitHub runs it this way. On GitHub, `npm audit` runs with them (high
  and critical problems in the server's packages fail it), and Dependabot proposes package updates.
- `npm run shots`: screenshots of every page against a made-up league with real ESPN games (iPhone 13 size; add
  `-- --all` for iPhone SE, Pro Max and a computer, `-- --reduce` for Reduce Motion, `-- --big` for larger text,
  `-- --settings` for every Settings page, `-- --slow` for the loading placeholders, `-- --light` for the light
  theme). It also checks that no page is
  wider than the screen, that a player named like an HTML tag stays text, that picks and settings save, that the
  browser console stays clean, and runs axe-core's accessibility checks (WCAG 2.1 A and AA) on each page. Needs
  Playwright and axe-core (`npm install --no-save playwright axe-core && npx playwright install chromium`); the
  pictures go in `tests/visual/out/`.
  - `-- --replay` uses ESPN's answers saved in `tests/visual/espn/` instead of ESPN, with the browser's clock set to
    when they were saved, so every run sees the same games (team logos are plain circles). `-- --record` saves new
    answers (run it with `--all --settings` so every page's are saved). GitHub runs `--replay --settings` in both
    themes and keeps the pictures as a download on the run's page.
- `npm run test:rules`: the database rules, against Firebase's database emulator (needs Java, and
  `firebase-tools`, `@firebase/rules-unit-testing` and `firebase` installed with `npm install --no-save`).
- All of these run on GitHub for every pull request and for `main` (`.github/workflows/tests.yml`).
