// Saving the game is optional. The SDK loads on demand, never on a guest's
// first paint. Remove the one-time callback before other scripts read the URL.
var ACCOUNT = (function () {
  'use strict';
  const here = new URL(location.href), params = here.searchParams;
  const pending = 'coinmeow.login', session = 'coinmeow.session';
  let callback, sdk, config, expires = 0;
  if ([...params.keys()].some(k => k.startsWith('privy_oauth_'))) {
    callback = { code: params.get('privy_oauth_code'), state: params.get('privy_oauth_state') };
    for (const key of [...params.keys()]) if (key.startsWith('privy_oauth_')) params.delete(key);
    history.replaceState(history.state, '', here.pathname + here.search + here.hash);
    document.addEventListener('DOMContentLoaded', () => HAJIME.done(() => PASSPORT.open()), { once: true });
  }

  function methods() {
    if (config && Date.now() < expires) return config;
    expires = Date.now() + 30000;
    config = fetch('/api/account', { cache: 'no-store', signal: AbortSignal.timeout(7000) })
      .then(r => r.ok ? r.json() : null).then(f => f?.appId && (f.email || f.google || f.twitter) ? f : null)
      .catch(() => { config = null; return null; });
    return config;
  }
  function client(id) {
    if (!sdk) sdk = import('/account-sdk.js').then(m => m.connect(id)).catch(err => { sdk = null; throw err; });
    return sdk;
  }
  async function game(auth, input) {
    const token = await auth.token();
    if (!token) throw new Error('signin');
    const r = await fetch('/api/game', {
      method: input ? 'PUT' : 'GET', cache: 'no-store', redirect: 'error',
      signal: AbortSignal.timeout(17000),
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: input && JSON.stringify(input)
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error);
    return data;
  }

  const icons = {
    google: '<svg aria-hidden="true" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.52-2.21 3.3v2.76h3.57c2.09-1.92 3.28-4.74 3.28-8.07z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.68l-3.57-2.76c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.16v2.84A11 11 0 0012 23z"/><path fill="#FBBC05" d="M5.84 14.09a6.6 6.6 0 010-4.18V7.07H2.16a11 11 0 000 9.86z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.55 10.55 0 0012 1a11 11 0 00-9.84 6.07l3.68 2.84C6.71 7.31 9.14 5.38 12 5.38z"/></svg>Google',
    twitter: '<svg aria-hidden="true" viewBox="0 0 24 24"><path fill="currentColor" d="M18.9 2H22l-7.5 8.6L23 22h-6.7l-5.2-6.9L5.1 22H2l7.6-8.8L1.5 2h6.9l4.7 6.3L18.9 2zm-1.2 18h1.9L7.3 3.9H5.2L17.7 20z"/></svg>',
    email: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="4" width="20" height="16" rx="4"/><path d="m3 6 9 7 9-7"/></svg>Email'
  };
  const names = { google: 'Google', twitter: 'X', email: 'Email' };

  // Each opening owns its handlers. An old network response can neither
  // replace a file preview nor start a redirect after a player has left.
  async function mount(host, api, active) {
    const flags = await methods();
    if (!active()) return;
    if (!flags && !callback) return;
    const sheet = host.closest('.passport');
    host.hidden = false;
    sheet.classList.add('with-cloud');
    sheet.querySelector('.rp-note').textContent = 'Or use a file';
    sheet.querySelector('.rp-main').textContent = 'Save file';
    sheet.querySelector('.rp-alt').textContent = 'Open file';
    const line = document.createElement('div'), actions = document.createElement('div');
    line.className = 'ac-status';
    line.setAttribute('role', 'status');
    actions.className = 'ac-keys';
    host.replaceChildren(line, actions);
    let provider, auth, busy = false;
    try { provider = localStorage.getItem(session); } catch { /* file backup remains available */ }

    function row(message) {
      line.textContent = message;
      actions.replaceChildren();
      sheet.querySelector('.rp-copy').textContent = api.saved() ? 'Game progress only · Wallet data stays here' : 'Local save unavailable';
    }
    function key(kind, content, run, label) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ac-' + kind + ' k-press';
      if (label) b.setAttribute('aria-label', label);
      b.innerHTML = content;
      b.onclick = () => { if (!busy && active()) run(); };
      actions.appendChild(b);
      return b;
    }
    async function task(text, fn, onError) {
      if (busy || !active()) return;
      busy = true;
      line.textContent = text;
      actions.inert = true;
      host.setAttribute('aria-busy', 'true');
      try { await fn(); } catch (e) {
        if (active()) onError(e);
      } finally {
        busy = false;
        actions.inert = false;
        host.removeAttribute('aria-busy');
      }
    }
    function providers(message) {
      row(message || 'Sign in to save across devices');
      for (const k of Object.keys(icons)) if (flags[k]) {
        key(k, icons[k], () => k === 'email' ? emailForm() : social(k), 'Continue with ' + names[k]);
      }
    }
    function social(name) {
      task('Opening ' + names[name] + '…', async () => {
        sessionStorage.setItem(pending, name);
        const url = await (await client(flags.appId)).start(name);
        if (active()) location.assign(url);
      }, () => providers('Couldn’t open ' + names[name] + '. Try your main browser.'));
    }
    function emailForm(address, message) {
      row(message || (address ? 'Enter the code from your email' : 'Get a one-time code'));
      const field = document.createElement('input');
      field.type = address ? 'text' : 'email';
      field.autocomplete = address ? 'one-time-code' : 'email';
      field.inputMode = address ? 'numeric' : 'email';
      field.maxLength = address ? 6 : 254;
      field.required = true;
      field.placeholder = address ? '6-digit code' : 'Email address';
      field.setAttribute('aria-label', field.placeholder);
      if (address) field.pattern = '[0-9]{6}';
      key('back', '‹', () => providers(), 'Back to sign-in methods');
      actions.appendChild(field);
      const submit = key('submit', address ? 'Verify' : 'Send', () => {
        const input = field.value.trim();
        if (!field.reportValidity()) return;
        task(address ? 'Checking code…' : 'Sending code…', async () => {
          auth = await client(flags.appId);
          if (!active()) return;
          if (!address) {
            await auth.send(input);
            if (active()) emailForm(input);
            return;
          }
          await auth.verify(address, input);
          signedIn('email');
        }, () => emailForm(address, address ? 'Check the code or go back to resend.' : 'Couldn’t send a code. Try again later.'));
      });
      field.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); submit.click(); } };
      requestAnimationFrame(() => { if (active()) field.focus({ preventScroll: true }); });
    }
    function signedIn(name) {
      provider = name;
      try { localStorage.setItem(session, name); } catch { /* the SDK will report a missing token */ }
      if (active()) setTimeout(read, 0);
    }
    function logout() {
      task('Signing out…', async () => {
        await auth.end();
        localStorage.removeItem(session);
        if (active()) providers('Signed out · Your game stays on this device');
      }, () => retry('Sign-out incomplete. Try again.'));
    }
    function retry(text) {
      row(text);
      key('refresh', 'Retry', read);
      if (auth) key('out', 'Sign out', logout);
    }
    function problem(e) {
      if (e.message === 'signin') {
        try { localStorage.removeItem(session); } catch { /* no storage */ }
        providers('Session ended. Sign in again.');
      } else if (e.message === 'full') retry('Account storage is full. Save a file below.');
      else if (e.message === 'conflict') retry('Another save was found. Check it before saving.');
      else retry('Cloud unavailable. Your local game is unchanged.');
    }
    function read() {
      task('Checking your save…', async () => {
        auth = await client(flags.appId);
        const cloud = await game(auth);
        if (active()) show(cloud);
      }, problem);
    }
    function show(cloud, justSaved) {
      const local = api.snapshot(), remote = cloud.file && api.validate(cloud.file);
      let restore = false, same = false;
      if (remote) {
        try { same = api.plan(remote).same; restore = !same; } catch { /* the local device may be ahead */ }
      }
      const canSave = api.continues(remote, local);
      const status = justSaved ? 'Saved to your account' : same ? 'Game saved' :
        restore ? remote.hearts.toLocaleString() + ' ♥ in your account' :
        canSave ? 'Back up your progress' : 'Different progress here. Both saves are safe.';
      row((names[provider] || 'Account') + ' · ' + status);
      if (same || justSaved) {
        const stamp = new Date(cloud.at).toLocaleString(undefined, { month:'short', day:'numeric', hour:'numeric', minute:'2-digit' });
        key('refresh', '✓ ' + stamp, read, 'Check latest save');
      } else if (restore) {
        key('save', 'Review restore', () => api.preview(remote));
      } else if (canSave) {
        key('save', 'Save to account', () => task('Saving your game…', async () => {
          const file = api.snapshot();
          const updated = await game(auth, { file, revision: cloud.revision });
          if (active()) show(updated, true);
        }, problem));
      } else key('refresh', 'Check again', read);
      key('out', 'Sign out', logout);
    }

    if (!flags) { row('Sign-in unavailable. Reopen Game backup to retry.'); return; }
    if (callback) {
      const attempt = callback;
      callback = null;
      await task('Signing you in…', async () => {
        const name = sessionStorage.getItem(pending);
        sessionStorage.removeItem(pending);
        if (!['google','twitter'].includes(name) || !attempt.code || !attempt.state) throw new Error();
        auth = await client(flags.appId);
        await auth.finish(attempt.code, attempt.state);
        signedIn(name);
      }, () => providers('Sign-in didn’t finish. Try again.'));
    } else if (provider) read();
    else providers();
  }
  async function shortcut(button) {
    const flags = await methods();
    if (!button.isConnected) return;
    if (!flags) { button.classList.remove('ac-jump'); button.textContent = 'Game backup'; return; }
    let signed = false;
    try { signed = !!localStorage.getItem(session); } catch {}
    button.classList.add('ac-jump');
    button.textContent = signed ? 'My saves' : 'Sign in & save';
    const badges = document.createElement('span');
    badges.setAttribute('aria-hidden', 'true');
    for (const k of ['google', 'twitter', 'email']) {
      if (!flags[k] || badges.children.length >= 2) continue;
      const logo = document.createElement('i');
      logo.className = 'ac-' + k;
      logo.innerHTML = icons[k];
      badges.appendChild(logo);
    }
    button.prepend(badges);
  }
  return { mount, shortcut };
})();
