# 0001: The app is plain files, with no build step

**Status:** accepted

## Context
Pick'Em is run by one administrator for a few leagues of friends and family. Whoever maintains it next may not be a
web developer, and the app has to keep working for years without anyone updating a toolchain.

## Decision
The app in `phone-app/` is hand-written HTML, CSS and ES modules that browsers run as they are. Netlify publishes the
folder unchanged. Shared logic (`pickem-core.js`, `cfp-core.js`) is imported by both the app and the server functions.

## Consequences
- Nothing to install or upgrade to change the app; a fix is an edit and a deploy.
- No bundler means no tree-shaking or minifying: `index.html` preloads the modules (`modulepreload`) so they load
  side by side, and Netlify compresses what it sends.
- No framework: the app renders with template strings, so every value that comes from a person or ESPN goes through
  `esc()` before it reaches the page. The screenshot run checks this with a player named like an HTML tag.
