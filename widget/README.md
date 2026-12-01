# Pick'Em widget for iPhone (Scriptable)

A Home Screen and Lock Screen widget that shows your Pick'Em numbers at a glance, built with the free
[Scriptable](https://scriptable.app) app. It reads one summary from the site's `/api/widget`
(`netlify/functions/widget.mjs`, with the logic in `netlify/functions/lib/widget.mjs`), which uses the same rules as
the app (`phone-app/pickem-core.js`), so the widget always agrees with the Scorecard and Standings.

## Pages

Each widget shows one page, picked with the widget's **Parameter** (long-press the widget, **Edit Widget**). To swipe
between pages, add several Scriptable widgets of the same size and drag one onto another to make a **Smart Stack**;
iOS can also turn to the most useful one by itself (Smart Rotate).

| Parameter | Page | Small | Medium | Large |
|---|---|---|---|---|
| *(empty)* or `home` | **This week** | Picks left with a countdown to the next lock (or your record and place), and your season rank | This week and your season on the left; your games on the right | Four tiles, the next lock or leader, the week race, six of your games, the top five, last week's winner |
| `live` | **Scores** | 2 games | 6 games | 12 games |
| `week` | **Week standings** | Top 4 | 5 rows | Up to 14 rows |
| `season` | **Season standings** | Top 4 | 5 rows | Up to 14 rows |
| `picks` | **My picks** | Picks left, countdown, and 3 games | 4 games | 12 games |
| `chase` | **The chase** | Who's just above and below you, and who to root for | The same, with 3 games | The same, with 10 games |
| `auto` | **Auto** | Whichever page matters most right now | | |

- **Scores:** every game of the week as score tiles: live games first, then the ones still to come, then the
  finished ones. Your pick is in gold, with ▲ ▼ ✓ ✗ for how it's doing. "+4" in the corner means more games than fit.
- **Week standings:** place, correct picks, +/- (the week's tiebreaker), how many games each player has picked, and,
  while games are on, **→**: what each player would have if the games being played ended now. 👑 marks the leader.
- **Season standings:** everyone, ranked the way your league ranks, with ▲▼ since last week, weeks won, 🔥 / 🧊,
  and weeks won in a row. In a big league, the medium and large tables keep the leader and your own row.
- **My picks:** the games you still have to pick (marked PICK, with kickoff times in red when they're close), then
  your picks for games that haven't started.
- **The chase:** the players just above and below you in the season, how far apart you are, and this week's games
  where your pick differs from theirs, with live scores, so you know who to root for.
- **Auto:** My picks when a lock is under two days away, Scores while games are on, Week standings for three days
  after the week's last game, otherwise Season standings. Handy if you only want one widget.

To show another league, add it after a comma: `season, family`. Add `plain` to leave out the team logos: `live, plain`.

**Clear and Tinted Home Screens (Liquid Glass):** iOS removes the widget's background and draws everything in one
color, so the widget uses outlines rather than filled boxes (a fill would turn solid white and hide its text), and
marks your pick with ● as well as gold. iOS draws pictures in those styles as flat white or gray shapes; `plain`
leaves the logos off if that looks busy. The Lock Screen widgets follow the page too (for
example `live` shows your live games' scores, `chase` the gap to the player above you and who to root for).

Tapping the widget opens Pick'Em. While games are being played it asks to refresh every 5 minutes, otherwise by the
next kickoff (at most hourly). iOS decides the exact times, so a live score can be a few minutes behind. If the site
can't be reached, the widget shows the last numbers it had with ⚠ beside the time.

**Pick privacy:** in a league that hides picks until kickoff, nothing in the summary shows another player's pick for
a game that hasn't started. The week race only appears once every game has kicked off, as on the Scorecard, and the
chase only compares picks for games that have kicked off. The week standings show how many games each player has
picked (as the Scorecard does), never which teams.

## Set it up

1. Install **Scriptable** from the App Store.
2. In Scriptable, tap **+**, paste in all of [`pickem-widget.js`](pickem-widget.js), and name the script
   `Pick'Em` (tap the title at the top).
3. Tap ▶ to run it. Log in with your Pick'Em username and password. (The Site box is already filled in with
   `https://dak-nfl.netlify.app`; change it only if the app has moved.)
4. Use the menu to preview each page at each size. **Choose league** sets your default if you play in more than one.
5. On the Home Screen, long-press an empty spot, tap **Edit > Add Widget**, choose **Scriptable** and a size, and add
   it. Long-press the new widget, tap **Edit Widget**, and set **Script** to `Pick'Em`. You can leave
   **When Interacting** as it is: tapping the widget opens Pick'Em anyway.
   - **Parameter** (optional): the page (see Pages above), and a league after a comma for a different league.
   - Add more widgets with other pages and drag them on top of each other to make a stack you can swipe through.
6. For the Lock Screen: long-press the Lock Screen, tap **Customize > Lock Screen**, tap the widget area, and add a
   Scriptable widget (circular, rectangular, or the line above the clock). Tap it and choose `Pick'Em`.

## Your login

Your password is only used while you log in. It isn't saved. The script keeps a Firebase refresh token in the iOS
Keychain (the same kind of token the web app keeps), and swaps it for a fresh one-hour token when it needs one. If
your password is changed or your login is removed, the widget says **Log in again**: run the script in Scriptable to
log back in. **Log out** in the script's menu removes the token and the saved numbers.

## For developers

`POST /api/widget` with `{"idToken": "<Firebase ID token>", "league": "<optional>"}` returns:

- `league`, `name`, `leagues` (the leagues the login plays in), `t` (when it was made)
- `week`: `label`, `state` (`upcoming`, `live`, `final`), `total`, `picked`, `open`, `left`, `nextLock` (your next
  unpicked game's kickoff, ms), `nextKick`, `live`, `final`, `me` (`c`, `l`, `pending`, `d`, `place`, `tied`, `of`),
  `leaders` (`names`, `c`, `live`). `null` in the offseason.
- `games`: the week's games (live, upcoming, then final) with teams, scores, ESPN's `detail`, your `pick` and its
  `status` (`win`, `loss`, `winning`, `losing`, `tied`, `tie`, `pending`, `none`), and `share` (how many others
  picked the same team, for games that have kicked off).
- `last`: last week's `winners`, `best` and your result. `race`: `alive`, `clinched`, `needs`, `out`, `of`.
- `season`: `rank`, `tied`, `players`, `move` (places gained since the latest finished week), `score` (formatted
  the way the league ranks), `by`, `c`, `l`, `d`, `won`, `perfect`, `streak`, `hot` (`hot`/`cold`), `top` (the top
  five), `table` (everyone: `rank`, `score`, `val`, `c`, `l`, `d`, `won`, `move`, `streak`, `hot`).
- `week.table`: everyone's week (`place`, `c`, `l`, `d`, `now`, `pending`, `picked`).
- `chase`: `above` and `below` (`p`, `rank`, `score`, `gap`) and `splits` (games where your pick differs from theirs).

Weeks whose games are all final are kept in memory while the function stays warm, so a refresh doesn't ask ESPN for
every week of the season. The endpoint allows 30 requests a minute per address.
