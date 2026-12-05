# Decisions

Short records of choices that shape the app: what was decided, why, and what it costs. Each one stays as written;
when a decision changes, a new record says so and links back.

| # | Decision |
| --- | --- |
| [0001](0001-no-build-step.md) | The app is plain files, with no build step |
| [0002](0002-firebase-rules-as-the-backend.md) | Firebase's database rules are the backend for picks |
| [0003](0003-usernames-as-pickem-app-emails.md) | Logins are usernames, stored as `username@pickem.app` |
| [0004](0004-server-functions-for-privileged-work.md) | Privileged work goes through Netlify functions, never the app |
| [0005](0005-locks-and-teams-from-the-scheduled-job.md) | The scheduled job saves kickoff times and teams for the rules to check |
| [0006](0006-backups-inside-and-outside-firebase.md) | Daily backups in the database, weekly copies outside it |
| [0007](0007-error-reports-without-personal-data.md) | Error reports keep nothing personal |
| [0008](0008-push-services-allowlist.md) | Notifications go only to the known push services |
