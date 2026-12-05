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

import {getStore} from '@netlify/blobs';
import {removeAll} from './batch.mjs';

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
  await removeAll(q, expired(index, now).flatMap(id => [`backups/${id}`, `backupIndex/${id}`]));   // one request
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

// ---------------------------------------------------------------- offsite copies
// The copies above live in the same Firebase database as everything else, so they can't help if the database itself
// is lost (deleted by mistake, the Firebase project closed, the account locked). Once a week the scheduled job also
// saves a copy in Netlify's own storage (Netlify Blobs, store "pickem-backups"), outside Firebase. It keeps the newest
// OFFSITE_KEEP and never one older than KEEP_DAYS, so something deleted from the app is gone from these too within
// 30 days. The administrator lists and downloads them in Settings > Backups; a download is the same shape as the
// database, ready for Firebase's "Import JSON" (README.md, "If the database is lost").
export const OFFSITE_KEEP = 4, OFFSITE_EVERY_DAYS = 7;

/** The Netlify Blobs store for offsite copies, or null where there is none (running outside Netlify, or in tests). */
export function offsiteStore() {
  try { return getStore('pickem-backups'); } catch (e) { return null; }
}

/** The copies in the offsite store, newest first: [{id, t}], with {size, leagues} too when meta is asked for.
 *  store: a Netlify Blobs store (or a test stand-in). */
export async function offsiteList(store, {meta = false} = {}) {
  const {blobs = []} = await store.list();
  const list = blobs.map(b => b.key).filter(k => ID.test(k)).sort().reverse().map(id => ({id, t: Date.parse(id)}));
  if (meta) await Promise.all(list.map(async c => {
    const m = ((await store.getMetadata(c.id).catch(() => null)) || {}).metadata || {};
    c.size = +m.size || 0; c.leagues = m.leagues || {};
  }));
  return list;
}

/** The scheduled job's weekly offsite copy (it looks once an hour), then deletes those past keeping. Returns the new
 *  copy {id, size}, or null. */
export async function offsiteBackup(q, store, {seasons = [], now = Date.now(), force = false} = {}) {
  if (!force && new Date(now).getUTCMinutes() >= 15) return null;
  const have = await offsiteList(store);
  let made = null;
  if (!have.length || now - have[0].t >= OFFSITE_EVERY_DAYS * DAY - 20 * 60e3) {
    // with the kickoff times too: imported into an empty database, they keep every old pick locked straight away
    const data = {...await snapshot(q, seasons), kickoffs: await q('GET', '/kickoffs')}, id = backupId(now), size = JSON.stringify(data).length;
    await store.setJSON(id, data, {metadata: {t: now, size, leagues: summarize(data)}});
    made = {id, t: now, size};
    have.unshift({id, t: now});
  }
  for (const [i, c] of have.entries()) if (i >= OFFSITE_KEEP || now - c.t > KEEP_DAYS * DAY) await store.delete(c.id);
  return made;
}
