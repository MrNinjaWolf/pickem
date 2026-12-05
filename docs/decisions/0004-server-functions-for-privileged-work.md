# 0004: Privileged work goes through Netlify functions, never the app

**Status:** accepted

## Context
Some jobs need more power than a player's login: creating, renaming and deleting logins, installing the rules,
restoring backups, reading every league to send emails, or showing other players' picks only after kickoff.

## Decision
Those jobs are Netlify functions under `netlify/functions`. Each one asks Firebase who the caller is, refuses anyone
who isn't allowed before touching anything, and is rate-limited per address. They use one of two credentials kept in
Netlify's environment variables: the read-mostly `mailer` login (its powers are written in the rules) or, only where
needed, the Firebase service account (`FIREBASE_SERVICE_ACCOUNT`), which bypasses the rules.

## Consequences
- Secrets never reach a phone.
- Each function is small and checked by `tests/functions.test.mjs` (a player calling an administrator's function, a
  forged token, another league's picks).
- The service account is powerful; functions that use it validate every name and path first.
