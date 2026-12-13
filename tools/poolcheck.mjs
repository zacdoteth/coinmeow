// Only prices the pool feed could have observed, even for a new listing.
import assert from 'node:assert/strict';
const now = Date.now(), asked = [];
const pool = (age, letter, pct) => ({
  attributes: { pool_created_at: new Date(now - age*60000).toISOString(), reserve_in_usd: '125000',
    base_token_price_usd:'0.00005', price_change_percentage: pct },
  relationships: { base_token: { data: {id: 'solana_' + letter.repeat(44)} } }
});
const pct = {m5:'-20', m15:'0', m30:'100', h1:'-100', h24:'3'};
globalThis.fetch = async url => {
  const path = new URL(url).pathname;
  asked.push(path);
  if (path.endsWith('/trending_pools')) return Response.json({data: [
    pool(38,'A',pct), pool(1,'B',pct), pool(95,'C',{ m5:'-100', m15:null, m30:'NaN', h1:'25' })
  ]});
  return Response.json([]);
};
process.env.COINGECKO_API_KEY = 'fixture';
const { highlights } = await import('../server.mjs');
const {solana} = await highlights();
assert.equal(solana.length, 3);
assert.deepEqual(solana[0].tail, [[30,.5],[15,1],[5,1.25],[0,1]]);
assert.equal(solana[1].tail,null);
assert.deepEqual(solana[2].tail, [[60,.8],[0,1]]);
assert.equal(asked.some(p=>p.includes('/ohlcv/')),false);
console.log('PASS pool snapshots, token age, invalid changes, no per-token history requests');
