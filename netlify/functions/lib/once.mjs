// Idempotency keys: an administrator's button that does something on the server once (sending everyone a reminder,
// saving or restoring a backup) sends a key the app made when it was tapped. The app sends the same key again if it
// never heard back (the connection dropped while the server was working) and the button is tapped again. The server
// keeps each key for a day: a key it has already finished gets the first answer back, marked repeat, instead of the
// emails going out twice.
//
//   /once/<key>  {t, state: 'running' | 'done', result}
// The database rules make adding a key all-or-nothing (only when it isn't there yet), so two copies of the same request
// arriving together can't both start. A key whose work failed is removed, so trying again does it again.

export const KEY = /^[A-Za-z0-9_-]{16,64}$/;
const STAMP = {'.sv': 'timestamp'};
const DAY = 86400e3, STUCK = 10 * 60e3;               // a run that's been going this long has died
const refused = e => /HTTP 40[13]\b/.test(e && e.message);

/** Runs fn() once for key. q: a database caller signed in as the mailer (lib/pickem.mjs database()). Without a key
 *  (an older app) or with the rules from before keys (nothing can be saved), fn() just runs. */
export async function once(q, key, fn) {
  if (!KEY.test(String(key || ''))) return fn();
  const path = `/once/${key}`;
  try {
    await q('PUT', path, {t: STAMP, state: 'running'});
  } catch (e) {
    if (!refused(e)) throw e;
    const was = await q('GET', path).catch(() => null);  // refused: already there, or older rules
    if (was && was.state === 'done') return {...(was.result || {}), repeat: true};
    if (was && was.state === 'running' && Date.now() - +was.t > STUCK) {   // that run died part way: start again
      await q('DELETE', path);
      return once(q, key, fn);
    }
    if (was && was.state === 'running') throw Object.assign(new Error('Still working on your last tap. Check again in a minute.'), {status: 409});
    return fn();
  }
  let result;
  try { result = await fn(); }
  catch (e) { await q('DELETE', path).catch(() => {}); throw e; }
  await q('PATCH', path, {state: 'done', result: result ?? null}).catch(() => {});
  return result;
}

/** Keys older than a day, to delete (the scheduled job does this once an hour). index: /once, shallow or whole. */
export function oldKeys(index, now = Date.now()) {
  return Object.entries(index || {}).filter(([k, v]) => KEY.test(k) && !(v && now - +v.t < DAY)).map(([k]) => k);
}
