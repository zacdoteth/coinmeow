// Offline lifecycle test. No external sockets or API keys.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
delete process.env.COINGECKO_API_KEY;
const { serve, stats } = await import('../nagare.mjs');
function page() {
  const req = new EventEmitter();
  const res = Object.assign(new EventEmitter(), {
    response: '',
    writeHead(status, headers) {
      assert.equal(status, 200);
      assert.equal(headers['cache-control'], 'no-store');
    },
    write(s) { this.response += s; return true; },
    end(s) { this.write(s); this.emit('close'); }
  });
  serve(req, res, new URLSearchParams('ids=bitcoin,ethereum,solana'));
  return {req,res};
}
const pages = Array.from({ length:512 }, page);
assert.equal(stats().viewers, pages.length);
assert.equal(stats().coins, 3);
assert.match(page().res.response, /retry: [345]\d{4}[\s\S]*"open":false/);
for (const [i, {req,res}] of pages.entries()) {
  (i % 2 ? req : res).emit('close');
  res.emit('close');
  req.emit('close');
  assert.equal(stats().viewers, pages.length - i - 1);
  assert.equal(stats().coins, i === pages.length - 1 ? 0 : 3);
}
console.log('PASS 512 simulated streams, staggered overflow, cleanup even on duplicate closes');
