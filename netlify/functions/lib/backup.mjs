// Backups: a copy of every league, saved once a day by the scheduled job and kept for 30 days, so a bad change (a bug,
// a mistaken tap in Admin, a test that went wrong) can be rolled back from Settings > Backups.
//
// Each copy is two records in the database:
//   /backups/<id>      {t, data}: the copy itself (only administrators can read it; nobody can change it)
//   /backupIndex/<id>  {t, by, size, leagues: {<league>: {players, picks}}}: a short summary, for the list
// <id> is the time it was made ("2026-12-05T09:15:03Z"), so the ids sort oldest first. The database rules only let the
// mailer login add a copy (never change one) and delete a copy once it's 30 days old.
//
// What's in a copy: who can see which league (/access), every league (players, picks, settings, team names, the
// season archive), player emails, the settings for emails and the CFP page, and the CFP brackets for this season and
// last. Not in it: login details, phone notification subscriptions, password reset links, sent-email records, the
// activity log, kickoff times (saved again from ESPN) and each player's notification choices.

export const KEEP_DAYS = 30;                           // copies older than this are deleted...
export const KEEP_MIN = 5;                             // ...but the newest few are always kept
const DAY = 86400e3;
const STAMP = {'.sv': 'timestamp'};                    // the database's own clock (the rules check it)

/** A copy's id: the time it was made, to the second. */
export const backupId = t => new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');
export const ID = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;

/** Reads everything a copy holds. q is a database caller (lib/pickem.mjs database()); seasons: the CFP seasons to
 *  include. A part that can't be read fails the whole copy, so a copy is never missing something without saying so. */
export async function snapshot(q, seasons) {
  const [access, leagues, emails, notify, cfpSettings] = await Promise.all(
    ['/access', '/leagues', '/emails', '/settings/notify', '/settings/cfp'].map(p => q('GET', p)));
  const cfp = {};
  for (const s of seasons) {
    const [brackets, lock] = await Promise.all([q('GET', `/cfp/${s}/brackets`), q('GET', `/cfp/${s}/lock`)]);
    if (brackets || lock) cfp[s] = {...(brackets ? {brackets} : {}), ...(lock ? {lock} : {})};
  }
  return {access, leagues, emails, settings: {notify, cfp: cfpSettings}, cfp};
}

/** Each league's players and picks in a copy, for the list (so it can say "112 picks then, 120 now"). */
export function summarize(data) {
  const out = {};
  for (const [lg, d] of Object.entries((data && data.leagues) || {})) out[lg] = {players: Object.keys((d && d.profiles) || {}).length, picks: countPicks(d)};
  return out;
}
export function countPicks(league) {
  let n = 0;
  for (const byPlayer of Object.values((league && league.picks) || {}))
    for (const byGame of Object.values(byPlayer || {})) n += Object.keys(byGame || {}).length;
  return n;
}

/** Saves a copy now. by: 'auto' (the daily copy), 'restore' (taken just before a restore; before: {lg, from}, the league
 *  and the copy it was going back to) or the administrator who asked for it. Returns its summary. */
export async function makeBackup(q, {by = 'auto', before = null, seasons = [], now = Date.now()} = {}) {
  const data = await snapshot(q, seasons), id = backupId(now);
  await q('PUT', `/backups/${id}`, {t: STAMP, data});
  const entry = {by: String(by).slice(0, 40), size: JSON.stringify(data).length, leagues: summarize(data), ...(before ? {before: {lg: before.lg, from: before.from}} : {})};
  await q('PUT', `/backupIndex/${id}`, {t: STAMP, ...entry});
  return {id, t: now, ...entry};
}

/** Which copies to delete: those older than KEEP_DAYS, except the newest KEEP_MIN. index: /backupIndex. */
export function expired(index, now) {
  const ids = Object.keys(index || {}).filter(id => ID.test(id)).sort();
  const keep = new Set(ids.slice(-KEEP_MIN));
  return ids.filter(id => !keep.has(id) && now - (+(index[id] || {}).t || 0) > KEEP_DAYS * DAY + 60e3);
}

/** The scheduled job's part (it runs every 15 minutes; this looks once an hour): a copy when the last daily one is a
 *  day old, then deletes the expired ones. Returns the new copy, or null. */
export async function dailyBackup(q, {seasons = [], now = Date.now(), force = false} = {}) {
  if (!force && new Date(now).getUTCMinutes() >= 15) return null;
  const index = (await q('GET', '/backupIndex')) || {};
  const last = Math.max(0, ...Object.values(index).filter(e => e && e.by === 'auto').map(e => +e.t || 0));
  const made = now - last >= DAY - 20 * 60e3 ? await makeBackup(q, {by: 'auto', seasons, now}) : null;
  for (const id of expired(index, now)) {
    await q('DELETE', `/backups/${id}`);
    await q('DELETE', `/backupIndex/${id}`);
  }
  return made;
}

/** The single update that puts a league back the way it was in a copy: its players, picks, settings, team names and
 *  season archive, and its CFP brackets for the seasons in the copy. A league that wasn't in the copy can't be
 *  restored from it (that would delete it). */
export function restorePatch(data, lg) {
  const league = ((data && data.leagues) || {})[lg];
  if (!league) return null;
  const patch = {[`leagues/${lg}`]: league};
  for (const [season, c] of Object.entries((data && data.cfp) || {})) patch[`cfp/${season}/brackets/${lg}`] = (((c || {}).brackets) || {})[lg] || null;
  return patch;
}
