import assert from "node:assert/strict";
import networks from "../networks.js";
const sol = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const eth = "0x" + "a".repeat(40);
const btc = "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa";
const native = "0x" + "e".repeat(40);
for (const name of ["cat.eth", "kitten.Cat.ETH", "🐱.eth"]) {
  assert.ok(networks.ens(name));
  assert.equal(networks.address(name), null);
}
for (const text of [null, ".eth", "a..eth", "not an ens.eth", "https://cat.eth", "cat.eth/x", "cat.eth.example", "a".repeat(241) + ".eth"])
  assert.equal(networks.ens(text), false);
assert.equal(networks.address(sol), "solana");
assert.equal(networks.address("1".repeat(32)), "solana");
assert.equal(networks.address(eth), "eth");
assert.equal(networks.address(btc), "bitcoin");
assert.equal(networks.address("bc1q" + "w".repeat(38)), "bitcoin");
assert.equal(networks.address("bc1p" + "a".repeat(58)), "bitcoin");
for (const bad of [null, "", "0xabc", eth + "f", "a".repeat(64), "../" + btc, "bc1q" + "a".repeat(37) + "W"]) {
  assert.equal(networks.address(bad), null);
}
process.env.COINGECKO_API_KEY = "offline";
const { wallet, highlights } = await import("../server.mjs");
const seen = [];
globalThis.fetch = async (input, init) => {
  const u = new URL(input);
  seen.push({ url: u, headers: init.headers });
  const json = (value) => Response.json(value);
  if (u.hostname === "blockstream.info") return json({
    address: btc,
    chain_stats: { funded_txo_sum: 23e7, spent_txo_sum: 8e7 },
    mempool_stats: { funded_txo_sum: 1e9 }
  });
  if (u.pathname.endsWith("/balances")) return json({ data: { attributes: {
    total_value_usd: "62",
    total_holdings: 3,
    balances: [
      { token_type: "native", address: native, balance: "2", price_usd: "25", value_usd: 50 },
      { token_type: "erc20", address: eth, coingecko_coin_id: "usd-coin", balance: "10", price_usd: "1", value_usd: 10 },
      { token_type: "erc20", balance: 2, price_usd: "1", value_usd: 2 }
    ]
  } } });
  if (u.pathname.endsWith("/pnl")) return json({ data: { attributes: { token_stats: [{ address: eth, average_buy_price_usd: "0.99" }] } } });
  if (u.pathname.endsWith("/coins/markets")) {
    const list = u.searchParams.get("ids")?.split(",") || Array.from({ length: 100 }, (_, i) => "rank-" + (i + 1));
    return json(list.map((id, i) => ({
      id,
      symbol: id,
      name: id,
      market_cap_rank: i + 1,
      current_price: 50,
      market_cap: 2e3 - i,
      price_change_percentage_24h: -1,
      sparkline_in_7d: { price: i ? [null, 5] : Array.from({ length: 169 }, (_, n) => n + 1) }
    })));
  }
  if (u.pathname.includes("/coins/")) return json({ platforms: { solana: sol } });
  return json({});
};
assert.equal((await wallet("bad")).status, 400);
assert.equal(seen.length, 0);
const e = (await wallet(eth)).body;
assert.deepEqual(e.cats.map((c) => [c.id, c.network, c.mint]), [["ethereum", "eth", null], ["usd-coin", "eth", null]]);
assert.equal(e.cats[1].avgBuy, 0.99);
assert.equal(e.total, 60);
assert.equal(e.cgTotal, 62);
assert.equal(e.leftOut.n, 1);
assert.equal(e.leftOut.usd, 2);
assert.equal(seen.filter((r) => r.url.searchParams.get("networks") === "eth").length, 2);
assert(!seen.some((r) => r.url.href.includes("/networks/solana")));
const b = (await wallet(btc)).body;
assert.equal(b.cats[0].held, 1.5);
assert.equal(b.total, 75);
assert.equal(b.cats[0].mint, null);
await wallet(btc);
const reads = seen.filter((r) => r.url.hostname === "blockstream.info");
assert.equal(reads.length, 1);
assert.equal(reads[0].headers, void 0);
const { top } = await highlights();
assert.equal(top.length, 100);
assert.equal(top[0].rank, 1);
assert.equal(top[99].rank, 100);
assert.equal(top[99].ch24, -1);
assert.deepEqual(top[0].week, Array.from({ length: 13 }, (_, i) => 1 + 14 * i));
assert.equal(top[1].week, null);
const firstPage = seen.filter((r) => r.url.searchParams.get("order") === "market_cap_desc");
assert.equal(firstPage.length, 1);
assert.equal(firstPage[0].url.searchParams.get("sparkline"), "true");
assert.equal(firstPage[0].url.searchParams.get("per_page"), "100");
console.log("PASS network routing, ETH listing gaps, confirmed BTC, price, rank and 7-day data");
