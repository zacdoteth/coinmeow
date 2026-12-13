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
    document.addEventListener('DOMContentLoaded', () => HAJIME.done(() => {
      let fromYou = false;
      try { fromYou = sessionStorage.getItem(pending)?.startsWith('you:'); } catch { /* storage unavailable */ }
      review(fromYou);
    }), { once: true });
  }

  function review(fromYou) {
    PASSPORT.open(fromYou ? () => document.querySelector('#dock [data-go="you"]')?.click() : undefined);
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
  async function game(auth, current, input) {
    const token = await auth.token();
    if (!current() || !token) throw new Error('signin');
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
    google: '<svg aria-hidden="true" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.52-2.21 3.3v2.76h3.57c2.09-1.92 3.28-4.74 3.28-8.07z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.68l-3.57-2.76c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.16v2.84A11 11 0 0012 23z"/><path fill="#FBBC05" d="M5.84 14.09a6.6 6.6 0 010-4.18V7.07H2.16a11 11 0 000 9.86z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.55 10.55 0 0012 1a11 11 0 00-9.84 6.07l3.68 2.84C6.71 7.31 9.14 5.38 12 5.38z"/></svg>',
    twitter: '<svg aria-hidden="true" viewBox="0 0 24 24"><path fill="currentColor" d="M18.9 2H22l-7.5 8.6L23 22h-6.7l-5.2-6.9L5.1 22H2l7.6-8.8L1.5 2h6.9l4.7 6.3L18.9 2zm-1.2 18h1.9L7.3 3.9H5.2L17.7 20z"/></svg>',
    email: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="4" width="20" height="16" rx="4"/><path d="m3 6 9 7 9-7"/></svg>'
  };
  const names = { google: 'Google', twitter: 'X', email: 'Email' };

  // Only the provider marker survives a reload. Keep the display fields in
  // memory and never use a linked email or wallet as a public name.
  const listeners = new Set();
  let version = 0, member = null, available = false, checking;
  function marker() {
    try {
      const value = localStorage.getItem(session);
      if (Object.hasOwn(names, value)) return value;
    } catch { /* no storage */ }
    return null;
  }
  function notify(reset = false) {
    for (const fn of listeners) fn(member, reset);
  }
  function onChange(fn) {
    listeners.add(fn);
    fn(member);
  }
  function identify(provider, user) {
    const links = user?.linked_accounts;
    const link = provider !== 'email' && Array.isArray(links) && links.find(a => a?.type === provider + '_oauth');
    let name = 'You', photo = '';
    if (provider === 'twitter' && typeof link?.username === 'string' && /^\w{1,15}$/.test(link.username)) {
      name = '@' + link.username;
    } else if (provider === 'google' && typeof link?.name === 'string' && !link.name.includes('@')) {
      name = link.name.trim().slice(0, 80) || name;
    }
    if (typeof link?.profile_picture_url === 'string') {
      try {
        const url = new URL(link.profile_picture_url);
        if (!url.username && !url.password &&
            ['https://pbs.twimg.com', 'https://lh3.googleusercontent.com'].includes(url.origin) &&
            url.protocol === 'https:') photo = url.href;
      } catch { /* use the cat */ }
    }
    member = { provider, name, photo, via: 'Signed in via ' + names[provider] };
    notify();
  }
  function avatar() {
    const img = document.createElement('img');
    img.alt = '';
    img.className = 'ac-avatar';
    img.referrerPolicy = 'no-referrer';
    img.draggable = false;
    const cat = () => { img.onerror = null; img.src = 'toys/cat.png'; };
    if (member?.photo) { img.onerror = cat; img.src = member.photo; }
    else cat();
    return img;
  }
  function profile(host) {
    const text = document.createElement('span'), name = document.createElement('b'), via = document.createElement('small');
    name.textContent = member?.name || 'Guest';
    name.dir = 'auto';
    via.textContent = member?.via || 'On this device';
    text.append(name, via);
    host.classList.toggle('ac-member', !!member);
    host.replaceChildren(avatar(), text);
  }
  function clear(message = 'Session ended. Sign in again.') {
    version++;
    checking = null;
    member = null;
    try { localStorage.removeItem(session); } catch { /* no storage */ }
    notify(message);
  }
  async function resume() {
    const provider = marker(), id = version;
    if (!provider || callback || checking) return;
    const current = () => id === version && marker() === provider;
    checking = true;
    try {
      const flags = await methods();
      if (!flags || !current()) return;
      const auth = await client(flags.appId);
      const token = await auth.token();
      if (!current()) return;
      if (!token) { clear(); return; }
      if (member) return;
      identify(provider);
      const result = await auth.user();
      if (!current()) return;
      const valid = await auth.token();
      if (!current()) return;
      if (!valid) clear();
      else identify(provider, result?.user);
    } catch { /* a profile is optional, even when the game is available */ }
    finally { if (current()) checking = false; }
  }
  function init() {
    methods().then(flags => { available = !!flags; notify(); });
    resume();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); });
    window.addEventListener('storage', e => {
      if (e.storageArea !== localStorage || (e.key !== session && e.key !== null)) return;
      version++;
      checking = sdk = member = null;
      notify('Session changed in another tab.');
      resume();
    });
  }

  // Each opening owns its handlers. An old network response can neither
  // replace a file preview nor start a redirect after a player has left.
  async function mount(host, api, open, origin) {
    let id = version;
    const active = () => open() && id === version;
    // Keep the file controls folded while a returning player waits for
    // the provider list, especially on the first frame after OAuth.
    const expectAccount = api && (available || callback || marker());
    if (expectAccount) api.showAccount();
    const flags = await methods();
    if (!active()) return;
    // Welcome embeds only the sign-in controls. Existing accounts and
    // OAuth callbacks use the save sheet, with its full review controls.
    const inline = !api;
    if (inline && (!flags || callback || member || marker())) return;
    if (!flags && !callback && !expectAccount) return;
    host.hidden = false;
    host.removeAttribute('aria-busy');
    const sheet = host.closest('.passport');
    if (sheet) api.showAccount();
    const line = document.createElement('div'), actions = document.createElement('div');
    line.className = 'ac-status';
    line.setAttribute('role', 'status');
    actions.className = 'ac-keys';
    const identity = document.createElement('div');
    identity.className = 'ac-profile';
    host.replaceChildren(identity, line, actions);
    let auth, busy = false;
    identity.hidden = !member;
    if (member) profile(identity);

    function row(message) {
      line.textContent = message;
      actions.replaceChildren();
      api?.tools.querySelector('.ac-out')?.remove();
      if (sheet) sheet.querySelector('.rp-copy').textContent = !api.saved() ? 'Local save unavailable' :
        member ? 'Game progress only · Wallet data stays here' : 'Guests can play on this device. Wallet data stays here.';
    }
    function key(kind, content, run, label) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ac-' + kind + ' k-press';
      if (label) { b.setAttribute('aria-label', label); b.title = label; }
      b.innerHTML = content;
      b.onclick = () => { if (!busy && active()) run(); };
      (kind === 'out' ? api.tools : actions).appendChild(b);
      return b;
    }
    async function task(text, fn, onError) {
      if (busy || !active()) return;
      busy = true;
      line.textContent = text;
      actions.inert = true;
      if (api) api.tools.inert = true;
      host.setAttribute('aria-busy', 'true');
      try { await fn(); } catch (e) {
        if (active()) onError(e);
      } finally {
        busy = false;
        actions.inert = false;
        if (api && active()) api.tools.inert = false;
        host.removeAttribute('aria-busy');
      }
    }
    function providers(message) {
      const invitation = origin === 'you' ? 'Sign in to keep your hearts and gifts' :
        inline ? 'Sign in to save' : 'Sign in to save across devices';
      row(message || invitation);
      for (const k of Object.keys(icons)) if (flags[k]) {
        key(k, icons[k], () => k === 'email' ? emailForm() : social(k), 'Continue with ' + names[k]);
      }
    }
    function social(name) {
      task('Opening ' + names[name] + '…', async () => {
        sessionStorage.setItem(pending, origin === 'you' ? 'you:' + name : name);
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
          signedIn('email', await auth.verify(address, input));
        }, () => emailForm(address, address ? 'Check the code or go back to resend.' : 'Couldn’t send a code. Try again later.'));
      });
      field.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); submit.click(); } };
      requestAnimationFrame(() => { if (active()) field.focus({ preventScroll: true }); });
    }
    function signedIn(name, result) {
      if (id !== version) return;
      id = ++version;
      checking = false;
      try { localStorage.setItem(session, name); } catch { /* the SDK will report a missing token */ }
      identify(name, result?.user);
      if (active()) {
        if (inline) review(origin === 'you');
        else setTimeout(read, 0);
      }
    }
    function logout() {
      task('Signing out…', async () => {
        await auth.end();
        if (id === version) clear('Signed out · Your game stays on this device');
      }, () => retry('Sign-out incomplete. Try again.'));
    }
    function retry(text) {
      row(text);
      key('refresh', 'Retry', read);
      if (auth) key('out', 'Sign out', logout);
    }
    function problem(e) {
      api.checked(undefined);
      if (e.message === 'signin') {
        clear();
      } else if (e.message === 'full') retry('Account storage is full. Save a file below.');
      else if (e.message === 'conflict') retry('Another save was found. Check it before saving.');
      else retry('Cloud unavailable. Your local game is unchanged.');
    }
    function read() {
      task('Checking your save…', async () => {
        auth = await client(flags.appId);
        const cloud = await game(auth, active);
        if (!active()) return;
        if (!member && marker()) identify(marker());
        show(cloud);
      }, problem);
    }
    function show(cloud, justSaved) {
      const local = api.snapshot(), remote = cloud.file && api.validate(cloud.file);
      let restore = false, same = false;
      if (remote) {
        try { same = api.plan(remote).same; restore = !same; } catch { /* the local device may be ahead */ }
      }
      const canSave = api.continues(remote, local);
      const status = justSaved && same ? 'Saved to your account' : same ? 'Game saved' :
        restore ? remote.hearts.toLocaleString() + ' ♥ in your account' :
        canSave ? 'Back up your progress' : 'Different progress here. Both saves are safe.';
      api.checked(remote);
      row(status);
      if (same) {
        const stamp = new Date(cloud.at).toLocaleString(undefined, { month:'short', day:'numeric', hour:'numeric', minute:'2-digit' });
        line.textContent = '✓ ' + status + ' · ' + stamp;
        key('done', 'Done', api.done);
      } else if (restore) {
        key('save', 'Review restore', () => api.preview(remote));
      } else if (canSave) {
        key('save', 'Save to account', () => task('Saving your game…', async () => {
          const file = api.snapshot();
          const updated = await game(auth, active, { file, revision: cloud.revision });
          if (active()) show(updated, true);
        }, problem));
      } else key('refresh', 'Check again', read);
      key('out', 'Sign out', logout);
    }

    if (inline) { providers(); return; }
    if (!flags) { row('Sign-in unavailable. Reopen Game backup to retry.'); return; }
    if (callback) {
      const attempt = callback;
      callback = null;
      await task('Signing you in…', async () => {
        const name = sessionStorage.getItem(pending)?.replace(/^you:/, '');
        sessionStorage.removeItem(pending);
        if (!['google','twitter'].includes(name) || !attempt.code || !attempt.state) throw new Error();
        auth = await client(flags.appId);
        signedIn(name, await auth.finish(attempt.code, attempt.state));
      }, () => providers('Sign-in didn’t finish. Try again.'));
    } else if (marker() || member) read();
    else providers(api.notice);
  }
  function welcome(host, open, origin) {
    return mount(host, null, open, origin);
  }
  return { init, resume, onChange, profile, avatar, mount, welcome, get available() { return available; } };
})();
