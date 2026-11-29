// Small builders for ESPN-shaped data used by the tests.

/** An NFL scoreboard event: game('1', 'KC', 24, 'BUF', 20, 'post', '2026-11-29T18:00Z') (away first). */
export function nflEvent(id, away, awayScore, home, homeScore, state = 'post', date = '2026-11-29T18:00Z', completed = state === 'post') {
  const team = (abbr, side, score) => ({homeAway: side, score: String(score), team: {id: abbr, abbreviation: abbr, displayName: abbr + ' Team', color: '112233'},
    records: [{type: 'total', summary: '5-5'}]});
  return {id, date, status: {type: {state, completed, shortDetail: state === 'post' ? 'Final' : ''}},
    competitions: [{competitors: [team(away, 'away', awayScore), team(home, 'home', homeScore)]}]};
}

/** A college playoff event. teams: [[id, seed, score, home?], ...] */
export function cfpEvent(id, round, teams, {state = 'pre', date = '2026-12-19T17:00Z'} = {}) {
  const name = ['First Round', 'Quarterfinal', 'Semifinal', 'National Championship'][round];
  return {id, date, name: `College Football Playoff ${name}`,
    status: {type: {state, completed: state === 'post', shortDetail: ''}},
    competitions: [{notes: [{headline: `College Football Playoff ${name} Game`}],
      competitors: teams.map(([tid, seed, score, home]) => ({homeAway: home ? 'home' : 'away', score: String(score || 0),
        curatedRank: {current: seed}, team: {id: String(tid), abbreviation: 'T' + tid, displayName: 'Team ' + tid}}))}]};
}

/** The 12-team bracket's first round (seeds 5-12) and the top four seeds' quarterfinals, nothing played. */
export function cfpFirstRound(opts = {}) {
  const t = n => 100 + n;                               // team id for seed n
  return [
    cfpEvent('r1', 0, [[t(8), 8], [t(9), 9, 0, true]], opts), cfpEvent('r2', 0, [[t(5), 5, 0, true], [t(12), 12]], opts),
    cfpEvent('r3', 0, [[t(6), 6, 0, true], [t(11), 11]], opts), cfpEvent('r4', 0, [[t(7), 7, 0, true], [t(10), 10]], opts),
    cfpEvent('q1', 1, [[t(1), 1]], {date: '2027-01-01T00:00Z'}), cfpEvent('q2', 1, [[t(4), 4]], {date: '2027-01-01T00:00Z'}),
    cfpEvent('q3', 1, [[t(3), 3]], {date: '2027-01-01T00:00Z'}), cfpEvent('q4', 1, [[t(2), 2]], {date: '2027-01-01T00:00Z'})];
}
