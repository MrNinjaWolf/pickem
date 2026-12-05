# 0003: Logins are usernames, stored as `username@pickem.app`

**Status:** accepted

## Context
Players know each other by name; asking each for an email address to sign in is friction, and some don't want to
share one. Firebase Authentication's email and password sign-in is free, battle-tested and works with the database
rules.

## Decision
A login is a username; the app signs in as `username@pickem.app`, an address that receives no mail. The rules read the
username out of the token's email. A real email address is optional, saved separately under `/emails/<user>` for
reminders and password resets.

## Consequences
- Public sign-up in Firebase should be off, so only the administrator makes logins (Settings > Add a player, through
  a function). The Database rules page checks and warns when it's on.
- Logins aren't verified email addresses, so password resets go only to an address the player or administrator saved.
