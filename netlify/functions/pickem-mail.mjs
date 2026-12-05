// Runs every 15 minutes on Netlify (production deploys only).
// Saves each game's kickoff time (the database uses them to lock picks at kickoff), then sends the
// "week is final" emails, the reminders before kickoff and the phone notifications. Once a day it also saves a backup
// of every league (lib/backup.mjs).
import {runOnce, keepLocks, missingSettings, missingDbSettings, signInMailer, database} from './lib/pickem.mjs';
import {dailyBackup} from './lib/backup.mjs';
import {cfpSeason} from '../../phone-app/cfp-core.js';

/** The daily backup. Never stops the rest of the job. */
async function backup() {
  try {
    const made = await dailyBackup(database(await signInMailer()), {seasons: [cfpSeason() - 1, cfpSeason()]});
    if (made) console.log(`backup saved: ${made.id} (${Math.round(made.size / 1024)} KB)`);
  } catch (e) { console.log('backup failed (install the latest database rules if this keeps happening): ' + e.message); }
}

export default async () => {
  const noDb = missingDbSettings();
  if (noDb.length) {
    console.log('Pick\'Em is not set up yet. Missing environment variables: ' + noDb.join(', '));
    return new Response('not configured');
  }
  const missing = missingSettings();
  if (missing.length) {                     // no Gmail yet: picks still have to lock at kickoff
    await keepLocks();
    await backup();
    console.log('Kickoff times saved. Reminder emails are not set up yet. Missing environment variables: ' + missing.join(', '));
    return new Response('locks only');
  }
  const n = await runOnce();
  console.log(`reminder emails sent: ${n}`);
  await backup();
  return new Response('ok');
};

export const config = {schedule: '*/15 * * * *'};
