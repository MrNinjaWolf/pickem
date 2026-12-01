# Pick'Em widget for iPhone (Scriptable)

A Home Screen and Lock Screen widget that shows your Pick'Em numbers at a glance, built with the free
[Scriptable](https://scriptable.app) app. It reads one summary from the site's `/api/widget`
(`netlify/functions/widget.mjs`, with the logic in `netlify/functions/lib/widget.mjs`), which uses the same rules as
the app (`phone-app/pickem-core.js`), so the widget always agrees with the Scorecard and Standings.

## What it shows

| Size | What's on it |
|---|---|
| **Small** | Picks left this week and a live countdown to your next unpicked game's lock. Once you've picked everything: your record and place this week. Underneath: your season rank, the arrow since last week, and your ranking number. |
| **Medium** | This week (picks left / record and place, and the leader with 👑) and your season rank and record on the left; your games on the right (live ones first, then the next ones, then finished ones) with logos, scores and ▲ ▼ ✓ ✗ for your pick. |
| **Large** | Four tiles (picks left, this week's record, this week's place, season rank), the next lock or who's leading, the week race (clinched, out, or the teams you need), up to six of your games, the top five in the standings (and your own line if you're lower), weeks won and your streak, and last week's winner. |
| **Lock Screen, circular** | Picks left, or your season rank once you're all picked. |
| **Lock Screen, rectangular** | The week and your season rank, picks left with the countdown (or this week's record), and your live game's score. |
| **Lock Screen, inline** (above the clock) | "3 left, locks Sun 1:00 PM · #2 season". |

Tapping the widget opens Pick'Em. While games are being played it asks to refresh every 5 minutes, otherwise by the
next kickoff (at most hourly). iOS decides the exact times, so a live score can be a few minutes behind. If the site
can't be reached, the widget shows the last numbers it had with ⚠ beside the time.

**Pick privacy:** in a league that hides picks until kickoff, nothing in the summary shows another player's pick for
a game that hasn't started. The week race only appears once every game has kicked off, as on the Scorecard.

## Set it up

1. Install **Scriptable** from the App Store.
2. In Scriptable, tap **+**, paste in all of [`pickem-widget.js`](pickem-widget.js), and name the script
   `Pick'Em` (tap the title at the top).
3. Tap ▶ to run it. Log in with your Pick'Em username and password. (The Site box is already filled in with
   `https://dak-nfl.netlify.app`; change it only if the app has moved.)
4. Use the menu to preview each size. **Choose league** sets your default if you play in more than one.
5. On the Home Screen, long-press an empty spot, tap **Edit > Add Widget**, choose **Scriptable** and a size, and add
   it. Long-press the new widget, tap **Edit Widget**, and set **Script** to `Pick'Em`. You can leave
   **When Interacting** as it is: tapping the widget opens Pick'Em anyway.
   - **Parameter** (optional): a league name, for a widget that shows a different league from your default.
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
  five).

Weeks whose games are all final are kept in memory while the function stays warm, so a refresh doesn't ask ESPN for
every week of the season. The endpoint allows 30 requests a minute per address.
