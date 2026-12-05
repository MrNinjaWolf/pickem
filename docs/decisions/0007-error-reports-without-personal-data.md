# 0007: Error reports keep nothing personal

**Status:** accepted

## Context
When the app breaks on someone's phone, the administrator hears about it only if that person describes it. A
third-party error tracker would add a script from another site, a privacy policy to follow and a bill.

## Decision
The app sends its own errors to `/api/report` (at most three different ones per visit, never from localhost). The
function stores them in `/errors` with the scheduled job's failures: the message and where in the code, with email
addresses, IP addresses, long tokens, player names in database paths and anything after `?` in an address removed.
No login, no IP address. The same problem on the same day is one record with a count; a day holds at most 200; each
is deleted after 14 days. Administrators see them in Settings > Activity.

## Consequences
- Anyone can send a report (the sign-in page can break too), so it's rate-limited per address and capped per day.
- Messages are short and scrubbed, so some detail is lost; the full error is still in the browser console.
