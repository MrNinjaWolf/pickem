# 0006: Daily backups in the database, weekly copies outside it

**Status:** accepted

## Context
A mistaken tap, a bug or a bad restore can damage a league; losing the whole Firebase project (deleted, locked or
closed) would lose everything. Backups must also respect the privacy promise that deleted data is gone within 30 days.

## Decision
- **Daily**, the scheduled job copies every league into `/backups` (kept 30 days, the newest five always). The
  administrator restores one league from Settings > Backups; a copy of everything as it is now is saved first.
- **Weekly**, a copy goes to Netlify Blobs (store `pickem-backups`), outside Firebase. The newest four are kept and
  none older than 30 days. The administrator lists and downloads them in Settings > Backups; a download has the
  database's own shape, ready for Firebase's Import JSON.

## Consequences
- Recovery point: at most a day for a league, a week if the database itself is lost (sooner if a copy was
  downloaded). Recovery time: about 15 minutes (README, "If the database is lost").
- Copies hold email addresses, so they are only readable by administrators, and the privacy page says where they are.
