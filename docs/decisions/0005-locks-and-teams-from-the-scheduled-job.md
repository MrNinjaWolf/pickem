# 0005: The scheduled job saves kickoff times and teams for the rules to check

**Status:** accepted

## Context
A pick must lock when its game kicks off and must name one of the two teams playing. The database rules can't ask
ESPN, so they need the schedule in the database.

## Decision
Every 15 minutes the scheduled job saves each nearby game's kickoff time under `/kickoffs/<week>/<game>` and its two
teams under `/teams/<week>/<game>`. The rules refuse a pick once `now` passes the kickoff, and refuse a team that
isn't one of the two. Games with nothing saved yet (weeks far ahead) accept any team-shaped value until the job saves
them.

## Consequences
- Kickoff times are never deleted (they keep old picks locked); team records are removed 60 days after the week.
- If the job stops, new weeks aren't locked by the rules (the app still won't let you pick a game that has started).
  Settings > Activity shows when a run failed.
