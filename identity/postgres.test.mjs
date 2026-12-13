// Explicit opt-in. Synthetic players in a fresh random namespace, removed on exit.
// No request is sent to Privy. This exercises real HTTP connections to Postgres.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { neon } from '@neondatabase/serverless';
import { generateKeyPair, SignJWT } from 'jose';
import { createAccount, pack } from './cloud.mjs';
import { gameStore } from './store.mjs';

test('two independent game servers migrate once and atomically advance a room', {
  skip: process.env.COINMEOW_DB_TEST !== '1'
}, async () => {
  const sql = neon(process.env.DATABASE_URL);
  const suffix = randomBytes(16).toString('hex'), appId = 'demo' + suffix;
  const pilot = 'did:privy:a' + suffix, second = 'did:privy:b' + suffix;
  const slot = did => createHash('sha256').update(appId + ':' + did).digest('base64url');
  const { privateKey, publicKey } = await generateKeyPair('ES256');
  const token = sub => new SignJWT({sub, sid:'test'}).setIssuer('privy.io').setAudience(appId)
    .setIssuedAt().setExpirationTime('5m').setProtectedHeader({alg:'ES256'}).sign(privateKey);
  const a = await token(pilot), b = await token(second);
  const file = { format:'CoinMeow', version:1, hearts:7, day:'2025-12-01', limits:[2,0,0,0,0,0],
    calendar:{ v:1, months:{}, owe:0, welcome:'first' } };
  let lookups = 0;
  function instance() {
    const handler = createAccount({ appId, secret:'test', keySet:publicKey,
      store:gameStore(process.env.DATABASE_URL), requireStore:true,
      request: async (url, opts) => {
        lookups++;
        assert.equal(opts.method,'GET');
        const id = url.split('/').pop();
        return Response.json({id, custom_metadata:id === pilot ? {coinmeow_v1:pack(file, 1750000000000)} : {}});
      }
    });
    return (jwt, body) => {
      const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
      req.method = body ? 'PUT' : 'GET';
      req.headers = { authorization:'Bearer '+jwt, 'content-type':'application/json' };
      return handler(req, new URL('https://example.com/api/game'));
    };
  }
  try {
    const desktop = instance(), phone = instance();
    const first = await desktop(a);
    assert.equal(first.status,200);
    assert.deepEqual(first.body.file,file);
    assert.equal(first.body.slot,slot(pilot));
    assert.deepEqual((await phone(a)).body,first.body);
    const fresh = await phone(b);
    assert.equal(fresh.body.file,null);
    const { revision } = first.body;
    const write = hearts => ({revision, file:{...file,hearts}});
    assert.equal((await phone(b,write(8))).status,409);
    const pair = await Promise.all([desktop(a,write(8)),phone(a,write(9))]);
    assert.deepEqual(pair.map(r=>r.status).sort(),[200,409]);
    const saved = pair.find(r=>r.status===200).body;
    assert.deepEqual((await instance()(a)).body,saved);
    assert.equal((await phone(a,{revision:saved.revision,file})).status,409);
    const big = structuredClone(file);
    big.hearts=144; big.calendar.welcome='had';
    for (let n=0; n<100; n++) {
      const first=new Date(Date.UTC(2015,n,1)).toISOString().slice(0,10);
      const stamped = [first];
      for (let d = 2; d <= 28; d++) {
        if (Math.sin((n+1)*d) > 0) stamped.push(first.slice(0,8)+String(d).padStart(2,'0'));
      }
      big.calendar.months[first.slice(0,7)] = {first, stamped, seen:[], gifts:[], kept:[], prize:0, cup:0};
    }
    assert.ok(pack(big, Date.now()).length > 1024);
    assert.equal((await desktop(a,{revision:saved.revision,file:big})).status,200);
    assert.deepEqual((await phone(a)).body.file,big);
    assert.equal((await desktop(b)).body.file,null);
    assert.equal(lookups,2);
  } finally {
    await sql`DELETE FROM coinmeow.game_saves WHERE player IN (${slot(pilot)}, ${slot(second)})`;
  }
});
