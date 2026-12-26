// Sends an empty web push; the app's service worker picks the words.
// GitHub starts scheduled jobs late, so each run looks 130 minutes ahead and waits for the exact time.
import { createPrivateKey, sign } from 'node:crypto';

const AHEAD = 130, TIMES = ['22:00', '00:00'];
const code = (process.env.REMINDER_CODE || '').trim();
const now = process.env.SEND_NOW === 'true';
if (!code) {
  console.log('No REMINDER_CODE secret yet. Open Habit Blob, go to Reminders, and follow the steps.');
  process.exit(now ? 1 : 0);
}
const { zone, endpoint, pub, jwk } = JSON.parse(Buffer.from(code, 'base64url').toString());

if (!now) {
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const first = Math.ceil(Date.now() / 60000);
  let due = 0;
  for (let m = first; m <= first + AHEAD && !due; m++) if (TIMES.includes(clock.format(m * 60000))) due = m * 60000;
  if (!due) { console.log('No reminder due soon.'); process.exit(0); }
  console.log(`Waiting ${Math.round((due - Date.now()) / 60000)} minutes.`);
  await new Promise(r => setTimeout(r, Math.max(0, due - Date.now())));
}

const part = v => Buffer.from(JSON.stringify(v)).toString('base64url');
const head = part({ typ: 'JWT', alg: 'ES256' }) + '.' + part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 3600, sub: process.env.SITE });
const token = head + '.' + sign('sha256', Buffer.from(head), { key: createPrivateKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }).toString('base64url');

for (let tries = 1; ; tries++) {
  const res = await fetch(endpoint, { method: 'POST', headers: { TTL: '5400', Urgency: 'high', Authorization: `vapid t=${token}, k=${pub}` } }).catch(e => ({ status: 0, text: () => e.message }));
  if (res.status >= 200 && res.status < 300) { console.log('Reminder sent.'); break; }
  if (tries < 3 && (res.status === 0 || res.status === 429 || res.status >= 500)) { await new Promise(r => setTimeout(r, tries * 10000)); continue; }
  console.error(`Push service answered ${res.status}: ${await res.text()}`);
  if (res.status === 404 || res.status === 410) console.error('This phone is no longer subscribed. Make a new code in the app.');
  process.exit(1);
}
