// Runs every 15 minutes on Netlify (production deploys only).
// Saves each game's kickoff time (the database uses them to lock picks at kickoff), then sends the
// "week is final" emails, the reminders before kickoff and the phone notifications. Once a day it also saves a backup
// of every league, and once a week a copy outside Firebase (lib/backup.mjs).
//
// Each step stands alone: if one fails (ESPN, Gmail or the database not answering), the others still run, the
// problem goes in Settings > Activity, and the step is tried again on the next run.
import {runOnce, keepLocks, missingSettings, missingDbSettings, signInMailer, database, reportProblem} from './lib/pickem.mjs';
import {dailyBackup, offsiteBackup, offsiteStore} from './lib/backup.mjs';
import {oldKeys} from './lib/once.mjs';
import {removeAll} from './lib/batch.mjs';
import {cfpSeason} from '../../phone-app/cfp-core.js';

export default async () => {
  const noDb = missingDbSettings();
  if (noDb.length) {
    console.log('Pick\'Em is not set up yet. Missing environment variables: ' + noDb.join(', '));
    return new Response('not configured');
  }
  const problems = [];
  const step = async (name, fn) => {
    try { return await fn(); }
    catch (e) { console.log(`${name} failed, trying again next run: ${e.message}`); problems.push(`${name}: ${e.message}`); }
  };
  const missing = missingSettings();
  if (missing.length) {                     // no Gmail yet: picks still have to lock at kickoff
    await step('Saving kickoff times', () => keepLocks());
    console.log('Reminder emails are not set up yet. Missing environment variables: ' + missing.join(', '));
  } else {
    await step('Emails and notifications', async () => console.log(`reminder emails sent: ${await runOnce()}`));
  }

  const q = await step('Signing in', async () => database(await signInMailer()));
  if (q) {
    const seasons = [cfpSeason() - 1, cfpSeason()];
    await step('Backup (install the latest database rules if this keeps happening)', async () => {
      const made = await dailyBackup(q, {seasons});
      if (made) console.log(`backup saved: ${made.id} (${Math.round(made.size / 1024)} KB)`);
    });
    const store = offsiteStore();
    if (store) await step('Offsite backup', async () => {
      const made = await offsiteBackup(q, store, {seasons});
      if (made) console.log(`offsite backup saved: ${made.id} (${Math.round(made.size / 1024)} KB)`);
    });
    if (new Date().getUTCMinutes() < 15) await step('Clearing old idempotency keys', async () => {
      const keys = oldKeys(await q('GET', '/once').catch(() => null));        // older rules: nothing to clear
      await removeAll(q, keys.map(k => `once/${k}`));
    });
    for (const p of problems) await reportProblem(q, 'server', 'Scheduled job: ' + p);
  }
  return new Response(problems.length ? 'finished with problems' : missing.length ? 'locks only' : 'ok');
};

export const config = {schedule: '*/15 * * * *'};
