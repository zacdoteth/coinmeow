const BASE = "https://pro-api.coingecko.com/api/v3";
const KEY = process.env.COINGECKO_API_KEY || "";
const TTL = {
  key: 3e5,
  markets: 3e4,
  token: 3e4,
  simple: 2e4,
  info: 6e5,
  coin: 6 * 36e5,
  ohlcv: 6e5,
  search: 3e5,
  wallet: 6e4,
  chartShort: 6e4,
  /* the last hour or day: a minute old is old enough */
  chartMid: 3e5,
  /* the week */
  chartLong: 36e5,
  /* the month and the year: an hour changes nothing you can see */
  days: 36e5,
  /* a month of whole days (the closet's σ): a new day closes once in twenty-four hours, so an hour is plenty */
  life: 6 * 36e5,
  /* a coin's whole life in daily points: yesterday's days do not change */
  venues: 12e4,
  /* where a coin trades (its tickers, its pools): two minutes */
  trust: 6 * 36e5,
  /* CoinGecko's ranking of the exchanges themselves: it moves by the week */
  insights: 6e5,
  /* CoinGecko's AI Coin Insights: a new one comes a few times a day */
  pulse: 3e5,
  /* the whole market's totals, what is trending, the day's biggest movers: five minutes */
  treasury: 36e5,
  /* which public companies hold a coin: a filing changes it, not a tick: an hour */
  perps: 12e4,
  /* every perpetual's funding and open interest: one list for all coins, two minutes */
  news: 3e5,
  /* CoinGecko's news about a coin: five minutes */
  missing: 6e4
};
const MAX_AIR = 8;
const MAX_MINUTE = 300;
const TIMEOUT = 8e3;
const RETRY_WAIT = 700;
const counters = { calls: 0, hits: 0, shared: 0, errors: 0, retries: 0, notFound: 0 };
const cache = new Map();
const air = new Map();
const stamps = [];
let flying = 0;
const queue = [];
function slot() {
  return new Promise((go) => {
    queue.push(go);
    pump();
  });
}
function pump() {
  const now = Date.now();
  while (stamps.length && now - stamps[0] > 6e4) stamps.shift();
  while (queue.length && flying < MAX_AIR && stamps.length < MAX_MINUTE) {
    flying++;
    stamps.push(Date.now());
    queue.shift()();
  }
  if (queue.length && stamps.length >= MAX_MINUTE) setTimeout(pump, 6e4 - (now - stamps[0]) + 5);
}
function land() {
  flying--;
  pump();
}
class GeckoError extends Error {
  constructor(path, status, why) {
    super(`CoinGecko ${status || "unreachable"} on ${path}${why ? ": " + why : ""}`);
    this.status = status || 0;
    this.path = path;
  }
}
async function once(path) {
  await slot();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    counters.calls++;
    const r = await fetch(BASE + path, {
      headers: { "x-cg-pro-api-key": KEY, accept: "application/json" },
      signal: ctl.signal
    });
    const text = await r.text();
    return { status: r.status, text, retryAfter: Number(r.headers.get("retry-after")) || 0 };
  } catch (e) {
    return { status: 0, text: "", why: e.name === "AbortError" ? "timed out after 8 s" : "network error" };
  } finally {
    clearTimeout(timer);
    land();
  }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function fly(path, kind) {
  if (!KEY) throw new GeckoError(path, 0, "no key in the environment");
  let res = await once(path);
  if (res.status === 429 || res.status >= 500 || res.status === 0) {
    counters.retries++;
    await wait(Math.min(2e3, Math.max(RETRY_WAIT, res.retryAfter * 1e3)));
    res = await once(path);
  }
  if (res.status === 404) {
    counters.notFound++;
    const data2 = { missing: true };
    cache.set(path, { at: Date.now(), ttl: TTL.missing, data: data2 });
    return data2;
  }
  if (res.status !== 200) {
    counters.errors++;
    throw new GeckoError(path, res.status, res.why);
  }
  let data;
  try {
    data = JSON.parse(res.text);
  } catch {
    counters.errors++;
    throw new GeckoError(path, 200, "answer was not JSON");
  }
  cache.set(path, { at: Date.now(), ttl: TTL[kind] || 3e4, data });
  if (cache.size > 3e3) prune();
  return data;
}
function prune() {
  const now = Date.now();
  for (const [k, v] of cache) if (now - v.at > v.ttl) cache.delete(k);
  while (cache.size > 2500) cache.delete(cache.keys().next().value);
}
export async function get(path, kind) {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < hit.ttl) {
    counters.hits++;
    return hit.data;
  }
  if (air.has(path)) {
    counters.shared++;
    return air.get(path);
  }
  const p = fly(path, kind).finally(() => air.delete(path));
  air.set(path, p);
  return p;
}
export function cached(path) {
  const hit = cache.get(path);
  return !!(hit && Date.now() - hit.at < hit.ttl);
}
export function stats() {
  const now = Date.now();
  return { ...counters, inAir: flying, queued: queue.length, lastMinute: stamps.filter((t) => now - t < 6e4).length, cached: cache.size, keyPresent: !!KEY };
}
const enc = encodeURIComponent;
const SOL = "solana";
export const paths = {
  key: () => "/key",
  markets: (ids) => `/coins/markets?vs_currency=usd&ids=${ids.map(enc).join(",")}&sparkline=true&price_change_percentage=1h,24h,7d,14d,30d,200d,1y&per_page=250`,
  coin: (id) => `/coins/${enc(id)}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false`,
  info: (mint) => `/onchain/networks/${SOL}/tokens/${mint}/info`,
  token: (mint) => `/onchain/networks/${SOL}/tokens/${mint}?include=top_pools`,
  ohlcv: (mint) => `/onchain/networks/${SOL}/tokens/${mint}/ohlcv/hour?aggregate=4&limit=42&currency=usd`,
  simple: (mints) => `/onchain/simple/networks/${SOL}/token_price/${mints.join(",")}?include_24hr_price_change=true&include_market_cap=true&include_total_reserve_in_usd=true`,
  search: (q) => `/search?query=${enc(q)}`,
  searchPools: (q) => `/onchain/search/pools?query=${enc(q)}&network=${SOL}&include=base_token`,
  balances: (a, network = SOL) => `/onchain/wallets/${a}/balances?networks=${network}&sort=value_usd_desc&per_page=100`,
  pnl: (a, network = SOL) => `/onchain/wallets/${a}/pnl?networks=${network}&per_page=300`,
  chart: (id, days) => `/coins/${enc(id)}/market_chart?vs_currency=usd&days=${days}`,
  candles: (mint, tf, agg, limit) => `/onchain/networks/${SOL}/tokens/${mint}/ohlcv/${tf}?aggregate=${agg}&limit=${limit}&currency=usd`,
  /* THE CLOSET's month: a coin's price at each UTC midnight of the last thirty days (and one point for now, which is not a day) */
  daily: (id) => `/coins/${enc(id)}/market_chart?vs_currency=usd&days=30&interval=daily`,
  /* THE LEDGER (folio/chobo.js): where a coin trades (one page of its tickers, CoinGecko's own order), how far CoinGecko trusts each
     exchange (its ranking of them, 250 deep), the coin's Solana pools with each pool's exchange named, and CoinGecko's own AI Coin
     Insights about it (their words, newest first) */
  tickers: (id) => `/coins/${enc(id)}/tickers?include_exchange_logo=true&depth=false`,
  exchanges: () => "/exchanges?per_page=250&page=1",
  pools: (mint) => `/onchain/networks/${SOL}/tokens/${mint}/pools?include=dex&page=1`,
  insights: (id) => `/insights?coin_id=${enc(id)}&per_page=5`,
  /* THE HIGHLIGHTS (folio/hayari.js): the whole market in three figures, what people are searching for, the day's biggest moves
     among the thousand largest coins, and the pools trending on Solana */
  global: () => "/global",
  top: () => "/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=100&page=1&sparkline=false",
  trending: () => "/search/trending",
  movers: () => "/coins/top_gainers_losers?vs_currency=usd&duration=24h&top_coins=1000",
  solTrending: () => `/onchain/networks/${SOL}/trending_pools?include=base_token&duration=24h&page=1`,
  /* A MAJOR COIN'S OWN ALPHA (folio/kami.js: HOLDERS · MARKETS · NEWS): the public companies that keep it in their treasury (CoinGecko
     lists them for bitcoin, ethereum and solana), every perpetual that trades it with its funding and open interest (one list for all
     coins, 250 a page), and CoinGecko's news about it */
  treasury: (id) => `/companies/public_treasury/${enc(id)}`,
  derivatives: (page) => `/derivatives?per_page=250&page=${page}`,
  news: (id) => `/news?coin_id=${enc(id)}`
};
export const key = () => get(paths.key(), "key");
export const coin = (id) => get(paths.coin(id), "coin");
export const info = (mint) => get(paths.info(mint), "info");
export const token = (mint) => get(paths.token(mint), "token");
export const ohlcv = (mint) => get(paths.ohlcv(mint), "ohlcv");
export const search = (q) => get(paths.search(q), "search");
export const searchPools = (q) => get(paths.searchPools(q), "search");
export const balances = (a, network) => get(paths.balances(a, network), "wallet");
export const pnl = (a, network) => get(paths.pnl(a, network), "wallet");
export const chart = (id, days, kind) => get(paths.chart(id, days), kind);
export const candles = (mint, tf, agg, limit, kind) => get(paths.candles(mint, tf, agg, limit), kind);
export const daily = (id) => get(paths.daily(id), "days");
export const dayCandles = (mint) => get(paths.candles(mint, "day", 1, 31), "days");
export const tickers = (id) => get(paths.tickers(id), "venues");
export const exchanges = () => get(paths.exchanges(), "trust");
export const pools = (mint) => get(paths.pools(mint), "venues");
export const insights = (id) => get(paths.insights(id), "insights");
export const global = () => get(paths.global(), "pulse");
export const top = () => get(paths.top(), "markets");
export const trending = () => get(paths.trending(), "pulse");
export const movers = () => get(paths.movers(), "pulse");
export const solTrending = () => get(paths.solTrending(), "pulse");
export const treasury = (id) => get(paths.treasury(id), "treasury");
export const derivatives = (page) => get(paths.derivatives(page), "perps");
export const news = (id) => get(paths.news(id), "news");
const marketMemo = new Map();
export async function markets(ids) {
  const now = Date.now();
  const out = {};
  const need = [];
  for (const id of ids) {
    const m = marketMemo.get(id);
    if (m && now - m.at < TTL.markets) {
      counters.hits++;
      out[id] = m;
    } else need.push(id);
  }
  for (let i = 0; i < need.length; i += 200) {
    const part = need.slice(i, i + 200).sort();
    const path = paths.markets(part);
    const rows = await get(path, "markets");
    const at = Date.now();
    for (const id of part) {
      const row = Array.isArray(rows) ? rows.find((r) => r.id === id) || null : null;
      const m = { at, row, path };
      marketMemo.set(id, m);
      out[id] = m;
    }
  }
  return out;
}
const simpleMemo = new Map();
export async function simple(mints) {
  const now = Date.now();
  const out = {};
  const need = [];
  for (const m of mints) {
    const s = simpleMemo.get(m);
    if (s && now - s.at < TTL.simple) {
      counters.hits++;
      out[m] = s;
    } else need.push(m);
  }
  for (let i = 0; i < need.length; i += 30) {
    const part = need.slice(i, i + 30).sort();
    const path = paths.simple(part);
    const d = await get(path, "simple");
    const a = d && d.data && d.data.attributes || {};
    const at = Date.now();
    for (const m of part) {
      const s = {
        at,
        path,
        price: a.token_prices ? a.token_prices[m] ?? null : null,
        ch24: a.h24_price_change_percentage ? a.h24_price_change_percentage[m] ?? null : null,
        mcap: a.market_cap_usd ? a.market_cap_usd[m] ?? null : null,
        reserve: a.total_reserve_in_usd ? a.total_reserve_in_usd[m] ?? null : null
      };
      simpleMemo.set(m, s);
      out[m] = s;
    }
  }
  return out;
}
export const BASE_URL = BASE;
