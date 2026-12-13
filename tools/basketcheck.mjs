import assert from "node:assert/strict";
const hours = Array.from({ length: 168 }, (_, i) => i);
const gap = hours.slice();
gap[159] = null;
const feeds = { full: hours, recent: hours.slice(-24), gap };
const candles = Array.from({ length: 42 }, (_, i) => [i * 14400, i, i, i, String(i), 1]).reverse();
const token = "A".repeat(44), broken = "B".repeat(44);
const requests = [];
globalThis.fetch = async (url) => {
  const { pathname } = new URL(url);
  requests.push(pathname);
  if (pathname.endsWith("/coins/markets")) return Response.json(Object.entries(feeds).map(([id, price]) => ({ id, symbol: id, current_price: 167, sparkline_in_7d: { price } })));
  if (pathname.endsWith("/info")) return Response.json({ data: { attributes: { symbol: "POOL" } } });
  if (pathname.endsWith("/ohlcv/hour")) {
    const list = pathname.includes(broken) ? candles.filter((_, i) => i !== 2) : candles;
    return Response.json({ data: { attributes: { ohlcv_list: list } } });
  }
  return new Response("", { status: 404 });
};
process.env.COINGECKO_API_KEY = "fixture";
const { buildCats } = await import("../server.mjs");
const [full, recent, hole] = await buildCats(Object.keys(feeds).map((id) => ({ id })), 0);
assert.equal(requests.length, 4);
assert.deepEqual(full.day, [143, 147, 151, 155, 159, 163, 167]);
assert.equal(full.week.length, 13);
assert.equal(full.week[0], 0);
assert.match(full.src.day, /sparkline_in_7d/);
assert.equal(recent.day, void 0);
assert.equal(hole.day, void 0);
const [pool, sparse] = await buildCats([{ mint: token }, { mint: broken }], 0);
assert.deepEqual(pool.day, [35, 36, 37, 38, 39, 40, 41]);
assert.match(pool.src.day, /ohlcv/);
assert.equal(sparse.day, void 0);
assert.equal(requests.filter((s) => s.endsWith("/ohlcv/hour")).length, 2);
assert.equal(requests.filter((s) => s.includes("market_chart")).length, 0);
console.log("BASKETCHECK ALL PASS");
