'use strict';
/* Reminders: this phone makes its own signing key and push subscription, and packs them
   into one code. The code goes into a private GitHub secret, and the scheduled workflow
   uses it to send the 10pm and 12am notifications. No habit data is in the code. */
{
  const RKEY = 'habitblob.reminders';
  const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
  const load = () => { try { return JSON.parse(localStorage.getItem(RKEY)) || {}; } catch { return {}; } };
  const store = v => localStorage.setItem(RKEY, JSON.stringify(v));
  const ready = 'serviceWorker' in navigator ? navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready) : null;
  ready?.catch(e => console.warn('Offline mode unavailable', e));

  const owner = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : null;
  const repo = owner && `https://github.com/${owner}/${location.pathname.split('/')[1]}`;
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const iPhone = /iPhone|iPad/.test(navigator.userAgent);
  const body = $('remind-body');

  async function makeCode() {
    if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are off for Habit Blob. Turn them on in your iPhone Settings, then try again.');
    const reg = await ready, r = load();
    let sub = await reg.pushManager.getSubscription();
    if (!sub || !r.jwk) {
      if (sub) await sub.unsubscribe();
      const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      r.jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
      r.pub = b64(await crypto.subtle.exportKey('raw', pair.publicKey));
      store(r);
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: await crypto.subtle.exportKey('raw', pair.publicKey) });
    }
    r.zone = zone(); r.endpoint = sub.endpoint;
    const { kty, crv, x, y, d } = r.jwk;
    r.code = b64(new TextEncoder().encode(JSON.stringify({ zone: r.zone, endpoint: r.endpoint, pub: r.pub, jwk: { kty, crv, x, y, d } })));
    store(r);
  }

  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
  function show(error) {
    const r = load(), moved = r.code && r.zone !== zone();
    body.replaceChildren();
    if (error) body.append(el('p', error));
    if (!ready || !('PushManager' in window) || (iPhone && !standalone)) {
      body.append(el('p', iPhone ? 'First add Habit Blob to your Home Screen: in Safari, tap Share, then Add to Home Screen. Open it from there and come back to this page.' : 'This browser can’t get reminders. Open Habit Blob from your iPhone Home Screen.'));
      return;
    }
    if (!r.code || moved) {
      body.append(el('p', moved ? `You’re now in ${zone().replace(/_/g, ' ')}. Make a new code so reminders follow your new time zone.` : 'This phone makes a private code that lets your GitHub send it reminders. You only do this once.'));
      const b = el('button', moved ? 'Make a new code' : 'Turn on reminders', 'main');
      b.onclick = async () => { b.disabled = true; try { await makeCode(); show(); } catch (e) { show(e.message); } };
      body.append(b);
      return;
    }
    body.append(el('p', 'Keep this code private. Anyone who has it could send notifications to this phone.'));
    const copy = el('button', 'Copy code', 'main');
    copy.onclick = async () => { try { await navigator.clipboard.writeText(r.code); copy.textContent = 'Copied'; } catch { copy.textContent = 'Could not copy'; } };
    const ol = el('ol'), li = (...parts) => { const n = el('li'); n.append(...parts); ol.append(n); };
    const link = (text, path) => { if (!repo) return text; const a = el('a', text); a.href = repo + path; a.target = '_blank'; a.rel = 'noopener'; return a; };
    li('Copy the code above.');
    li('Open your ', link('new secret page', '/settings/secrets/actions/new'), ' on GitHub.');
    li('Name it ', el('code', 'REMINDER_CODE'), ', paste the code, and save. If it already exists, ', link('update it here', '/settings/secrets/actions/REMINDER_CODE'), '.');
    li('To test it, open ', link('Reminders', '/actions/workflows/reminders.yml'), ' and tap Run workflow.');
    body.append(copy, ol, el('p', `Reminders use ${r.zone.replace(/_/g, ' ')} time.`));
  }
  $('open-reminders').onclick = () => { show(); $('remind-sheet').showModal(); };
  const checkZone = () => { const r = load(); if (r.code && r.zone !== zone()) toast('New time zone. Update your code under Reminders.'); };
  checkZone();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkZone(); });
}
