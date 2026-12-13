// Offline. Synthetic app and users, ephemeral keys. No mail, cookies, or live API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { generateKeyPair, SignJWT } from 'jose';
import { createAccount, pack, unpack } from './cloud.mjs';
import calendar from '../koyomi.js';

const appId = 'fakeapp1234567890', uid = 'did:privy:testholder', secret = 'test-only';
const { privateKey, publicKey } = await generateKeyPair('ES256');
const now = Date.now();
function token(change = {}) {
  return new SignJWT({ sub: uid, sid: 'session', iss: 'privy.io', app_client_id: 'root',
    aud: appId, iat: Math.floor(now/1000), exp: Math.floor(now/1000)+1200, ...change })
    .setProtectedHeader({ alg: 'ES256' }).sign(privateKey);
}
const good = await token();
function setup() {
  const users = {}, calls = [];
  const handler = createAccount({ appId, secret, keySet:publicKey, request:async (url, opts) => {
    calls.push([url,opts.method]);
    assert.equal(opts.headers['privy-app-id'],appId);
    if (url.endsWith('/apps/'+appId)) return Response.json({
      id:appId, email_auth:true, google_oauth:true, twitter_oauth:false, secret });
    const id = url.split('/')[5];
    const user = users[id] ||= {id, linked_accounts:[{address:'personal'}],custom_metadata:{unrelated:'keep'}};
    if (opts.method==='PATCH') {
      assert.ok(url.endsWith('/custom_metadata'));
      const data = JSON.parse(opts.body);
      assert.deepEqual(Object.keys(data.custom_metadata),['coinmeow_v1']);
      Object.assign(user.custom_metadata, data.custom_metadata);
    }
    return Response.json(user);
  }});
  const run = (data, jwt=good, path='/api/game') => {
    const stream = Readable.from(data ? [Buffer.from(JSON.stringify(data))] : []);
    stream.method=data?'PUT':'GET';
    stream.headers = {authorization: 'Bearer '+jwt, 'content-type':'application/json'};
    return handler(stream, new URL(path,'https://example.org'));
  };
  return { users, calls, run };
}
function room() {
  const records = new Map(), store = { getItem:k=>records.get(k)??null, setItem:(k,v)=>records.set(k,v) };
  const day='2025-08-31';
  const core=calendar.make({store,now:()=>Date.parse(day+'T12:00Z'),eligible:()=>true,
    give:()=>true,emit:(_,d)=>({...d,took:true})});
  core.arrive(); core.land(day);
  return {format:'CoinMeow', version:1, hearts:12, day, limits:[1,1,1,0,0,0], calendar:core.book};
}
test('account flags are limited to available providers and app ID',async()=>{
  const {run}=setup();
  assert.deepEqual((await run(null,'','/api/account')).body,{appId, email:true, google:true, twitter:false});
});
test('a signed, current, app-specific access token is required before the user API',async()=>{
  const {run,calls}=setup();
  for (const jwt of ['',good.slice(0,-8)+'abcdefgh',await token({iss:'wrong'}),await token({aud:'other'}),
    await token({sid:''}),await token({linked_accounts:[]}),await token({sub:'invalid'}),
    await token({app_client_id:'other'}),await token({exp:900})]) {
    assert.equal((await run(null,jwt)).status,401);
  }
  assert.equal(calls.length,0);
});
test('a second device sees the exact game, unrelated fields and other accounts remain private',async()=>{
  const {run, users}=setup();
  const file=room();
  assert.deepEqual(unpack(pack(file,now)).file,file);
  const {revision}= (await run()).body;
  const saved=await run({revision,file});
  assert.equal(saved.status,200);
  assert.equal(users[uid].custom_metadata.unrelated,'keep');
  assert.deepEqual((await run()).body.file,file);
  assert.equal((await run(null,await token({sub:uid+'other'}))).body.file,null);
  assert.equal((await run({revision,file},await token({sub:uid+'other'}))).status,409);
  assert.doesNotMatch(JSON.stringify(saved),/unrelated|personal|linked_accounts|testholder/);
  assert.equal((await run({revision,file})).status,409);
  const update = part => run({revision:saved.body.revision,file:{...file,...part}});
  assert.equal((await update({hearts:8})).status,409);
  assert.equal((await update({limits:[0,0,0,0,0,0]})).status,409);
  assert.equal((await update({wallet:'never'})).status,400);
  assert.equal((await update({hearts:13})).status,200);
});
test('full, corrupt, or unreadable backups are never replaced',async()=>{
  const {run,calls,users}=setup();
  const {revision}=(await run()).body;
  users[uid].custom_metadata.large='x'.repeat(960);
  assert.equal((await run({revision,file:room()})).status,413);
  users[uid].custom_metadata.coinmeow_v1='damaged';
  assert.equal((await run({revision,file:room()})).status,503);
  assert.ok(calls.every(([,method])=>method==='GET'));
});

test('a cold burst shares one provider lookup, including when the provider is down', async () => {
  const path = new URL('https://example.org/api/account');
  for (const outage of [false, true]) {
    let calls = 0;
    const handler = createAccount({ appId, secret, request: async () => {
      calls++;
      if (outage) throw Error('offline');
      return Response.json({ id:appId, google_oauth:true, email_auth:true });
    }});
    const replies = await Promise.all(Array.from({length:1000}, () => handler({method:'GET'}, path)));
    assert.ok(replies.every(r => r.status === (outage ? 503 : 200)));
    assert.equal((await handler({method:'GET'}, path)).status, outage ? 503 : 200);
    assert.equal(calls, 1);
  }
});

test('simultaneous players save independently, conflicting updates cannot both win in one process', async () => {
  const { run, users } = setup();
  const file = room();
  const accounts = await Promise.all(Array.from({length:100}, async (_,i) => {
    const id = uid+i;
    users[id] = {id, custom_metadata:{}};
    const jwt = await token({sub:id});
    const {revision} = (await run(null,jwt)).body;
    const mine = {...file, hearts:file.hearts+i};
    const result = await run({revision,file:mine},jwt);
    assert.equal(result.status, 200);
    assert.deepEqual((await run(null,jwt)).body.file, mine);
    return { jwt, ...result.body };
  }));
  const {jwt, revision} = accounts[0];
  const writes = await Promise.all([1,2].map(n=>run({revision,file:{...file,hearts:file.hearts+n}},jwt)));
  assert.deepEqual(writes.map(r=>r.status).sort(), [200,409]);
});
