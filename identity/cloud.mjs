// The only persistent account value is one validated game backup. No wallet,
// email, OAuth grant, trade or watchlist is included in the record.
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { createHash } from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import passport from '../passport.js';
import { gameStore } from './store.mjs';

const FIELD = 'coinmeow_v1', MAX = 256 * 1024;
const reply = (status, body) => ({ status, body });
const error = (status, error) => reply(status, { error });
const unavailable = () => error(503, 'unavailable');
const digest = value => createHash('sha256').update(value).digest('base64url');
const validate = data => passport.validate(data, new Date(Date.now() + 36 * 3600e3).toISOString().slice(0, 10));

// A month with daily play can have 62 date strings. Deduplicate the
// repeated prefix before compression to leave room in Privy's 1 KB budget.
export function pack(file, at) {
  const { day, hearts, limits, calendar } = validate(file);
  const cards = Object.values(calendar.months).map(c => [c.first, c.welcome || null,
    ...[c.stamped, c.seen].map(days => days.map(d => +d.slice(-2))), c.gifts, c.kept, c.prize, c.cup]);
  const data = [at, day, hearts, limits, calendar.welcome, cards];
  return deflateRawSync(JSON.stringify(data)).toString('base64url');
}

export function unpack(value) {
  if (typeof value !== 'string' || !/^[\w-]{1,1024}$/.test(value)) throw new Error('Invalid backup');
  const raw = inflateRawSync(Buffer.from(value, 'base64url'), { maxOutputLength: MAX });
  const [at, day, hearts, limits, welcome, cards] = JSON.parse(raw);
  if (!Number.isSafeInteger(at) || !Array.isArray(cards) || cards.length > 240) throw new Error('Invalid backup');
  const months = {};
  for (const [first, greeting, marks, opened, gifts, kept, prize, cup] of cards) {
    const month = first.slice(0, 7), date = d => month + '-' + String(d).padStart(2, '0');
    if (Object.hasOwn(months, month)) throw new Error('Invalid month');
    const c = { first, stamped: marks.map(date), seen: opened.map(date), gifts, kept, prize, cup };
    if (greeting) c.welcome = greeting;
    months[month] = c;
  }
  const file = validate({ format: 'CoinMeow', version: 1, hearts, day, limits,
    calendar: { v: 1, months, owe: 0, welcome } });
  return { at, file, revision: digest(value) };
}

async function read(req) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > MAX) return null;
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (Object.keys(data).length !== 2 || !Object.hasOwn(data, 'revision')) return null;
    return { file: validate(data.file), revision: data.revision };
  } catch { return null; }
}

export function createAccount({ appId, secret, request = fetch, keySet, store, requireStore = false } = {}) {
  if (!/^[a-z0-9]{15,48}$/.test(appId) || !secret) return unavailable;
  const keys = keySet || createRemoteJWKSet(new URL('https://auth.privy.io/api/v1/apps/' + appId + '/jwks.json'));
  const headers = { 'privy-app-id': appId, authorization: 'Basic ' + Buffer.from(appId + ':' + secret).toString('base64') };
  async function api(path, data) {
    const r = await request('https://api.privy.io/v1/' + path, {
      headers: { ...headers, 'content-type': 'application/json' }, redirect: 'error',
      signal: AbortSignal.timeout(6500), method: data ? 'PATCH' : 'GET',
      body: data ? JSON.stringify(data) : undefined
    });
    if (!r.ok) throw new Error('Account service unavailable');
    return r.json();
  }

  // Cache public flags only. The dashboard can enable social providers without
  // a release. Never return the full configuration or a Privy user to the UI.
  let flags, until = 0, loading, retryAt = 0;
  async function providers() {
    if (flags && Date.now() < until) return reply(200, flags);
    if (Date.now() < retryAt) return unavailable();
    if (!loading) {
      loading = api('apps/' + appId).then(app => {
        if (app.id !== appId) throw new Error('Wrong app');
        flags = { appId, google: app.google_oauth === true, twitter: app.twitter_oauth === true,
          email: app.email_auth === true && !app.captcha_enabled };
        until = Date.now() + 30000;
        return reply(200, flags);
      }).catch(() => {
        retryAt = Date.now() + 2000;
        return unavailable();
      }).finally(() => { loading = null; });
    }
    return loading;
  }
  const pending = new Map();
  async function game(did, input) {
    if (requireStore && !store) return unavailable();
    const path = 'users/' + did, player = digest(appId + ':' + did);
    let previous = store && await store.read(player);
    let meta;
    if (!previous) {
      // Only ask Privy on first access. Never mistake a failed read for a new game.
      const user = await api(path);
      if (user.id !== did) return unavailable();
      meta = user.custom_metadata || {};
      previous = Object.hasOwn(meta, FIELD) ? unpack(meta[FIELD]) : { revision: digest(did + ':empty'), file: null, at: null };
      if (store) previous = await store.seed(player, previous);
    }
    if (previous.file) validate(previous.file);
    if (!input) return reply(200, previous);
    if (input.revision !== previous.revision || !passport.continues(previous.file, input.file)) {
      return error(409, 'conflict');
    }
    if (store) {
      // The database checks the revision again inside the UPDATE, across instances.
      const saved = await store.write(player, input.revision, input.file);
      return saved ? reply(200, saved) : error(409, 'conflict');
    }
    const value = pack(input.file, Date.now());
    if (Buffer.byteLength(JSON.stringify({ ...meta, [FIELD]: value })) > 1024) return error(413, 'full');
    const saved = await api(path + '/custom_metadata', { custom_metadata: { [FIELD]: value } });
    if (saved.id !== did || saved.custom_metadata?.[FIELD] !== value) return unavailable();
    return reply(200, unpack(value));
  }

  return async (req, url) => {
    try {
      if (url.search) return error(400, 'invalid');
      if (url.pathname === '/api/account') {
        if (req.method !== 'GET') return error(405, 'method');
        return await providers();
      }
      if (url.pathname !== '/api/game' || !['GET', 'PUT'].includes(req.method)) return error(405, 'method');
      const token = /^Bearer ([\w.-]{24,4096})$/.exec(req.headers.authorization || '')?.[1];
      if (!token) return error(401, 'signin');
      let did;
      try {
        const { payload } = await jwtVerify(token, keys, { algorithms: ['ES256'],
          issuer: 'privy.io', audience: appId, requiredClaims: ['exp', 'sid', 'iat', 'sub'] });
        if (typeof payload.sid !== 'string' || !payload.sid || typeof payload.sub !== 'string' ||
            !/^did:privy:[a-zA-Z0-9_-]{1,128}$/.test(payload.sub) ||
            (payload.app_client_id && payload.app_client_id !== 'root') ||
            payload.linked_accounts !== undefined || payload.iat > Date.now() / 1000 + 60) return error(401, 'signin');
        did = payload.sub;
      } catch { return error(401, 'signin'); }

      if (req.method === 'GET') return await game(did);
      if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return error(415, 'json');
      if (Number(req.headers['content-length']) > MAX) return error(413, 'full');
      const input = await read(req);
      if (!input) return error(400, 'invalid');
      if (pending.has(did)) return error(409, 'conflict');
      const write = game(did, input);
      pending.set(did, write);
      try { return await write; } finally { pending.delete(did); }
    } catch { return unavailable(); }
  };
}

export const account = createAccount({
  appId: process.env.PRIVY_APP_ID, secret: process.env.PRIVY_APP_SECRET,
  store: process.env.DATABASE_URL ? gameStore(process.env.DATABASE_URL) : null,
  requireStore: process.env.VERCEL_ENV === 'production'
});
