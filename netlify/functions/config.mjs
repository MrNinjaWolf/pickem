// GET /api/config: the Firebase database URL and Web API key from the site's Netlify settings,
// so the login screen doesn't have to ask for them, plus the public key phones need to turn on
// notifications, and the first administrator's username (so the Admin page shows before their login carries
// the administrator mark). None of these values are secret: every browser that opens the app receives them.
// It also says which kind of deploy this is (Netlify's deploy context: "production" for the live site,
// "deploy-preview" for a pull request's preview, "branch-deploy", "dev"), so a test copy can say it's one.
import {ADMIN, missingSettings, signInMailer, database} from './lib/pickem.mjs';
import {vapidKeys} from './lib/push.mjs';

let vapidPublic = '';
export default async (req, context) => {
  if (!vapidPublic && !missingSettings().length) {
    try { const k = await vapidKeys(database(await signInMailer()), {create: true}); vapidPublic = (k && k.publicKey) || ''; }
    catch (e) { /* notifications stay off until the settings work */ }
  }
  return new Response(JSON.stringify({
    databaseUrl: (process.env.PICKEM_DB_URL || '').trim(),
    apiKey: (process.env.PICKEM_API_KEY || '').trim(),
    vapidPublicKey: vapidPublic,
    admin: ADMIN,                      // the first administrator's username (others are marked on their login)
    context: (context && context.deploy && context.deploy.context) || (process.env.CONTEXT || '').trim()
  }), {headers: {'content-type': 'application/json', 'cache-control': 'public, max-age=300'}});
};

export const config = {path: '/api/config', rateLimit: {windowLimit: 60, windowSize: 60, aggregateBy: ['ip', 'domain']}};
