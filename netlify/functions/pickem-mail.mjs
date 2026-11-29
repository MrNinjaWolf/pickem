// Runs every 15 minutes on Netlify (production deploys only).
// Saves each game's kickoff time (the database uses them to lock picks at kickoff), then sends the
// "week is final" emails, the reminders before kickoff and the phone notifications.
import {runOnce, keepLocks, missingSettings, missingDbSettings} from './lib/pickem.mjs';

export default async () => {
  const noDb = missingDbSettings();
  if (noDb.length) {
    console.log('Pick\'Em is not set up yet. Missing environment variables: ' + noDb.join(', '));
    return new Response('not configured');
  }
  const missing = missingSettings();
  if (missing.length) {                     // no Gmail yet: picks still have to lock at kickoff
    await keepLocks();
    console.log('Kickoff times saved. Reminder emails are not set up yet. Missing environment variables: ' + missing.join(', '));
    return new Response('locks only');
  }
  const n = await runOnce();
  console.log(`reminder emails sent: ${n}`);
  return new Response('ok');
};

export const config = {schedule: '*/15 * * * *'};
