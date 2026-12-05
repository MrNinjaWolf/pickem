# 0008: Notifications go only to the known push services

**Status:** accepted

## Context
A phone's notification subscription is an address the server sends to. Players save their own subscriptions, so a
made-up one could point the server at any address on the internet (server-side request forgery).

## Decision
Both the database rules and `lib/push.mjs` accept only HTTPS addresses at the push services browsers use: Google
(`fcm.googleapis.com`, `*.google.com`), Mozilla (`*.push.services.mozilla.com`), Microsoft (`*.notify.windows.com`) and
Apple (`*.push.apple.com`). The subscription's keys must be base64url of a sensible length, with no other fields.

## Consequences
- A browser with a different push service can't turn notifications on; email reminders still work. Add its host to
  both lists if one appears.
- Every call to a push service gives up after 8 seconds.
