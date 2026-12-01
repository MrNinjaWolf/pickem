# Pick'Em redesign plan

Seven short videos about app polish (one of them was uploaded twice) were checked against Pick'Em: the code, and
the running app at iPhone size with a test league and real ESPN games. This plan applies every point they make.

Pick'Em already works well, and a lot of the groundwork is in place: motion helpers, Reduce Motion support, security
headers, friendly copy. The redesign is about three things:

1. **Get to the pick faster.** Today the first game to pick is below the first screen.
2. **Give the app its own look.** Today it looks like the default dark AI theme: red gradients, glows, glass, emoji
   and uppercase labels.
3. **Make the polish consistent.** Press feedback, springs, loading and empty states, accessibility.

It ships in six phases. Each phase can go out to the league on its own.

## Status

All six phases are built on this branch, with every recommendation in [Open decisions](#open-decisions) taken. `npm run
shots` (see the README) checks every page at four sizes, with Reduce Motion and with larger text.

Where the build differs from the plan:

- **"Back to this week"** is a compact row at the top of Picks and the Scorecard, not a chip in the top bar. The bar
  has no room for it on a 320 px phone.
- **On a 320 px phone** (the first iPhone SE), the mark shrinks and the week's dates are trimmed; nothing hides.
- **The review dots** are 24 px targets, the WCAG 2.2 minimum, rather than 44 px: a week of 16 games has to fit
  across the screen.
- **The CSP** still allows inline `style` attributes, because the app's templates set team colors that way. Removing
  it remains the stretch item.
- **Rate limits** use Netlify's `rateLimit` config. Netlify's function logs show whether your plan enforces them.
- **Haptics** need trying on a real iPhone (Safari 18 or later) and an Android phone. The screenshot check can't feel
  them.

Two bugs found along the way are fixed too:

- **First load.** Straight after logging in, Picks said "Your name isn't on this league's player list yet" until the
  list arrived. It now shows placeholders, and the league's data loads alongside ESPN's games.
- **Wide tables.** Hidden screen-reader text in wide tables made the page wider than the phone, which showed with
  Reduce Motion on.

## The videos

| # | Creator | Topic | Points made |
|---|---|---|---|
| 1 | @jermy.builds | Micro-interactions | Every tap responds (shrink to about 96% and spring back) · springs, not linear · haptics, only for things that matter · let numbers roll · don't overdo it |
| 2 | @0xtommythomas | "Make your app look like a $1B app" | Speed to dopamine · overdo the onboarding · tiny animations · launch before it's perfect · never show an empty screen |
| 3 | @charles.unemployed | 10 niche design hacks | Concentric radius · alpha borders · OKLCH palettes · OKLCH gradients · matched icon weight · masked edges · blurred icon swaps · dark mode depth · dynamic viewport (dvh) · multiply blending |
| 4 | @yatesvids | Security checklist | Hide API keys · check env variables · protect admin routes · proper authentication · check user access · sanitize forms · protect against XSS · rate limiting · secure API endpoints · CORS settings · security headers · debug mode off · update dependencies · remove unused packages · exposed files · secure DB access · hash passwords · check git for secrets · full security audit |
| 5 | @yatesvids | 20 things to fix on a vibe-coded website | No horizontal scroll · broken links · mobile menu · favicon · page titles · meta description · footer links · custom 404 · copyright year · compress images · broken buttons · success messages · error messages · no placeholder text · no unused nav · mobile overflow · clickable logo · clickable number · clickable email · mobile optimised |
| 6 | @haydenschmitty | 4 design patterns | Skeleton loaders · semantic colors · cluttered UI elements · accessibility |
| 7 | @millee.md | 20 reasons your app looks vibe-coded | Purple-to-blue gradients · gradient hero text · emoji in headings · Inter everywhere · colored border cards · glassmorphism · low-contrast dark mode · 3 icon boxes in a row · badge above the headline · Lucide icons everywhere · untouched shadcn · fade-in on scroll · cursor-following beam · buttons that fade on hover · inconsistent spacing · em dashes everywhere · buzzword copy · serif italic accents · Space Grotesk + Instrument Serif |

Every point is mapped to this app in [Coverage](#coverage-every-point-from-the-videos) at the end.

## Keep these

- **The motion groundwork.** Teams and buttons already shrink to 0.96–0.97 on press (the video's 96%). There's a
  spring easing token, numbers that count up, rows that slide to new places, the pick moment and confetti. Every
  keyframe has a Reduce Motion version.
- **The copy.** It's plain and specific, with no buzzwords, and the error messages are friendly.
- **Live's "nothing on" state.** A countdown to the next kickoff, what's coming up and the latest results. It's the
  model for every other empty state.
- **The security groundwork.** Secrets live in Netlify, and every admin function checks the ID token and admin mark.
  The database rules enforce pick ownership and locks, and they have tests. There's a CSP with security headers,
  reset links that don't reveal accounts, and no secrets anywhere in git history.
- **Smaller things done right.** Borders are already alpha (`--line` is white at 9%), the tab indicator already
  follows the concentric radius rule, numbers are tabular, and sideways tables fade at the edge.

## What the audit found

1. **The pick is below the fold.** On Week 13's Picks, the first team card starts about 800 px down an iPhone 13
   page. Before it come a three-row header (about 170 px), the "looking ahead" banner, the How to play card, the
   picks-left bar, the view switch, the game counter and two lines of instructions. All games with 14 games is about
   4,600 px long.
2. **It looks like a default AI dark theme.** Red-to-dark-red gradient buttons with a red glow, red and blue radial
   glows behind every page, and a blue-to-purple avatar gradient. A blurred see-through header, an emoji as the
   logo, uppercase tracked labels over every box (13 CSS rules), and team-colored left borders on rows.
3. **Red means three different things.** Red marks the selected tab, the main buttons and the NFL switch. It also
   marks wrong picks and errors, and it means LIVE. So a selected tab looks like an error, and a wrong pick looks
   selected.
4. **Headings come with paragraphs.** Standings opens with five lines explaining the ranking, and all 14 Admin
   sections start with a description. "More stats" lists what's inside under its own title.
5. **Admin is very long.** It's about 8,200 px tall, roughly 10–12 screens of scrolling. It also has two save
   models: some switches save straight away, while other sections need their own Save button.
6. **Too much moves, too often.** Eight effects loop forever: live dots, the sync ping, the red-zone glow, the
   lone-wolf pulse, the #1 rank shine, the splash float, plus the skeleton shimmer and spinners. Arriving on
   Standings starts count-ups, line drawing, growing bars and popping trophies all at once, so nothing stands out.
7. **Accessibility gaps.**
   - Some text is below 4.5:1 contrast: white on the bright end of the red button gradient (3.76:1), red text on
     cards (4.30:1) and dimmed rows (about 4.2:1).
   - The review dots are 8 px buttons, and the help, close and Admin icon buttons are 30–36 px.
   - The tabs have no tab panels, and sheets don't keep keyboard focus inside them.
   - Font sizes are fixed px, so the phone's text size setting doesn't apply.
8. **Housekeeping.**
   - nodemailer 7.0.13 has a high-severity advisory.
   - There's no meta description or link preview. This matters because Admin texts the app link to new players.
   - There's no 404 page, and the page title never changes.
   - `100vh` is still used in three places, and `index.html` has 64 inline `style` attributes.
   - The Admin player rows use emoji as icon buttons (🏈 ⏸ 🔑 ✎ ×).
   - There are no haptics.

## Design direction

### Principles

1. **The pick comes first.** Every screen opens on the thing you came to do.
2. **Color means something.** The interface itself is neutral. Gold is you, red is live, loss and danger, green is
   a right pick, and team colors are teams.
3. **One hero moment per screen.** Motion confirms what happened; it doesn't decorate.
4. **Say it once.** Explanations live in How it works and in ⓘ sheets, not under every heading.
5. **Never empty.** No screen shows a blank area or a table of zeros.
6. **Accessible by default.** Text at 4.5:1 or better, 44 px tap targets, and it works with VoiceOver and larger
   text.

### Color: semantic tokens in OKLCH

Replace the hex and rgba tokens with OKLCH (video 3, video 6). In dark mode, lightness shows elevation: each raised
surface is one step lighter, and the large shadows (which barely show on a dark background) go away.

These are starting values. Every text color below passes 4.5:1 on every surface, and white passes 4.5:1 on every
fill:

| Token | OKLCH | ≈ hex | Used for |
|---|---|---|---|
| `bg` | `oklch(0.16 0.03 262)` | `#060d1a` | the page |
| `surface-1` | `oklch(0.205 0.032 262)` | `#0f1726` | cards, the top bar, the tab bar |
| `surface-2` | `oklch(0.25 0.034 262)` | `#192232` | raised: sheets, the selected tab, pressed rows |
| `surface-3` | `oklch(0.30 0.034 262)` | `#242e3f` | highest: menus, toasts |
| `line` | white at 10% | | borders (alpha, so they work on team colors too) |
| `text` | `oklch(0.97 0.01 262)` | `#f1f5fc` | text (16.4:1 on surface-1) |
| `text-2` | `oklch(0.76 0.03 262)` | `#a7b2c5` | secondary text (8.4:1 on surface-1) |
| `you` | `oklch(0.85 0.16 84)` | `#ffc336` | your picks, your line on charts, "you" anywhere |
| `danger` | `oklch(0.72 0.17 25)` | `#fd736d` | wrong picks, LIVE, errors (6.7:1 on surface-1) |
| `danger-fill` | `oklch(0.56 0.20 27)` | `#d02c2a` | destructive buttons, the live badge (white 5.2:1) |
| `success` | `oklch(0.80 0.15 160)` | `#52db9c` | right picks (10.2:1 on surface-1) |
| `success-fill` | `oklch(0.52 0.11 160)` | `#177c52` | (white 5.2:1) |
| `warning` | `oklch(0.78 0.13 52)` | `#f99e65` | locks soon, questionable. Orange, so it can't be confused with gold |
| `info` | `oklch(0.76 0.12 250)` | `#73b6fa` | neutral information, links (8.4:1 on surface-1) |
| `info-fill` | `oklch(0.55 0.16 255)` | `#2171cc` | (white 4.9:1) |

- **Ramps.** Each semantic color gets a five-step ramp, lightest to darkest, like the one in video 6. Tints (a 12%
  danger background, say) then come from the same family.
- **Main buttons.** Main buttons become near-white with dark text (16:1) instead of red. The red mark stays in the
  logo. See [Open decisions](#open-decisions).
- **Team colors.** Clamp them in OKLCH (lightness between 0.45 and 0.75, same hue) so every team shows up on the
  dark background. This replaces the one-off fixes for dark navies and near-blacks. The 10 `color-mix(in srgb …)`
  calls become `in oklch`, and gradients get `in oklch` too (video 3): the pick card's team-color fade and the
  win-chance bar.
- **Player colors.** Each player gets a steady hue worked out from their name, at a fixed lightness and chroma.
  This replaces the blue-to-purple avatar gradient (video 7) and lets the season race color each player.

### Type

- **Body and UI.** The system font (SF Pro on iPhone), with Inter dropped from the stack (video 7).
- **Numbers and titles.** One self-hosted face for scores, records, ranks and screen titles, for a scoreboard feel.
  Recommended: **Archivo**. It's variable with a width axis, so one file covers condensed scores and normal
  headings. Not Space Grotesk, Instrument Serif or serif italics (video 7). It has to be self-hosted because the
  CSP only allows fonts from the site.
- **Sizes in rem**, from a six-step scale, so the phone's text size setting applies.
- **Headings in sentence case** instead of uppercase tracked labels above every box (video 7, "badge above the
  headline").

### Icons

- **One small SVG sprite** of about 20 icons: picks, scorecard, standings, live, bracket, Top 25, help, settings,
  lock, clock, check, cross, edit, key, pause, play, remove, copy, bell, chevron. They're inline `<symbol>`s drawn in
  `currentColor`.
- **Stroke matches the text beside it** (video 3): 2 px strokes at 20 px next to 600–700 weight labels, 1.5 px next
  to regular text.
- **Drawn as one set**, for example starting from Phosphor's regular and bold weights, so they match each other.
  Not the default Lucide set (video 7).
- **Emoji stay only as content.** They're earned badges (👑 week winner, 🏆 champion, 🔥/🧊, ⚡) and celebrations,
  never buttons, labels or the logo (video 7). A drawn wordmark and football mark replace 🏈 in the header, splash
  screen, emails and app icon.

### Shape, space and surfaces

- **Spacing tokens:** a scale of 4, 8, 12, 16, 20, 24 and 32 px. The 64 inline `style` attributes come out of
  `index.html` (video 7, inconsistent spacing).
- **Radius tokens with the concentric rule:** inner radius = outer radius − padding (video 3). Today a game card
  (18 px radius, 10 px padding) holds team buttons with 14 px corners; they should be 8 px. The tabs already get
  this right.
- **Solid surfaces, no glass.** The header, toasts and tab bar become solid with a hairline border. Blur stays only
  on the dim layer behind sheets (video 7, glassmorphism). The red and blue glows behind the page go.
- **Fewer boxes.** Settings and lists use grouped rows; cards are for games.
- **No colored left borders** (video 7). Top 25 rows, bracket rows, toasts and the compare table use a logo or a
  small team-color dot instead.

### Navigation

- **A bottom tab bar** with icons and labels and safe-area padding: Live · Picks · Scorecard · Standings (on the CFP
  page: Live · Top 25 · Bracket · Standings). It's within thumb reach and frees the top of the screen.
- **A one-row top bar:**
  - the Pick'Em mark, which taps back to this week's Picks (video 5, clickable logo)
  - the NFL/CFP switch, only when the CFP page is on
  - the week title and dates, with ‹ › beside it, which you tap for the whole season
  - your avatar, which opens Profile, Admin and How it works

  Swiping sideways still changes weeks.
- **The page title follows the screen**, for example "Week 13 · Picks · Pick'Em" (video 5).
- **Wide screens.** At 1,024 px and wider, use the two-pane layout the unfolded iPhone Duo already has, chosen by the
  available width instead of by detecting the device (video 5, mobile optimised).

### Motion rules (videos 1, 2 and 3)

- **Press.** Everything tappable shrinks to 0.96 on press and springs back. One rule covers buttons, rows, chips,
  switches, team cards and list items. Today it's set per component and misses Scorecard names, list rows and
  option cards.
- **Springs.** One `--spring` easing built with CSS `linear()` from a damped spring (Safari 17.2+), falling back to
  today's `cubic-bezier`. Use it for anything that moves to a place: the tab indicator, the progress bar, sheets,
  rows, the next game sliding in. Linear stays only for things that spin continuously.
- **Haptics, only for what matters:** making a pick, finishing the week's picks, pull-to-refresh catching, and a
  game you're watching landing right or wrong.
  - A `haptic()` helper in `fx.js` uses `navigator.vibrate` on Android.
  - On iPhone (Safari 18+), it toggles a hidden `<input type="checkbox" switch>` from the tap, which plays the
    system tick.
  - Elsewhere it does nothing.
  - Test it on real phones.
- **Numbers roll.** Scores on Live, in the Scorecard's game column and on the review cards, plus the Scorecard
  totals, the picks-left count and Standings numbers when they change. The digits slide up with the spring; with
  Reduce Motion they just change. The count-up when you arrive on Standings stays.
- **Blurred icon swaps.** PICK → ✓ on the team card, the picks-left number → ✓, Copy login details → Copied, and
  Save → Saved. Cross-fade with `blur(4px)` and scale 0.9 (video 3).
- **Masked edges.** The review card track, the bracket and any sideways chip row fade at both edges; the left edge
  fades once you've scrolled. Today only tables fade, and only on the right (video 3).
- **Don't overdo it.**
  - Keep one looping animation: the LIVE pulse. The #1 shine, lone-wolf pulse, red-zone glow, splash float and sync
    ping either play once or become still.
  - Each screen gets one arrival animation. On Standings, the race lines draw in and the numbers simply appear
    (videos 1 and 7).
- **Hover, on computers only** (`@media (hover: hover)`): surfaces lighten one step; nothing fades (video 7).

## Screen by screen

### First run and login

- **Login.** At most one line under the title ("Use the login your league's administrator sent you."). Show and
  Forgot password stay.
- **Straight to the pick.** After login, the app goes to the next game to pick (video 2, speed to dopamine).
  - The "Add your email" screen no longer blocks the way in. It becomes a card after the first picks, next to the
    reminder offer that already appears then.
- **Onboarding** (video 2: overdo it), built into the first picks rather than slides in front of them:
  1. **Welcome:** the league's name and who's in it (avatars, "8 players · jordan leads"), with one button: Make
     your picks.
  2. **First game:** a one-time hint on the two teams ("Tap who you think wins"). The pick lands with the spring,
     the check and the haptic, and the next game slides in.
  3. **After the first pick:** a one-line tip under the progress bar: picks lock at kickoff.
  4. **All set:** the existing confetti and card, then the reminders and email card.

  The How to play card goes. How it works stays, in the avatar menu.
- **A new league for the administrator** shows a short checklist instead of empty sections: add players, your
  email, install the rules, choose the ranking.

### Picks

- **The teams are on the first screen, even on an iPhone SE.** One at a time opens with:
  - a single status line ("Game 3 of 14 · next lock Thu 7:15 PM")
  - the progress bar
  - the two teams

  The banner for other weeks becomes a "Back to Week 12" chip in the top bar.
- **Fewer instructions.** "Tap the team you think will win" and "swipe or tap ‹ ›" show only until the first pick or
  swipe.
- **The One at a time | All games switch** becomes a small segmented control beside the status line.
- **Team cards.** Solid team color (clamped in OKLCH), logo, abbreviation, name and record. The PICK pill swaps to a
  ✓ when chosen, and the corners follow the concentric rule.
- **More stats** is just a title. The win-chance bar uses the two team colors, blended in OKLCH.
- **All games** becomes one compact row per game (logos, abbreviations, time, your pick) instead of a full card each.
  Tapping a row opens the matchup sheet.
- **Loading** shows a placeholder shaped like a matchup: two logo circles, two text bars and a score bar (video 6).

### Scorecard

- **The top:** "Week 12" with a status chip ("15 of 16 final"), and the leader as a chip with the crown. The week
  race and awards go in one collapsible "This week" section.
- **Pick cells** keep their team colors, with alpha borders and ✓/✗ marks that pass contrast. Results roll in as
  games end.
- **Before anyone has picked:** the week's games, "Picks show up here as people make them" and who's picked so far,
  not a table of zeros (video 2).
- **Loading** shows a placeholder shaped like the grid.

### Standings

- **The ranking paragraph goes.** In its place, a chip under the title ("Pct since joining ⓘ") opens the explanation
  (video 6, clutter).
- **The table.** Gold, silver and bronze only on ranks 1–3, as solid chips without gradients. Each player gets their
  color dot, and the numbers roll.
- **The season race.** You in gold, the leader in a second color, everyone else neutral. The weekly bars become
  neutral with your best week highlighted, instead of bright blue.
- **The trophy case.** One line per player with counts ("👑 4 · 2 in a row") instead of a row of repeated crowns.
- **Your season.** One summary row instead of four stat tiles (video 7, icon boxes in a row).
- **Week 1 and the preseason:** last season's champion, the Hall of Champions and "Standings start after Week 1",
  instead of rows of dashes.

### Live

- **The countdown state stays.**
- **Scores roll** when they change. The possession football keeps its slide.
- **The red zone** becomes a still tint with one pulse when a drive gets there.
- **Loading** shows a placeholder shaped like a live card: two rows of logo, name and score.

### College Football Playoff

- **The same tokens and tab bar** as the NFL page.
- **The bracket.** Bracket lines are neutral and your path stays gold. The tree and the round bar get masked edges.
- **Top 25 rows** drop the colored left border for the logo and rank.

### Profile and Admin

- **One settings index** in the style of iPhone Settings: grouped rows, each opening its own page with a back
  button.
  - **Profile:** Account (email, password) · Notifications (on/off and what you get) · League (when you're in more
    than one) · Layout (Duo only) · How it works · Log out.
  - **Admin:** Players · Add a player · League rules (pick privacy, standings, team names, competition,
    celebrations) · Emails & notifications · College Football Playoff · Maintenance (database rules, season
    archive, leagues, activity).
- **One save model.** Every control saves when it changes, and text fields save when you leave them. Each shows
  "Saved" with an icon swap beside it.
  - Destructive changes get Undo in the toast.
  - Only removing a player and pausing all emails ask first.
- **The section descriptions go.** Anything a reader really needs moves into the option's own label or an ⓘ beside
  the title (video 6).
- **Player rows:** avatar, name, status and one "…" menu (Make picks, Set aside, New password, Rename, Remove) with
  SVG icons, instead of five emoji buttons. Every target is 44 px.

### Sheets, toasts and banners

- **Sheets** keep drag-to-close, gain a focus trap, and show just a title.
- **Toasts** are solid `surface-3` with an icon from the sprite, in success or danger colors (video 5, success and
  error messages).
- **The network banner** stays, restyled with the danger tint.

### Emails, icon, 404 page, link previews

- **The email template** uses the wordmark instead of 🏈, and the new button, which passes contrast. Today's white on
  `#ef4444` is 3.76:1.
- **The app icon** is the drawn mark.
  - Add a maskable icon in the manifest and an SVG favicon.
  - Make `theme-color` match the background.
- **A `404.html`** in the app's style with an "Open Pick'Em" button (video 5). Netlify serves it automatically.
- **A meta description and Open Graph tags** (title, description, image), so the link in "Copy login details"
  appears as a Pick'Em card in Messages (video 5).

## Security (video 4)

Already in place:

| Point | How |
|---|---|
| Hide API keys, check env variables | Every secret is a Netlify environment variable. The Firebase Web API key is public by design, as the README says. |
| Protect admin routes, secure API endpoints | Each admin function checks the caller's ID token and admin mark on the server. `/api/picks` checks the token too. |
| Proper authentication, hash passwords | Firebase Authentication. Firebase stores the hashed passwords; the app never sees or keeps them. |
| Check user access, secure DB access | The database rules decide who reads and writes what, including pick locks at kickoff, with tests. The mailer login is read-only. |
| Sanitize forms | Usernames, emails and lengths are checked in the app, on the server and in the database rules. |
| Security headers | `_headers`: CSP, `X-Frame-Options`, `nosniff`, HSTS, Referrer-Policy, Permissions-Policy. |
| CORS | The functions send no CORS headers, so only the site itself can call them. |
| Exposed files | Netlify publishes only `phone-app/`, and it has no source maps or backups. |
| Check git for secrets | The whole history was scanned: no keys, tokens or private keys. |
| Remove unused packages | Only two runtime dependencies (nodemailer, web-push), both used. |

To do:

1. **Update dependencies.** nodemailer 7.0.13 → 10.x (`npm audit`: high severity, GHSA-g73g-hqqh-jr95 and
   GHSA-4g23-2xm8-66gc). It's a major version, so run the mail tests and send a test email.
2. **Keep them updated.** Add `npm audit --omit=dev --audit-level=high` to the GitHub workflow, and Dependabot for
   npm.
3. **Rate limiting.** Use Netlify's function `rateLimit` config (check the plan includes it): per IP for
   `/api/reset-request` and `/api/reset`, a generous window for `/api/picks` (polled every 30 seconds by design),
   and the admin endpoints.
4. **XSS sweep.** There are 77 `innerHTML` writes and 216 `esc()` calls. Check every place stored text goes into
   HTML: player names, league names, team-name profiles, the email note. Add a test that renders a player named
   `<img src=x onerror=alert(1)>` and finds no image.
5. **Tighten the CSP (stretch).** Team colors are set with `style="--c:…"` inside rendered HTML, which is why
   `style-src` allows `'unsafe-inline'`. Set them with `element.style.setProperty` after rendering, remove the inline
   styles from `index.html`, then drop `'unsafe-inline'`.
6. **Debug mode off.** `PICKEM_ADMIN_TEST_TOKEN` and `PICKEM_AUTH_BASE` are only for tests. Make the functions
   ignore them unless the auth address is the local emulator, so they can never be left on in production.
7. **Full security audit.** Run a security review on each phase's pull request, and one on the whole redesign at
   the end.

## Phases

Video 2 says to launch before it's perfect. Each phase goes out to the league once its checks pass, and what
players say shapes the next one. Sizes are relative: S, M, L.

### Phase 0: Fixes that don't change the look (S)

- **Security:** nodemailer upgrade, `npm audit` in CI, Dependabot, the XSS sweep and test, the test-only variable
  guard.
- **Contrast** on today's colors: the button gradient, red text, dimmed rows.
- **Tap targets:** at least 44 px. The review dots get a 44 px hit area, and so do the help, close and Admin icon
  buttons.
- **`100vh` → `100dvh`** in the page, the Duo list and the confetti (video 3).
- **Web basics:** meta description, Open Graph, `404.html`, the page title per screen, a clickable logo, a maskable
  icon.
- **Keyboard:** `aria-controls`, tab panels and arrow keys for the tabs; a focus trap for sheets.
- **A screenshot script.** A test league with real ESPN games, shot at iPhone SE, 13 and Pro Max widths, to compare
  before and after each phase. Add a check that no page scrolls sideways from 320 to 430 px (video 5). A working
  version was used for this audit.

**Done when:** `npm test`, the rules tests and `npm audit` pass. axe reports nothing serious on Login, Picks,
Scorecard and Standings. Screenshots match today's apart from the fixes.

### Phase 1: Foundations (M)

- **Colors:** OKLCH tokens (neutrals, gold, semantic ramps), elevation by lightness, no big shadows. Player colors,
  team colors clamped in OKLCH, `color-mix` and gradients in OKLCH.
- **Type:** the system font for text, the self-hosted face for numbers and titles, the rem scale, sentence-case
  headings.
- **Spacing and radius tokens** (concentric rule); the inline styles come out of `index.html`.
- **The SVG icon sprite.** Emoji come out of buttons and labels. The wordmark and mark go in the header, splash,
  emails and icon.
- **Solid surfaces.** A solid header and toasts, no glass, no colored left borders, no glows behind the page.

**Done when:** no screen uses a color outside the token block (team data aside), the contrast script passes for every
token pair, and the screenshots have been reviewed.

### Phase 2: Picks first (M)

- **Navigation:** the bottom tab bar, the one-row top bar and the week controls.
- **One at a time:** the teams on the first screen of an iPhone SE, the status line, instructions only until used.
- **All games:** compact rows and the matchup sheet.
- **First run:** the welcome, the hint on the first pick, email and reminders after the first picks, the
  administrator's checklist.

**Done when:** a returning player can make a pick from opening the app with one tap and no scrolling. A new player
gets from login to their first pick in about 10 seconds.

### Phase 3: Clutter, settings, loading and empty states (M)

- **Headings** lose their descriptions everywhere; ⓘ chips open sheets.
- **Profile and Admin:** the settings index and pages, one save model, the player "…" menu.
- **Loading:** placeholders shaped like the real layout for Picks, Scorecard, Standings, Live and the CFP page.
- **Empty states** for the Scorecard, Standings in Week 1 and the preseason, Admin lists, Activity and a league of
  one.
- **One set of messages:** toasts, inline "Saved", and errors next to the field they're about.

**Done when:** no Admin page is longer than two screens, and no screen shows a blank area or a table of zeros in any
state the screenshot script can produce.

### Phase 4: Feel (M)

- **Press and springs:** press feedback everywhere, with the `linear()` spring.
- **Haptics:** `haptic()` and its four uses, tested on an iPhone and an Android phone.
- **Rolling numbers, blurred icon swaps** and masked edges on both sides.
- **Fewer loops:** only the LIVE pulse loops, each screen gets one arrival animation, and hover works on computers.
- **Reduce Motion** checked for every new animation.

**Done when:** a screen recording of a pick shows the press, spring, ✓ swap, haptic and next game. The same
recording with Reduce Motion on shows fades only.

### Phase 5: Accessibility and wide screens (S–M)

- **Larger text:** rem sizes checked with iPhone's Larger Text.
- **VoiceOver** on every screen: labels on icon buttons, a text version of the season race, and polite, throttled
  announcements for score changes.
- **Wide screens:** the two-pane layout at 1,024 px and wider, built from the Duo layout.
- **A last security review** of the whole redesign.

**Done when:** axe is clean, the VoiceOver checklist passes, and WCAG 2.2 AA contrast and target sizes are met.

## Coverage: every point from the videos

"Phase n" says where it's done. "Done" means Pick'Em already handles it. "N/A" says why it doesn't apply.

### 1. Micro-interactions (@jermy.builds)

| Point | In Pick'Em |
|---|---|
| Every tap responds (about 96%, spring back) | Partly done (teams and buttons). Phase 4 makes it universal |
| Springs, not linear | Partly done (one cubic-bezier overshoot). Phase 4: a real `linear()` spring |
| Haptics, only for things that matter | Missing. Phase 4: four moments only |
| Let numbers roll | Count-up on Standings only. Phase 4: scores, totals, picks left |
| Don't overdo it | Overdone today (8 looping effects). Phase 4: one loop, one arrival per screen |

### 2. "$1B app" (@0xtommythomas)

| Point | In Pick'Em |
|---|---|
| Speed to dopamine | The first pick is below the fold, behind an email gate. Phase 2 |
| Overdo the onboarding | A text card today. Phase 2: welcome, hint on the first pick, all set, then reminders |
| Tiny animations | Done (the pick moment, the badge bump, the splash screen). Kept, and trimmed in Phase 4 |
| Launch before it's perfect | Each phase ships on its own; Phase 0 is small |
| Never show an empty screen | Live already does this. Phase 3 for the Scorecard, Standings, Admin, Activity and a league of one |

### 3. Niche design hacks (@charles.unemployed)

| Point | In Pick'Em |
|---|---|
| Concentric radius | The tabs get it right; the game cards don't. Phase 1 radius tokens |
| Alpha borders | Done (`--line`). Kept, and applied to team-colored cells |
| OKLCH palettes | Phase 1 |
| OKLCH gradients | Phase 1: team-color fades and the win-chance bar |
| Matched icon weight | Emoji today. Phase 1 SVG sprite with matched strokes |
| Masked edges | Tables, right edge only. Phase 4: carousels, the bracket, both edges |
| Blurred icon swaps | Phase 4: PICK → ✓, picks left → ✓, Copied, Saved |
| Dark mode depth | Shadows on a near-black background today. Phase 1: lightness steps |
| Dynamic viewport (dvh) | Two places use it, three still use `100vh`. Phase 0 |
| Multiply blending | N/A: ESPN team logos are transparent PNGs, with no white boxes to hide |

### 4. Security checklist (@yatesvids)

All 19 points are in [Security](#security-video-4). Already done: API keys, env variables, admin routes,
authentication, user access, sanitized forms, endpoints, CORS, security headers, exposed files, DB access, password
hashing, git secrets, unused packages. To do: dependencies, rate limiting, the XSS sweep, debug-only variables, and
an audit per phase.

### 5. Fixes for a vibe-coded website (@yatesvids)

| Point | In Pick'Em |
|---|---|
| No horizontal scroll | `main` clips today. Phase 0 adds a 320–430 px check |
| Broken links | Phase 0: check the links in How it works and in emails |
| Mobile menu | The tab bar. Phase 2 moves it to the bottom |
| Favicon | Done (PNG). Phase 0 adds an SVG favicon and a maskable icon |
| Page titles | Always "NFL Pick'Em" today. Phase 0: per screen |
| Meta description | Missing. Phase 0, with Open Graph for shared links |
| Footer links | N/A: an app with tabs, no footer |
| Custom 404 | Missing. Phase 0 `404.html` |
| Copyright year | N/A: no footer. Emails carry no year |
| Compress images | Done: logos come through ESPN's image resizer; the icons are 8–11 KB |
| Broken buttons | Phase 0 screenshot run: every button in every state |
| Success messages | Partly done (toasts). Phase 3: inline "Saved" with an icon swap |
| Error messages | Done (friendly). Phase 3: shown next to the field |
| No placeholder text | Checked: placeholders are real hints, no lorem ipsum |
| No unused nav | Phases 2 and 3: the Profile/Admin pills give way to the settings index, and the How to play card (which repeats the ? button) goes |
| Mobile overflow | Phase 0 check, including long custom team names and player names |
| Clickable logo | Phase 0: the logo goes to this week's Picks |
| Clickable number | N/A: no phone numbers shown |
| Clickable email | Phase 3: player emails in Admin become `mailto:` links |
| Mobile optimised | Phone-first already. Phase 5 adds the wide-screen layout |

### 6. Design patterns (@haydenschmitty)

| Point | In Pick'Em |
|---|---|
| Skeleton loaders | Plain rounded boxes today. Phase 3: shaped like each layout |
| Semantic colors | Red does three jobs today. Phase 1 semantic ramps |
| Cluttered UI elements | Descriptions under headings (Standings, Admin, More stats). Phase 3 |
| Accessibility | Contrast, targets, tab semantics, focus trap, text size. Phases 0 and 5 |

### 7. Why your app looks vibe-coded (@millee.md)

| Point | In Pick'Em |
|---|---|
| Purple-to-blue gradient | The avatar gradient. Phase 1: player colors |
| Gradient hero text | None |
| Emoji in headings | 🏈 logo, ⏰ in the lock bar, emoji buttons. Phase 1 |
| Inter everywhere | In the font stack. Phase 1 type |
| Colored border cards | Top 25 rows, bracket rows, toasts, compare. Phase 1 |
| Glassmorphism | Blurred header and toasts, see-through cards. Phase 1 solid surfaces |
| Low-contrast dark mode | Red text, the red button, dimmed rows; cards barely stand off the page. Phases 0 and 1 |
| 3 icon boxes in a row | The stat pills on Picks and four tiles in Your season. Phase 3 |
| Badge above the headline | Uppercase labels over every box (13 rules). Phase 1 sentence-case headings |
| Lucide icons everywhere | None (emoji instead). Phase 1 avoids swapping in default Lucide |
| Untouched shadcn | N/A: no component library |
| Fade-in on scroll | Not scroll-triggered, but every view staggers in. Phase 4: one arrival animation |
| Cursor-following beam | None |
| Buttons fade on hover | No hover styles at all. Phase 4: lighten on hover, computers only |
| Inconsistent spacing | Ad hoc margins and 64 inline styles. Phase 1 tokens |
| Em dashes everywhere | 16 in the app's text ("Week 1 — no games"). Phase 3 rewrites them; the "—" for weeks before joining stays as data |
| Buzzword copy | None: the copy is plain. Kept |
| Serif italic accents | None |
| Space Grotesk + Instrument Serif | None, and Phase 1 avoids them |

## Open decisions

1. **The main button color.** Recommended: near-white main buttons, with red kept for live, losses and danger. The
   alternative keeps red buttons and moves danger to another hue, which fights the "live is red" convention.
2. **Where the tabs go.** Recommended: a bottom tab bar. The alternative keeps tabs at the top with a shorter header.
3. **The typeface for numbers and titles.** Recommended: Archivo, self-hosted. The alternative is the system font
   only.
4. **A light theme.** Not in this plan. The tokens make it a later addition.
5. **How much Admin explanation stays.** Recommended: labels that explain themselves, with ⓘ for the rest.
