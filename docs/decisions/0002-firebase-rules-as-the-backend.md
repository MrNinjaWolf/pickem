# 0002: Firebase's database rules are the backend for picks

**Status:** accepted

## Context
Players make picks from their phones, often in the minutes before kickoff, sometimes offline. A server in the middle
of every pick would add cost, a point of failure and latency.

## Decision
The app reads and writes Firebase's Realtime Database directly over REST with the player's own login. The database
rules (`database.rules.json`) enforce everything that matters: you only see your own leagues, you only write your own
picks, a pick locks at its game's kickoff and must be one of the game's two teams, only administrators change league
settings, and every value players can write has a checked type and size.

## Consequences
- The rules are the security boundary, so they are tested on Firebase's emulator in CI (`tests/rules`) and installed
  from the app (Settings > Database rules) so the live rules match the code.
- Anything the rules can't express (hiding other players' picks until kickoff while still showing who has picked)
  goes through a function instead (0004).
