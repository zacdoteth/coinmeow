import http from "node:http";
import { ui } from "./ui.mjs";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import * as Y from "./yamori.mjs";
import * as NAGARE from "./nagare.mjs";
const require = createRequire(import.meta.url);
const KETTO = require("./ketto.js");
const NETWORKS = require("./networks.js");
const KEY = process.env.COINGECKO_API_KEY || "";
const num = KETTO.num;
const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const COIN = /^[a-z0-9][a-z0-9._-]{0,79}$/;
const NATIVE_SOL = "11111111111111111111111111111111";
const WSOL = "So11111111111111111111111111111111111111112";
async function soft(p) {
  try {
    return await p;
  } catch (e) {
    return { failed: String(e.message || e) };
  }
}
const ok = (d) => d && !d.missing && !d.failed;
async function buildCats(entries, now = Date.now(), pulse = false) {
  const E = entries.map((e) => ({ id: e.id || null, mint: e.mint || null, network: e.network || (e.mint ? "solana" : null), over: e.over || null, coin: null, info: null, token: null }));
  const marketIds = () => {
    const ids2 = new Set(E.filter((e) => e.id).map((e) => e.id));
    if (pulse && E.length) ids2.add("bitcoin");
    return [...ids2];
  };
  {
    const early = marketIds();
    if (early.length) soft(Y.markets(early));
  }
  await Promise.all(E.filter((e) => e.id).map(async (e) => {
    e.coin = await soft(Y.coin(e.id));
    if (ok(e.coin) && !e.mint && !e.network) {
      const m = e.coin.platforms && e.coin.platforms.solana;
      if (m && MINT.test(m)) e.mint = m;
    }
  }));
  await Promise.all(E.filter((e) => e.mint).map(async (e) => {
    [e.info, e.token] = await Promise.all([soft(Y.info(e.mint)), soft(Y.token(e.mint))]);
    if (!e.id) {
      const a = ok(e.info) && e.info.data.attributes || ok(e.token) && e.token.data.attributes || {};
      if (a.coingecko_coin_id) e.id = a.coingecko_coin_id;
    }
  }));
  await Promise.all(E.filter((e) => e.id && !e.coin).map(async (e) => {
    e.coin = await soft(Y.coin(e.id));
  }));
  const ids = marketIds();
  let mk = {};
  if (ids.length) {
    const m = await soft(Y.markets(ids));
    if (!m.failed) mk = m;
  }
  const bareE = E.filter((e) => e.mint && !(e.id && mk[e.id] && mk[e.id].row));
  const bare = [...new Set(bareE.map((e) => e.mint))];
  const pooled = [...new Set(bareE.filter((e) => !ok(e.token) || ((e.token.data.relationships || {}).top_pools || {}).data?.length).map((e) => e.mint))];
  let sp = {};
  const oh = {};
  if (bare.length) {
    const [s] = await Promise.all([
      soft(Y.simple(bare)),
      ...pooled.map(async (m) => {
        oh[m] = await soft(Y.ohlcv(m));
      })
    ]);
    if (!s.failed) sp = s;
  }
  const cats = E.map((e) => assemble(e, e.id ? mk[e.id] : null, e.mint ? sp[e.mint] : null, e.mint ? oh[e.mint] : null, now));
  const btc = pulse && mk.bitcoin?.row;
  if (btc) {
    const benchmark = {
      ch24: num(btc.price_change_percentage_24h_in_currency ?? btc.price_change_percentage_24h),
      ch7d: num(btc.price_change_percentage_7d_in_currency),
      ch30d: num(btc.price_change_percentage_30d_in_currency)
    };
    for (const cat of cats) if (!cat.error) cat.btc = benchmark;
  }
  return cats;
}
function assemble(e, mk, sp, oh, now) {
  const src = {};
  const why = {};
  const row = mk && mk.row;
  const coin = ok(e.coin) ? e.coin : null;
  const info = ok(e.info) ? e.info.data.attributes : null;
  const tok = ok(e.token) ? e.token.data.attributes : null;
  const pools = ok(e.token) ? (e.token.included || []).filter((x) => x.type === "pool").map((x) => x.attributes) : [];
  const P = {
    market: mk && mk.path,
    coin: e.id && Y.paths.coin(e.id),
    info: e.mint && Y.paths.info(e.mint),
    token: e.mint && Y.paths.token(e.mint),
    simple: sp && sp.path,
    ohlcv: e.mint && Y.paths.ohlcv(e.mint)
  };
  if (!row && !info && !tok && !coin) {
    return { id: e.id, mint: e.mint, error: "CoinGecko knows no coin or Solana token by this name", at: new Date(now).toISOString() };
  }
  const pick = (field, options, missing) => {
    for (const [v, p] of options) {
      const n = num(v);
      if (n !== null) {
        src[field] = p;
        return n;
      }
    }
    why[field] = missing;
    return null;
  };
  const str = (field, options, missing) => {
    for (const [v, p] of options) if (v !== null && v !== void 0 && v !== "") {
      src[field] = p;
      return v;
    }
    if (missing) why[field] = missing;
    return null;
  };
  const top = pools[0] || null;
  const notListed = "CoinGecko does not list this token as a coin, and the on-chain data has no such figure";
  const notSolana = "not a Solana token, so there is no on-chain read";
  const cat = {
    id: e.id || null,
    mint: e.mint || null,
    // A token's availability in a Solana pool need not mean it originated there.
    network: e.network || (coin?.asset_platform_id === "ethereum" ? "eth" : coin?.asset_platform_id === "solana" ? "solana" : null),
    sym: (str("sym", [[row && row.symbol, P.market], [info && info.symbol, P.info], [tok && tok.symbol, P.token], [coin && coin.symbol, P.coin]], "no symbol") || "").toUpperCase() || null,
    name: str("name", [[row && row.name, P.market], [info && info.name, P.info], [tok && tok.name, P.token], [coin && coin.name, P.coin]], "no name"),
    mark: str("mark", [[row && row.image, P.market], [info && info.image && info.image.large, P.info], [tok && tok.image_url, P.token], [coin && coin.image && coin.image.large, P.coin]], "no image"),
    price: pick("price", [[row && row.current_price, P.market], [tok && tok.price_usd, P.token], [sp && sp.price, P.simple]], "no price from CoinGecko"),
    ch1h: pick("ch1h", [[row && row.price_change_percentage_1h_in_currency, P.market], [top && top.price_change_percentage && top.price_change_percentage.h1, P.token + " (top pool)"]], "no hourly move from CoinGecko"),
    ch24: pick("ch24", [[row && row.price_change_percentage_24h_in_currency, P.market], [row && row.price_change_percentage_24h, P.market], [sp && sp.ch24, P.simple]], "no day's move from CoinGecko"),
    ch7d: null,
    ch30d: pick("ch30d", [[row && row.price_change_percentage_30d_in_currency, P.market]], row ? "CoinGecko gave no 30-day move" : notListed),
    week: null,
    rank: pick("rank", [[row && row.market_cap_rank, P.market]], row ? "CoinGecko gives this coin no rank" : notListed),
    mcap: pick("mcap", [[row && row.market_cap, P.market], [tok && tok.market_cap_usd, P.token], [sp && sp.mcap, P.simple]], "CoinGecko gives no market cap (only a fully diluted value)"),
    fdv: pick("fdv", [[row && row.fully_diluted_valuation, P.market], [tok && tok.fdv_usd, P.token]], "no fully diluted value from CoinGecko"),
    liquidity: pick("liquidity", [[tok && tok.total_reserve_in_usd, P.token], [sp && sp.reserve, P.simple]], e.mint ? "no pool reserve from CoinGecko" : notSolana),
    vol24: pick("vol24", [[row && row.total_volume, P.market], [tok && tok.volume_usd && tok.volume_usd.h24, P.token]], "no day's volume from CoinGecko"),
    born: null,
    holders: pick("holders", [[info && info.holders && info.holders.count, P.info]], e.mint ? "CoinGecko gives no holder count" : notSolana),
    top10: pick("top10", [[info && info.holders && info.holders.distribution_percentage && info.holders.distribution_percentage.top_10, P.info]], e.mint ? "CoinGecko gives no holder spread" : notSolana),
    mintAuthority: null,
    freezeAuthority: null,
    honeypot: null,
    gt: pick("gt", [[info && info.gt_score, P.info]], e.mint ? "no trust score from CoinGecko" : notSolana),
    verified: info && typeof info.gt_verified === "boolean" ? info.gt_verified : null,
    categories: null
  };
  if (cat.mcap === 0) {
    cat.mcap = null;
    why.mcap = "CoinGecko does not know this coin's market cap (it prints 0)";
  }
  const noRow = (what) => row ? "CoinGecko gave no " + what + " for this coin" : notListed;
  cat.ch14d = pick("ch14d", [[row && row.price_change_percentage_14d_in_currency, P.market]], noRow("14-day move"));
  cat.ch200d = pick("ch200d", [[row && row.price_change_percentage_200d_in_currency, P.market]], noRow("200-day move"));
  cat.ch1y = pick("ch1y", [[row && row.price_change_percentage_1y_in_currency, P.market]], noRow("one-year move"));
  cat.high24 = pick("high24", [[row && row.high_24h, P.market]], noRow("high of the day"));
  cat.low24 = pick("low24", [[row && row.low_24h, P.market]], noRow("low of the day"));
  cat.circ = pick("circ", [[row && row.circulating_supply, P.market]], noRow("circulating supply"));
  cat.supply = pick("supply", [[row && row.total_supply, P.market], [tok && tok.normalized_total_supply, P.token + " (normalized_total_supply)"]], "no total supply from CoinGecko");
  cat.maxSupply = pick("maxSupply", [[row && row.max_supply, P.market]], row ? "CoinGecko names no maximum supply for this coin" : notListed);
  for (const k of ["circ", "supply", "maxSupply"]) if (cat[k] !== null && !(cat[k] > 0)) {
    cat[k] = null;
    delete src[k];
    why[k] = "CoinGecko does not know it (it prints 0)";
  }
  const dated = (field, v, at) => {
    const t = Date.parse(at || "");
    if (v === null || !isFinite(t)) {
      why[field] = row ? "CoinGecko gave no date for it" : notListed;
      return null;
    }
    src[field] = P.market;
    return new Date(t).toISOString();
  };
  cat.ath = pick("ath", [[row && row.ath, P.market]], row ? "CoinGecko gave no all-time high for this coin" : "CoinGecko keeps no all-time high for a token it knows only on chain");
  cat.athCh = pick("athCh", [[row && row.ath_change_percentage, P.market]], noRow("distance from its all-time high"));
  cat.athAt = dated("athAt", cat.ath, row && row.ath_date);
  cat.atl = pick("atl", [[row && row.atl, P.market]], row ? "CoinGecko gave no all-time low for this coin" : "CoinGecko keeps no all-time low for a token it knows only on chain");
  cat.atlCh = pick("atlCh", [[row && row.atl_change_percentage, P.market]], noRow("distance from its all-time low"));
  cat.atlAt = dated("atlAt", cat.atl, row && row.atl_date);
  cat.watchers = pick("watchers", [[coin && coin.watchlist_portfolio_users, P.coin + " (watchlist_portfolio_users)"]], e.id ? "CoinGecko gave no watchlist count" : notListed);
  cat.votesUp = pick("votesUp", [[coin && coin.sentiment_votes_up_percentage, P.coin + " (sentiment_votes_up_percentage)"]], e.id ? "CoinGecko gave no sentiment votes" : notListed);
  cat.votesDown = pick("votesDown", [[coin && coin.sentiment_votes_down_percentage, P.coin + " (sentiment_votes_down_percentage)"]], e.id ? "CoinGecko gave no sentiment votes" : notListed);
  {
    const L = coin && coin.links || {};
    const web = (u) => {
      try {
        const x = new URL(String(u || "").trim());
        return x.protocol === "https:" && !x.username && !x.password ? x.href : null;
      } catch {
        return null;
      }
    };
    const first = (a) => {
      for (const u of Array.isArray(a) ? a : []) {
        const w = web(u);
        if (w) return w;
      }
      return null;
    };
    const handle = [L.twitter_screen_name, info && info.twitter_handle].find((h) => typeof h === "string" && /^[A-Za-z0-9_]{1,15}$/.test(h)) || null;
    cat.links = {
      home: first(L.homepage) || first(info && info.websites),
      explorer: e.mint && e.mint !== NATIVE_SOL ? "https://solscan.io/token/" + e.mint : first(L.blockchain_site),
      x: handle ? "https://x.com/" + handle : null,
      paper: web(L.whitepaper)
    };
    const from = coin && coin.links ? P.coin + " (links)" : info ? P.info + " (websites, twitter_handle)" : null;
    if (from && (cat.links.home || cat.links.x || cat.links.paper || cat.links.explorer && !e.mint)) src.links = from;
    if (!cat.links.home && !cat.links.x && !cat.links.paper && !cat.links.explorer) why.links = "CoinGecko names no site, explorer or X page for it";
  }
  if (cat.verified !== null) src.verified = P.info;
  else why.verified = e.mint ? "no verified flag from CoinGecko" : notSolana;
  if (src.vol24 === P.token) src.vol24 += " (on-chain pools only)";
  if (e.over) {
    if (num(e.over.price) !== null) {
      cat.price = num(e.over.price);
      src.price = e.over.path;
      delete why.price;
    }
    if (num(e.over.ch24) !== null) {
      cat.ch24 = num(e.over.ch24);
      src.ch24 = e.over.path;
      delete why.ch24;
    }
  }
  let series = null, day = null;
  if (row && row.sparkline_in_7d && Array.isArray(row.sparkline_in_7d.price) && row.sparkline_in_7d.price.length > 1) {
    series = row.sparkline_in_7d.price;
    src.week = P.market + " (sparkline_in_7d)";
    if (series.length >= 25) day = series.slice(-25).filter((_, i) => i % 4 === 0);
  } else if (ok(oh) && oh.data && oh.data.attributes && Array.isArray(oh.data.attributes.ohlcv_list) && oh.data.attributes.ohlcv_list.length > 1) {
    const list = oh.data.attributes.ohlcv_list.slice().sort((a, b) => a[0] - b[0]);
    series = list.map((c) => c[4]);
    src.week = P.ohlcv + " (close of each 4 h candle)";
    const last = list.slice(-7);
    if (last.length === 7 && last.every((c, i) => !i || c[0] - last[i - 1][0] === 14400)) day = series.slice(-7);
    if (!row) {
      const o = num(list[0][1]), c = num(list[list.length - 1][4]);
      if (o && c !== null) {
        cat.ch7d = Math.round((c / o - 1) * 1e6) / 1e4;
        src.ch7d = P.ohlcv + " (last close against the open " + list.length * 4 + " h before)";
      }
    }
  }
  if (day) day = day.map(num);
  if (day && day.every((v) => v !== null && v >= 0)) {
    cat.day = day;
    src.day = src.week + " (last 24 h, every 4 h)";
  }
  cat.week = series ? KETTO.pick(series, 13) : null;
  if (!cat.week) why.week = "no week of prices from CoinGecko";
  if (row) cat.ch7d = pick("ch7d", [[row.price_change_percentage_7d_in_currency, P.market]], "CoinGecko gave no 7-day move");
  else if (cat.ch7d === null) why.ch7d = "no 7-day figure: the token has no market row and no week of candles";
  const births = [];
  if (coin && coin.genesis_date) births.push([coin.genesis_date, P.coin + " (genesis_date)"]);
  for (const p of pools) if (p.pool_created_at) births.push([p.pool_created_at, P.token + " (pool_created_at)"]);
  if (row && row.atl_date) births.push([row.atl_date, P.market + " (atl_date)"]);
  if (row && row.ath_date) births.push([row.ath_date, P.market + " (ath_date)"]);
  births.sort((a, b) => Date.parse(a[0]) - Date.parse(b[0]));
  if (births.length && isFinite(Date.parse(births[0][0]))) {
    cat.born = new Date(Date.parse(births[0][0])).toISOString();
    src.born = births[0][1];
    cat.bornIs = births[0][1].includes("genesis") ? "genesis date" : "at least this old";
  } else why.born = "no genesis date and no pool date from CoinGecko";
  const yn = (v) => v === "yes" ? true : v === "no" ? false : null;
  for (const [k, f] of [["mintAuthority", "mint_authority"], ["freezeAuthority", "freeze_authority"], ["honeypot", "is_honeypot"]]) {
    cat[k] = info ? yn(info[f]) : null;
    if (cat[k] !== null) src[k] = P.info;
    else why[k] = !e.mint ? notSolana : info ? 'CoinGecko says "' + info[f] + '"' : "no security read from CoinGecko";
  }
  if (coin && Array.isArray(coin.categories) && coin.categories.length) {
    cat.categories = coin.categories.filter(Boolean);
    src.categories = P.coin;
  } else if (info && Array.isArray(info.categories) && info.categories.length) {
    cat.categories = info.categories;
    src.categories = P.info + " (GeckoTerminal categories)";
  } else {
    cat.categories = [];
    why.categories = "CoinGecko names no categories";
  }
  if (!e.mint) why.mint = "not on Solana";
  {
    const tx = top && top.transactions && top.transactions.h24;
    for (const [k, f] of [["buys24", "buys"], ["sells24", "sells"], ["buyers24", "buyers"], ["sellers24", "sellers"]]) {
      cat[k] = tx ? num(tx[f]) : null;
      if (cat[k] !== null) src[k] = P.token + " (top pool, transactions.h24." + f + ")";
      else why[k] = !e.mint ? notSolana : "CoinGecko gives no pool trades for it";
    }
  }
  {
    const raw = coin && coin.description && coin.description.en || info && info.description || "";
    const plain = String(raw).replace(/<[^>]+>/g, "").replace(/&[a-z]+;/g, " ").replace(/\s+/g, " ").trim();
    const m = plain.match(/^(.{20,240}?[.!?])(\s|$)/), line = plain ? m ? m[1] : plain.slice(0, 200).replace(/\s+\S*$/, "") + "…" : "";
    cat.desc = line || null;
    if (line) src.desc = (coin && coin.description && coin.description.en ? P.coin : P.info) + " (description, first sentence)";
    else why.desc = "CoinGecko gives no description";
  }
  cat.pool = top && top.address ? top.address : null;
  if (cat.pool) src.pool = P.token + " (top pool)";
  else why.pool = !e.mint ? notSolana : "CoinGecko names no pool for it";
  const facts = {
    ch24: cat.ch24,
    week: series,
    born: cat.born,
    now,
    categories: cat.categories,
    rank: cat.rank,
    mintAuthority: cat.mintAuthority,
    freezeAuthority: cat.freezeAuthority,
    top10: cat.top10,
    liquidity: cat.liquidity,
    honeypot: cat.honeypot,
    sym: cat.sym,
    name: cat.name,
    id: cat.id,
    mint: cat.mint,
    src: { mintAuthority: src.mintAuthority, freezeAuthority: src.freezeAuthority, top10: src.top10, liquidity: src.liquidity, born: src.born, honeypot: src.honeypot, name: src.name, sym: src.sym }
  };
  cat.state = KETTO.state(facts);
  cat.warnings = KETTO.warnings(facts);
  if (src.mark) src.mark += " (image)";
  cat.markVia = cat.mark ? "/api/mark?u=" + encodeURIComponent(cat.mark) : null;
  const oddWhy = [];
  if (cat.state.odd) oddWhy.push(cat.state.oddWhy);
  if (cat.price !== null && cat.price <= 0) oddWhy.push("price is not above zero");
  if (cat.ch1h !== null && Math.abs(cat.ch1h) > KETTO.ODD) oddWhy.push("hourly move beyond " + KETTO.ODD + "%");
  cat.odd = oddWhy.length > 0;
  if (cat.odd) cat.oddWhy = oddWhy;
  cat.src = src;
  if (Object.keys(why).length) cat.why = why;
  cat.at = new Date(now).toISOString();
  return cat;
}
const cents = (x) => Math.round(Number(x) * 100);
const bitcoinReads = new Map();
async function bitcoinWallet(address) {
  address = address.startsWith("BC1") ? address.toLowerCase() : address;
  const path = "https://blockstream.info/api/address/" + address;
  const now = Date.now();
  let read = bitcoinReads.get(address);
  if (!read || now - read.at >= 6e4) {
    const request = fetch(path, { signal: AbortSignal.timeout(8e3), redirect: "error" }).then((r) => r.ok ? r.json() : null).catch(() => null);
    read = { at: now, request };
    bitcoinReads.set(address, read);
    if (bitcoinReads.size > 256) bitcoinReads.delete(bitcoinReads.keys().next().value);
  }
  const data = await read.request, stats = data?.chain_stats;
  if (data?.address !== address || !Number.isSafeInteger(stats?.funded_txo_sum) || !Number.isSafeInteger(stats.spent_txo_sum) || stats.funded_txo_sum < stats.spent_txo_sum) {
    bitcoinReads.delete(address);
    return { status: 502, body: { ok: false, error: "Could not read this Bitcoin address" } };
  }
  const held = (stats.funded_txo_sum - stats.spent_txo_sum) / 1e8;
  const [cat] = await buildCats([{ id: "bitcoin", network: "bitcoin" }]);
  if (!cat || !(cat.price > 0)) return { status: 502, body: { ok: false, error: "Bitcoin price unavailable" } };
  cat.held = held;
  cat.value = cents(held * cat.price) / 100;
  cat.src.held = path + " (confirmed funded minus spent, in satoshis)";
  cat.src.value = "confirmed BTC × CoinGecko price";
  const change = cat.ch24 !== null && cat.ch24 > -100 && !cat.state.odd ? cat.ch24 : null;
  return { status: 200, body: {
    ok: true,
    address,
    network: "bitcoin",
    cats: [cat],
    total: cat.value,
    ch24: change,
    dayUsd: change === null ? null : cents(cat.value * change / (100 + change)) / 100,
    ch24Covers: change === null ? 0 : 1,
    leftOut: { n: 0, usd: 0, why: [] },
    src: { total: cat.src.value, ch24: cat.src.ch24 },
    at: (new Date()).toISOString()
  } };
}
async function wallet(address, n = 24) {
  const network = NETWORKS.address(address);
  if (!network) return { status: 400, body: { ok: false, error: "Enter a public Solana, Ethereum or Bitcoin address" } };
  if (network === "bitcoin") return bitcoinWallet(address);
  const sol = network === "solana";
  const [b, p] = await Promise.all([Y.balances(address, network), soft(Y.pnl(address, network))]);
  if (!ok(b) || !b.data || !b.data.attributes) return { status: 404, body: { ok: false, error: "CoinGecko has no balances for this address" } };
  const A = b.data.attributes;
  const rows = Array.isArray(A.balances) ? A.balances : [];
  const bPath = Y.paths.balances(address, network);
  const pPath = Y.paths.pnl(address, network);
  const stats = new Map();
  const pnlOk = ok(p) && p.data && p.data.attributes;
  if (pnlOk) for (const t of p.data.attributes.token_stats || []) stats.set(t.address, t);
  const priced = rows.filter((r) => num(r.value_usd) !== null).sort((a, b2) => Number(b2.value_usd) - Number(a.value_usd));
  const unpriced = rows.length - priced.length;
  const trackable = sol ? priced : priced.filter((r) => r.token_type === "native" || r.coingecko_coin_id && COIN.test(r.coingecko_coin_id));
  const omitted = priced.length - trackable.length;
  const shown = trackable.slice(0, n);
  const smaller = trackable.slice(n);
  const entries = shown.map((r) => {
    const native = r.token_type === "native" || sol && r.address === NATIVE_SOL;
    return {
      id: r.coingecko_coin_id || (native ? sol ? "solana" : "ethereum" : null),
      network,
      mint: native || !sol ? null : r.address,
      over: { price: r.price_usd, ch24: r.h24_price_change_percentage, path: bPath }
    };
  });
  const cats = await buildCats(entries, Date.now(), true);
  if (cats.some((c) => c.error)) return { status: 502, body: { ok: false, error: "Coin data unavailable. Try again" } };
  let totalC = 0, nowC = 0, prevC = 0, oddOut = 0;
  const out = shown.map((r, i) => {
    const cat = cats[i];
    const dec = num(r.decimals);
    let held = num(r.balance);
    if (held === null && r.balance_raw && dec !== null) held = Number(r.balance_raw) / 10 ** dec;
    const vC = cents(r.value_usd);
    totalC += vC;
    cat.held = held;
    cat.value = vC / 100;
    cat.src.held = bPath + " (balance)";
    cat.src.value = bPath + " (value_usd, to the cent)";
    const native = r.token_type === "native" || sol && r.address === NATIVE_SOL;
    const st = stats.get(r.address) || (sol && native ? stats.get(NATIVE_SOL) : null);
    cat.avgBuy = cat.pnl = cat.realizedPnl = cat.multiple = null;
    cat.why = cat.why || {};
    if (!pnlOk) cat.why.avgBuy = "CoinGecko's PnL sheet did not answer";
    else if (!st && sol && native) cat.why.avgBuy = "CoinGecko's PnL sheet keeps wrapped SOL apart from native SOL, and gives none for native SOL";
    else if (!st) cat.why.avgBuy = "not on the first page of CoinGecko's PnL sheet for this wallet";
    else {
      const ab = num(st.average_buy_price_usd);
      if (ab && ab > 0) {
        cat.avgBuy = ab;
        cat.src.avgBuy = pPath + " (average_buy_price_usd)";
      } else cat.why.avgBuy = "no buys on record: received, not bought";
      cat.pnl = num(st.unrealized_pnl_usd);
      if (cat.pnl !== null) cat.src.pnl = pPath + " (unrealized_pnl_usd)";
      else cat.why.pnl = "CoinGecko gives no unrealized profit for this holding";
      cat.realizedPnl = num(st.realized_pnl_usd);
      if (cat.realizedPnl !== null) cat.src.realizedPnl = pPath + " (realized_pnl_usd)";
      if (cat.avgBuy && cat.price !== null) {
        cat.multiple = Math.round(cat.price / cat.avgBuy * 1e4) / 1e4;
        cat.src.multiple = "price ÷ avgBuy";
      }
    }
    if (!Object.keys(cat.why).length) delete cat.why;
    const ch = cat.ch24;
    if (ch !== null && !cat.state.odd && ch > -100) {
      nowC += vC;
      prevC += vC / (1 + ch / 100);
    } else if (cat.state.odd) oddOut++;
    return cat;
  });
  const smallerC = smaller.reduce((s, r) => s + cents(r.value_usd), 0);
  const listed = num(A.total_holdings);
  const beyond = listed !== null ? Math.max(0, listed - rows.length) : null;
  const reasons = [];
  if (omitted) reasons.push({ n: omitted, usd: null, why: "tokens without a CoinGecko listing" });
  if (smaller.length) reasons.push({ n: smaller.length, usd: smallerC / 100, why: "smaller than the " + shown.length + " shown" });
  if (unpriced) reasons.push({ n: unpriced, usd: null, why: "CoinGecko has no price for them" });
  if (beyond) reasons.push({ n: beyond, usd: null, why: "beyond the 100 biggest CoinGecko returns in one page" });
  const cgTotal = num(A.total_value_usd);
  return {
    status: 200,
    body: {
      ok: true,
      address,
      network,
      total: totalC / 100,
      ch24: prevC > 0 ? Math.round((nowC / prevC - 1) * 1e8) / 1e6 : null,
      dayUsd: prevC > 0 ? Math.round(nowC - prevC) / 100 : null,
      ch24Covers: totalC > 0 ? Math.round(nowC / totalC * 1e4) / 1e4 : null,
      ch24Note: "weighted by value: yesterday's value of each holding is today's ÷ (1 + its day's move); holdings without a move" + (oddOut ? " or with an odd one" : "") + " are left out of this figure only",
      cgTotal,
      cgHoldings: listed,
      leftOut: {
        n: smaller.length + omitted + unpriced + (beyond || 0),
        usd: cgTotal !== null ? Math.max(0, cents(cgTotal) - totalC) / 100 : null,
        why: reasons
      },
      cats: out,
      src: { total: "sum of the cats' value, to the cent", cgTotal: bPath + " (total_value_usd)", cgHoldings: bPath + " (total_holdings)", ch24: "the cats' value and ch24" },
      at: (new Date()).toISOString()
    }
  };
}
function rankCoins(q, list) {
  const s = String(q || "").trim().toLowerCase(), rk = (x) => Number.isFinite(x.market_cap_rank) && x.market_cap_rank > 0 ? x.market_cap_rank : Infinity;
  const tier = (x) => {
    const t = String(x.symbol || "").toLowerCase(), n = String(x.name || "").toLowerCase();
    return t === s ? 0 : n === s ? 1 : t.startsWith(s) || n.startsWith(s) ? 2 : 3;
  };
  return list.map((x, i) => ({ x, i, u: rk(x) === Infinity ? 1 : 0, t: tier(x), r: rk(x) })).sort((a, b) => a.u - b.u || a.t - b.t || a.r - b.r || a.i - b.i).map((o) => o.x);
}
function rankTokens(tokens, coinIds) {
  const out = tokens.filter((t) => !(t.id && coinIds.has(t.id))).sort((a, b) => (b.poolLiquidity || 0) - (a.poolLiquidity || 0) || (b.vol || 0) - (a.vol || 0));
  for (const t of out) {
    let w = null;
    try {
      w = KETTO.warnings({ sym: t.sym, name: t.name, id: t.id, mint: t.mint }).find((x) => x.key === "name");
    } catch (e) {
      w = null;
    }
    t.named = w ? (/^Named like (.+?),/.exec(w.text) || [])[1] || null : null;
  }
  return out;
}
function marketWeek(row) {
  const series = row?.sparkline_in_7d?.price;
  return Array.isArray(series) ? KETTO.pick(series, 13) : null;
}
const horizons = [[5, "m5"], [15, "m15"], [30, "m30"], [60, "h1"], [360, "h6"], [1440, "h24"]];
function poolTail(a) {
  if (!(num(a.base_token_price_usd) > 0)) return null;
  const age = (Date.now() - Date.parse(a.pool_created_at)) / 6e4;
  const points = [[0, 1]];
  for (const [minutes, key] of horizons) {
    if (minutes > age) break;
    const pct = num(a.price_change_percentage?.[key]);
    if (pct === null || pct <= -100) continue;
    const ratio = 100 / (100 + pct);
    if (Number.isFinite(ratio) && ratio > 0) points.unshift([minutes, ratio]);
    if (minutes >= 60 && points.length >= 3) break;
  }
  return points.length > 1 ? points : null;
}
async function search(q) {
  const [c, p] = await Promise.all([soft(Y.search(q)), soft(Y.searchPools(q))]);
  const all = ok(c) && Array.isArray(c.coins) ? rankCoins(q, c.coins) : [];
  const coins = all.slice(0, 8).map((x) => ({
    id: x.id,
    sym: (x.symbol || "").toUpperCase(),
    name: x.name,
    rank: x.market_cap_rank ?? null,
    mark: x.large || x.thumb || null,
    price: null,
    ch24: null,
    mcap: null
  }));
  let mkPath = null;
  if (coins.length) {
    const mk = await soft(Y.markets(coins.map((x) => x.id)));
    if (!mk.failed) for (const x of coins) {
      const m = mk[x.id], row = m && m.row;
      if (!row) continue;
      mkPath = mkPath || m.path;
      x.price = num(row.current_price);
      x.ch24 = num(row.price_change_percentage_24h_in_currency) ?? num(row.price_change_percentage_24h);
      x.week = marketWeek(row);
      x.mcap = num(row.market_cap) || null;
      x.rank = num(row.market_cap_rank) ?? x.rank;
    }
  }
  let tokens = [];
  if (ok(p) && Array.isArray(p.data)) {
    const inc = new Map((p.included || []).filter((x) => x.type === "token").map((x) => [x.id, x.attributes]));
    const seen = new Set();
    for (const pool of p.data) {
      const bid = pool.relationships && pool.relationships.base_token && pool.relationships.base_token.data && pool.relationships.base_token.data.id;
      if (!bid || seen.has(bid)) continue;
      seen.add(bid);
      const t = inc.get(bid) || {}, a = pool.attributes || {};
      const mint = t.address || bid.replace(/^solana_/, "");
      const mcap = num(a.market_cap_usd) || null;
      tokens.push({
        mint,
        id: t.coingecko_coin_id || null,
        sym: t.symbol || null,
        name: t.name || (a.name || "").split(" / ")[0] || null,
        mark: t.image_url && !/missing/.test(t.image_url) ? t.image_url : null,
        pool: a.address,
        poolLiquidity: num(a.reserve_in_usd),
        vol: num(a.volume_usd && a.volume_usd.h24),
        price: num(a.base_token_price_usd),
        ch24: num(a.price_change_percentage && a.price_change_percentage.h24),
        tail: poolTail(a),
        mcap,
        fdv: mcap ? null : num(a.fdv_usd) || null
      });
      if (tokens.length >= 21) break;
    }
  }
  for (const row of coins) {
    const pool = tokens.find((t) => t.id === row.id && MINT.test(t.mint));
    if (pool) {
      row.onSolana = true;
      if (!row.week) row.tail = pool.tail;
    }
  }
  tokens = rankTokens(tokens, new Set(all.map((x) => x.id)));
  return {
    ok: true,
    q,
    coins,
    tokens: tokens.slice(0, 5),
    more: { coins: Math.max(0, all.length - 8), tokens: Math.max(0, tokens.length - 5) },
    src: { coins: Y.paths.search(q) + " (ranked: exact ticker, exact name, begins with, contains; then market-cap rank)", tokens: Y.paths.searchPools(q) + " (base token of each pool, by liquidity; its price, day and market cap in that pool)", figures: mkPath ? mkPath + " (each coin's price, day, market cap, rank and seven-day history)" : null },
    why: Object.assign({}, ok(c) ? {} : { coins: "coin search did not answer" }, ok(p) ? {} : { tokens: "pool search did not answer" }, coins.length && !mkPath ? { figures: "the markets call did not answer: the coins are shown without their figures" } : {}),
    at: (new Date()).toISOString()
  };
}
const DAY = 864e5, SIGMA_MIN = 13;
const r4 = (v) => Math.round(v * 1e4) / 1e4;
function sigmaOf(closes) {
  const moves = [], dated = [], dayOf = (t) => new Date(t).toISOString().slice(0, 10);
  for (let i = 1; i < closes.length; i++) {
    const [t0, p0] = closes[i - 1], [t1, p1] = closes[i], span = Math.round((t1 - t0) / DAY);
    if (Math.abs(t1 - t0 - DAY) > 36e5 || !(p0 > 0) || !(p1 > 0)) {
      for (let k2 = 0; k2 < Math.max(1, span); k2++) dated.push([dayOf(t0 + k2 * DAY), null]);
      continue;
    }
    moves.push((p1 / p0 - 1) * 100);
    dated.push([dayOf(t0), r4(moves[moves.length - 1])]);
  }
  let k = dated.length, seen = 0;
  while (k > 0 && seen < 30) {
    k--;
    if (dated[k][1] !== null) seen++;
  }
  const window = dated.slice(k), m = moves.slice(-30), n = m.length;
  if (n < SIGMA_MIN) return { sigma: null, n, moves: window };
  const mean = m.reduce((s, v) => s + v, 0) / n, sd = Math.sqrt(m.reduce((s, v) => s + (v - mean) * (v - mean), 0) / (n - 1));
  return { sigma: r4(sd), n, moves: window, from: closes[0][0], to: closes[closes.length - 1][0] };
}
async function days(ids, mints, now = Date.now()) {
  const out = {};
  const mk = ids.length ? await soft(Y.markets(ids)) : {};
  const one = async (id, mint) => {
    const src = {}, why = {}, P = { daily: id && Y.paths.daily(id), candles: mint && Y.paths.candles(mint, "day", 1, 31), coin: id && Y.paths.coin(id) };
    let closes = [], coin = null, tok = null;
    if (id) {
      const [d, c] = await Promise.all([soft(Y.daily(id)), soft(Y.coin(id))]);
      if (ok(c)) coin = c;
      if (ok(d) && Array.isArray(d.prices)) closes = d.prices.filter((p) => Array.isArray(p) && p[0] % DAY === 0 && num(p[1]) !== null).map((p) => [p[0], num(p[1])]);
      else why.sigma30 = d && d.missing ? "CoinGecko knows no coin by this id" : "CoinGecko's daily chart did not answer";
      const m = coin && coin.platforms && coin.platforms.solana;
      if (m && MINT.test(m)) mint = m;
    } else {
      const d = await soft(Y.dayCandles(mint));
      const L = ok(d) && d.data && d.data.attributes && Array.isArray(d.data.attributes.ohlcv_list) ? d.data.attributes.ohlcv_list : null;
      if (L) closes = L.filter((c) => Array.isArray(c) && num(c[4]) !== null && c[0] * 1e3 + DAY <= now).map((c) => [c[0] * 1e3 + DAY, num(c[4])]).sort((a, b) => a[0] - b[0]);
      else why.sigma30 = d && d.missing ? "CoinGecko has no day candles for this token" : "CoinGecko's day candles did not answer";
    }
    if (mint) {
      const t = await soft(Y.token(mint));
      if (ok(t)) tok = t;
    }
    const S = sigmaOf(closes);
    const res = { id: id || null, mint: mint || null, sigma30: S.sigma, n: S.n, ath: null, athDate: null, ageDays: null, ageIs: null };
    if (S.sigma !== null) src.sigma30 = (id ? P.daily + " (prices at each UTC midnight" : P.candles + " (close of each whole day") + ", standard deviation of the " + S.n + " daily % moves)";
    else if (!why.sigma30) why.sigma30 = "only " + S.n + " whole daily moves in CoinGecko's last thirty days: too few for a month's σ (it needs " + SIGMA_MIN + ")";
    res.moves = S.moves && S.moves.length ? S.moves : null;
    if (res.moves) {
      src.moves = (id ? P.daily : P.candles) + " (each UTC day, close to close, %)";
      const gaps = res.moves.filter((x) => x[1] === null).length;
      if (gaps) why.moves = "CoinGecko gave no close for " + gaps + (gaps === 1 ? " day" : " days") + " of the window: " + (gaps === 1 ? "its move is" : "their moves are") + " null";
    } else why.moves = why.sigma30 || "CoinGecko gave no daily closes for it";
    const row = id && mk && mk[id] && mk[id].row;
    if (row && num(row.ath) !== null && row.ath_date) {
      res.ath = num(row.ath);
      res.athDate = new Date(Date.parse(row.ath_date)).toISOString();
      src.ath = src.athDate = mk[id].path + " (ath, ath_date)";
    } else why.ath = why.athDate = id ? "CoinGecko gave no all-time high for this coin" : "CoinGecko keeps no all-time high for a token it knows only on chain";
    const seen = [];
    if (coin && coin.genesis_date) seen.push([coin.genesis_date, P.coin + " (genesis_date)", "genesis date"]);
    if (tok) {
      for (const p of (tok.included || []).filter((x) => x.type === "pool")) if (p.attributes && p.attributes.pool_created_at) seen.push([p.attributes.pool_created_at, Y.paths.token(mint) + " (pool_created_at)", "its oldest pool"]);
    }
    if (closes.length) seen.push([new Date(closes[0][0] - (id ? 0 : DAY)).toISOString(), (id ? P.daily : P.candles) + " (the first day of its month)", "at least this old"]);
    if (row && row.atl_date) seen.push([row.atl_date, mk[id].path + " (atl_date)", "at least this old"]);
    if (row && row.ath_date) seen.push([row.ath_date, mk[id].path + " (ath_date)", "at least this old"]);
    const valid = seen.filter((s) => isFinite(Date.parse(s[0]))).sort((a, b) => Date.parse(a[0]) - Date.parse(b[0]));
    if (valid.length) {
      res.ageDays = Math.round((now - Date.parse(valid[0][0])) / DAY * 100) / 100;
      res.ageIs = valid[0][2];
      src.ageDays = valid[0][1];
    } else why.ageDays = "CoinGecko shows no day this coin was born or first traded";
    res.src = src;
    if (Object.keys(why).length) res.why = why;
    return res;
  };
  await Promise.all([...ids.map(async (id) => {
    out[id] = await one(id, null);
  }), ...mints.map(async (m) => {
    out[m] = await one(null, m);
  })]);
  return out;
}
const POOL_PAGE = "https://www.geckoterminal.com/solana/pools/";
const imageVia = (u) => {
  try {
    const x = new URL(u);
    return x.protocol === "https:" && MARK_HOSTS.has(x.hostname) ? "/api/mark?u=" + encodeURIComponent(x.href) : null;
  } catch {
    return null;
  }
};
async function venuesOf(id, mint) {
  const src = {}, why = {};
  let venues = [], pools = [];
  if (id) {
    const [t, ex, c] = await Promise.all([soft(Y.tickers(id)), soft(Y.exchanges()), mint ? null : soft(Y.coin(id))]);
    if (!mint && ok(c)) {
      const m = c.platforms && c.platforms.solana;
      if (m && MINT.test(m)) mint = m;
    }
    if (!mint && id === "solana") mint = WSOL;
    if (ok(t) && Array.isArray(t.tickers)) {
      const trust = new Map((Array.isArray(ex) ? ex : []).map((x) => [x.id, num(x.trust_score_rank)]));
      const best = new Map();
      for (const k of t.tickers) {
        if (!k || !k.market || !k.market.identifier || k.is_stale || k.is_anomaly) continue;
        const b = String(k.base || ""), q = String(k.target || "");
        if (!b || !q || b.length > 12 || q.length > 12) continue;
        const price = num(k.converted_last && k.converted_last.usd), vol = num(k.converted_volume && k.converted_volume.usd);
        if (price === null || !(price > 0)) continue;
        const logo = typeof k.market.logo === "string" ? k.market.logo : null, r = trust.get(k.market.identifier);
        const row = { name: String(k.market.name || k.market.identifier), logo: logo && imageVia(logo) ? logo : null, logoVia: logo ? imageVia(logo) : null, pair: b + "/" + q, price, vol24: vol, trust: null, rank: r ?? null };
        const was = best.get(k.market.identifier);
        if (!was || (row.vol24 || 0) > (was.vol24 || 0)) best.set(k.market.identifier, row);
      }
      venues = [...best.values()].sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || (b.vol24 || 0) - (a.vol24 || 0)).slice(0, 6);
      if (venues.length) src.venues = Y.paths.tickers(id) + " (one pair an exchange, its largest by volume; price and volume as CoinGecko converts them to dollars)" + (trust.size ? " · order: " + Y.paths.exchanges() + " (trust_score_rank)" : " · order: the day's volume (CoinGecko's exchange ranking did not answer)");
      else why.venues = "CoinGecko lists no fresh exchange ticker for this coin";
    } else why.venues = t && t.missing ? "CoinGecko knows no coin by this id" : "CoinGecko's tickers did not answer";
  } else why.venues = "CoinGecko does not list this token as a coin, so it names no exchanges for it";
  if (mint) {
    const p = await soft(Y.pools(mint));
    if (ok(p) && Array.isArray(p.data)) {
      const dex = new Map((p.included || []).filter((x) => x && x.type === "dex").map((x) => [x.id, x.attributes && x.attributes.name]));
      for (const x of p.data) {
        const a = x && x.attributes || {}, rel = x && x.relationships || {}, d = rel.dex && rel.dex.data && rel.dex.data.id;
        const isBase = !!(rel.base_token && rel.base_token.data && rel.base_token.data.id === "solana_" + mint);
        const row = {
          dex: dex.get(d) || d || null,
          pair: typeof a.name === "string" ? a.name : null,
          price: num(isBase ? a.base_token_price_usd : a.quote_token_price_usd),
          liquidity: num(a.reserve_in_usd),
          vol24: num(a.volume_usd && a.volume_usd.h24),
          address: a.address || null,
          url: null
        };
        if (!isBase || !row.address || !MINT.test(row.address) || !row.pair || row.liquidity === null || row.price === null) continue;
        row.url = POOL_PAGE + row.address;
        pools.push(row);
        if (pools.length >= 5) break;
      }
      if (pools.length) src.pools = Y.paths.pools(mint) + " (the pools that price this token, in CoinGecko's own order: by liquidity and the day's volume; on-chain data by GeckoTerminal)";
      else why.pools = "CoinGecko shows no Solana pool for it";
    } else why.pools = p && p.missing ? "CoinGecko shows no Solana pool for it" : "CoinGecko's pools did not answer";
  } else why.pools = "not a Solana token, so there are no pools to show";
  return { ok: true, id: id || null, mint: mint || null, venues, pools, src, why, at: (new Date()).toISOString() };
}
const plainText = (s, n) => {
  const t = String(s || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, "") + "…" : t;
};
async function insightsOf(id) {
  const d = await soft(Y.insights(id)), src = {}, why = {};
  let items = [];
  if (Array.isArray(d)) {
    items = d.filter((x) => x && x.title && isFinite(Date.parse(x.posted_at || "")) && (!Array.isArray(x.related_coin_ids) || x.related_coin_ids.includes(id))).map((x) => ({ title: plainText(x.title, 160), text: plainText(x.description, 600), at: new Date(Date.parse(x.posted_at)).toISOString() })).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 5);
    if (items.length) src.items = Y.paths.insights(id) + " (CoinGecko's AI Coin Insights: title, description, posted_at)";
    else why.items = "CoinGecko has written no insight about this coin lately";
  } else why.items = d && d.missing ? "CoinGecko knows no coin by this id" : "CoinGecko's insights did not answer";
  return { ok: true, id, items, src, why, at: (new Date()).toISOString() };
}
const TREASURY = new Set(["bitcoin", "ethereum", "solana"]);
async function treasuryOf(id) {
  const src = {}, why = {}, at = (new Date()).toISOString();
  if (!TREASURY.has(id)) return { ok: true, id, total: null, companies: [], src, why: { companies: "CoinGecko keeps a list of company treasuries for bitcoin, ethereum and solana only" }, at };
  const d = await soft(Y.treasury(id));
  if (!ok(d) || !Array.isArray(d.companies)) return { ok: true, id, total: null, companies: [], src, why: { companies: "CoinGecko's list of company treasuries did not answer" }, at };
  const all = d.companies.filter((c) => c && c.name && num(c.total_holdings) > 0).map((c) => ({
    name: plainText(c.name, 60),
    symbol: plainText(String(c.symbol || "").split(".")[0], 12) || null,
    country: /^[A-Z]{2}$/.test(String(c.country || "")) ? c.country : null,
    held: num(c.total_holdings),
    share: num(c.percentage_of_total_supply),
    paid: num(c.total_entry_value_usd) > 0 ? num(c.total_entry_value_usd) : null,
    now: num(c.total_current_value_usd)
  })).sort((a, b) => b.held - a.held);
  if (!all.length) return { ok: true, id, total: null, companies: [], src, why: { companies: "CoinGecko lists no company holding this coin" }, at };
  src.companies = Y.paths.treasury(id) + " (companies: name, symbol, country, total_holdings, percentage_of_total_supply, total_entry_value_usd, total_current_value_usd; the largest holders first)";
  src.total = Y.paths.treasury(id) + " (total_holdings, total_value_usd, market_cap_dominance)";
  return { ok: true, id, total: { held: num(d.total_holdings), usd: num(d.total_value_usd), share: num(d.market_cap_dominance), n: all.length }, companies: all.slice(0, 13), src, why, at };
}
const PERP_PAGES = 2;
async function perpsOf(id) {
  const src = {}, why = {}, at = (new Date()).toISOString();
  const pages = await Promise.all(Array.from({ length: PERP_PAGES }, (_, i) => soft(Y.derivatives(i + 1))));
  if (!pages.some((p) => Array.isArray(p))) return { ok: true, id, total: null, venues: [], src, why: { venues: "CoinGecko's derivatives list did not answer" }, at };
  const best = new Map();
  for (const p of pages) for (const t of Array.isArray(p) ? p : []) {
    if (!t || t.coin_id !== id || t.contract_type !== "perpetual" || !t.market || !t.symbol) continue;
    const oi = num(t.open_interest), row = { venue: plainText(String(t.market).replace(/\s*\((futures|derivatives|perpetuals?|swap)\)\s*$/i, ""), 40), symbol: plainText(t.symbol, 24), funding: num(t.funding_rate), open: oi, vol24: num(t.volume_24h), price: num(t.price), basis: num(t.basis), spread: num(t.spread) };
    if (!(oi > 0)) continue;
    const was = best.get(row.venue);
    if (!was || oi > was.open) best.set(row.venue, row);
  }
  const venues = [...best.values()].sort((a, b) => b.open - a.open);
  if (!venues.length) return { ok: true, id, total: null, venues: [], src, why: { venues: "CoinGecko lists no perpetual on this coin among its first " + PERP_PAGES * 250 }, at };
  src.venues = Y.paths.derivatives(1) + " … page " + PERP_PAGES + " (coin_id, contract_type perpetual: market, symbol, funding_rate in percent, open_interest and volume_24h in dollars; one line a venue, its deepest contract; the most open first)";
  return { ok: true, id, total: { open: venues.reduce((a, v) => a + v.open, 0), vol24: venues.reduce((a, v) => a + (v.vol24 || 0), 0), n: venues.length }, venues: venues.slice(0, 8), src, why, at };
}
async function newsOf(id) {
  const d = await soft(Y.news(id)), src = {}, why = {}, at = (new Date()).toISOString();
  let items = [];
  if (Array.isArray(d)) {
    items = d.filter((x) => x && x.title && /^https:\/\/[^\s"'<>]+$/.test(String(x.url || "")) && isFinite(Date.parse(x.posted_at || "")) && Array.isArray(x.related_coin_ids) && x.related_coin_ids.includes(id)).map((x) => ({ title: plainText(x.title, 160), url: String(x.url), source: plainText(x.source_name || x.author, 40) || null, at: new Date(Date.parse(x.posted_at)).toISOString() })).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 8);
    if (items.length) src.items = Y.paths.news(id) + " (CoinGecko's news: title, url, source_name, posted_at, related_coin_ids)";
    else why.items = "CoinGecko has no recent news about this coin";
  } else why.items = d && d.missing ? "CoinGecko knows no coin by this id" : "CoinGecko's news did not answer";
  return { ok: true, id, items, src, why, at };
}
const THIN = 1e4;
async function highlights(includeTop = true) {
  const [g, t, m, s, leaders] = await Promise.all([soft(Y.global()), soft(Y.trending()), soft(Y.movers()), soft(Y.solTrending()), includeTop ? soft(Y.top()) : null]);
  const src = {}, why = {};
  let global = null;
  if (ok(g) && g.data) {
    const d = g.data;
    global = {
      mcap: num(d.total_market_cap && d.total_market_cap.usd),
      mcapCh24: num(d.market_cap_change_percentage_24h_usd),
      vol24: num(d.total_volume && d.total_volume.usd),
      btcDom: num(d.market_cap_percentage && d.market_cap_percentage.btc),
      coins: num(d.active_cryptocurrencies)
    };
    src.global = Y.paths.global() + " (total_market_cap.usd, market_cap_change_percentage_24h_usd, total_volume.usd, market_cap_percentage.btc, active_cryptocurrencies)";
  } else why.global = "CoinGecko's global figures did not answer";
  const coinRow = (id, sym, name, rank, mark2) => ({ id, sym: String(sym || "").toUpperCase(), name: name || null, rank: num(rank), mark: mark2 || null, price: null, ch24: null, mcap: null });
  const top = Array.isArray(leaders) ? leaders.filter((r) => r && r.id && COIN.test(r.id)).slice(0, 100).map((r) => ({
    ...coinRow(r.id, r.symbol, r.name, r.market_cap_rank, r.image),
    price: num(r.current_price),
    mcap: num(r.market_cap),
    ch24: num(r.price_change_percentage_24h), week: marketWeek(r)
  })) : [];
  if (top.length) src.top = Y.paths.top();
  else if (includeTop) why.top = "Market rankings unavailable";
  let trending = [], gainers = [], losers = [];
  if (ok(t) && Array.isArray(t.coins)) {
    trending = t.coins.map((c) => c && c.item).filter((i) => i && i.id && COIN.test(i.id)).slice(0, 10).map((i) => {
      const r = coinRow(i.id, i.symbol, i.name, i.market_cap_rank, i.large || i.small || i.thumb), d = i.data || {};
      r.price = num(d.price);
      r.ch24 = num(d.price_change_percentage_24h && d.price_change_percentage_24h.usd);
      return r;
    });
    if (trending.length) src.trending = Y.paths.trending() + " (coins, in CoinGecko's own order; data.price, data.price_change_percentage_24h.usd)";
  }
  if (!trending.length) why.trending = "CoinGecko's trending searches did not answer";
  if (ok(m) && (Array.isArray(m.top_gainers) || Array.isArray(m.top_losers))) {
    const mv = (list) => (Array.isArray(list) ? list : []).filter((x) => x && x.id && COIN.test(x.id)).slice(0, 10).map((x) => {
      const r = coinRow(x.id, x.symbol, x.name, x.market_cap_rank, x.image);
      r.price = num(x.usd);
      r.ch24 = num(x.usd_24h_change);
      return r;
    });
    gainers = mv(m.top_gainers);
    losers = mv(m.top_losers);
    if (gainers.length || losers.length) src.gainers = src.losers = Y.paths.movers() + " (top_gainers, top_losers: usd, usd_24h_change)";
  }
  if (!gainers.length) why.gainers = "CoinGecko's top gainers did not answer";
  if (!losers.length) why.losers = "CoinGecko's top losers did not answer";
  let solana = [];
  if (ok(s) && Array.isArray(s.data)) {
    const inc = new Map((s.included || []).filter((x) => x && x.type === "token").map((x) => [x.id, x.attributes])), seen = new Set();
    for (const pool of s.data) {
      const bid = pool && pool.relationships && pool.relationships.base_token && pool.relationships.base_token.data && pool.relationships.base_token.data.id;
      if (!bid || seen.has(bid)) continue;
      seen.add(bid);
      const tk = inc.get(bid) || {}, a = pool.attributes || {}, mint = tk.address || bid.replace(/^solana_/, "");
      const liq = num(a.reserve_in_usd), mcap = num(a.market_cap_usd) || null;
      if (!MINT.test(mint) || mint === WSOL || liq === null || liq < THIN) continue;
      solana.push({
        mint,
        id: tk.coingecko_coin_id || null,
        sym: tk.symbol || null,
        name: tk.name || (a.name || "").split(" / ")[0] || null,
        mark: tk.image_url && !/missing/.test(tk.image_url) ? tk.image_url : null,
        pool: a.address || null,
        poolLiquidity: liq,
        vol: num(a.volume_usd && a.volume_usd.h24),
        price: num(a.base_token_price_usd),
        ch24: num(a.price_change_percentage && a.price_change_percentage.h24),
        tail: poolTail(a),
        mcap,
        fdv: mcap ? null : num(a.fdv_usd) || null
      });
      if (solana.length >= 10) break;
    }
    for (const r of solana) {
      let w = null;
      try {
        w = KETTO.warnings({ sym: r.sym, name: r.name, id: r.id, mint: r.mint }).find((x) => x.key === "name");
      } catch (e) {
        w = null;
      }
      r.named = w ? (/^Named like (.+?),/.exec(w.text) || [])[1] || null : null;
    }
    if (solana.length) src.solana = Y.paths.solTrending() + " (the base token of each trending pool, in CoinGecko's own order; a pool under $" + THIN.toLocaleString("en-US") + " left out; on-chain data by GeckoTerminal)";
  }
  if (!solana.length) why.solana = "CoinGecko's trending pools on Solana did not answer";
  const listed = [...trending, ...gainers, ...losers];
  const pools = includeTop ? solana.filter(r => r.id && COIN.test(r.id)) : [];
  const ids = [...new Set([...listed, ...pools].map(r => r.id))];
  if (ids.length) {
    const mk = await soft(Y.markets(ids));
    if (!mk.failed) {
      let path = null;
      for (const r of pools) {
        const row = mk[r.id]?.row;
        if (row?.sparkline_in_7d?.price?.length >= 160) r.week = marketWeek(row);
        if (r.week) delete r.tail;
      }
      for (const r of listed) {
        const k = mk[r.id], row = k && k.row;
        if (!row) continue;
        path = path || k.path;
        const p0 = num(row.current_price), c0 = num(row.price_change_percentage_24h_in_currency) ?? num(row.price_change_percentage_24h);
        if (p0 !== null) r.price = p0;
        if (c0 !== null) {
          r.ch24 = c0;
          r.dayFrom = "markets";
        }
        r.week = marketWeek(row);
        r.mcap = num(row.market_cap) || null;
        if (r.rank === null) r.rank = num(row.market_cap_rank);
        if (!r.mark && row.image) r.mark = row.image;
      }
      if (path) src.figures = path + " (each listed coin's price, day, market cap, rank and seven-day history)";
    }
  }
  {
    const said = new Map();
    for (const r of [...gainers, ...losers]) if (r.ch24 !== null && !said.has(r.id)) said.set(r.id, r.ch24);
    for (const r of trending) {
      if (r.dayFrom !== "markets") {
        if (said.has(r.id)) r.ch24 = said.get(r.id);
        else if (r.ch24 === 0) r.ch24 = null;
      }
    }
    for (const r of [...trending, ...gainers, ...losers]) delete r.dayFrom;
  }
  return { ok: true, global, top, trending, gainers, losers, solana, src, why, at: (new Date()).toISOString() };
}
const PEGGED = /^(usdc|usdt|usds|usd1|usde|pyusd|fdusd|dai|eurc|usdg)$/i;
async function strayOf(have, met) {
  const H = await highlights(false), L = Array.isArray(H.solana) ? H.solana : [], mine = new Set(have || []), seen = new Set(met || []), at = (new Date()).toISOString();
  const free = L.map((r, i) => ({ r, i })).filter(({ r }) => !mine.has(r.mint) && !(r.id && mine.has(r.id)) && !PEGGED.test(r.sym || ""));
  const pick = free.find(({ r }) => !seen.has(r.mint) && !(r.id && seen.has(r.id))) || null;
  if (!pick) return {
    ok: true,
    stray: null,
    src: {},
    at,
    why: { stray: !L.length ? H.why && H.why.solana || "CoinGecko's trending pools on Solana did not answer" : free.length ? "every token trending on Solana has already called today" : "every token trending on Solana is already in this list" }
  };
  return {
    ok: true,
    stray: Object.assign({}, pick.r, { place: pick.i + 1, of: L.length }),
    says: "Trending on Solana right now. Trending is not safe: read its papers.",
    src: { stray: H.src && H.src.solana || "" },
    why: {},
    at
  };
}
function thin(points, n) {
  if (points.length <= n) return points;
  let lo = 0, hi = 0;
  for (let i = 1; i < points.length; i++) {
    if (points[i][1] < points[lo][1]) lo = i;
    if (points[i][1] > points[hi][1]) hi = i;
  }
  const keep = new Set([lo, hi]);
  for (let k = 0; k < n; k++) keep.add(Math.round(k * (points.length - 1) / (n - 1)));
  return [...keep].sort((a, b) => a - b).map((i) => points[i]);
}
const MARK_HOSTS = new Set(["coin-images.coingecko.com", "assets.coingecko.com", "assets.geckoterminal.com"]);
const markMemo = new Map();
const fetchingMarks = new Map();
async function mark(u) {
  if (fetchingMarks.has(u)) return fetchingMarks.get(u);
  const result = fetchMark(u).finally(() => fetchingMarks.delete(u));
  fetchingMarks.set(u, result);
  return result;
}
async function fetchMark(u) {
  let url;
  try {
    url = new URL(u);
  } catch {
    return { status: 400, json: { ok: false, error: "not a URL" } };
  }
  if (url.protocol !== "https:" || !MARK_HOSTS.has(url.hostname) || url.username || url.password || url.port) {
    return { status: 403, json: { ok: false, error: "only CoinGecko's own image hosts" } };
  }
  const k = url.href;
  const m = markMemo.get(k);
  if (m && Date.now() - m.at < 36e5) return m;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8e3);
  try {
    const r = await fetch(k, { signal: ctl.signal, redirect: "error" });
    const type = r.headers.get("content-type") || "";
    if (r.status !== 200 || !/^image\//.test(type)) return { status: 502, json: { ok: false, error: "the image host did not send an image" } };
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 2e6) return { status: 502, json: { ok: false, error: "image too large" } };
    const out = { status: 200, type, buf, at: Date.now() };
    markMemo.set(k, out);
    if (markMemo.size > 400) markMemo.delete(markMemo.keys().next().value);
    return out;
  } catch {
    return { status: 502, json: { ok: false, error: "the image host did not answer" } };
  } finally {
    clearTimeout(timer);
  }
}
function send(res, status, text) {
  res.writeHead(status, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
  res.end(text);
}
function json(res, status, body, keep) {
  let s = JSON.stringify(body);
  if (KEY && s.includes(KEY) || process.env.PRIVY_APP_SECRET && s.includes(process.env.PRIVY_APP_SECRET)) {
    status = 500;
    s = JSON.stringify({ ok: false, error: "answer withheld" });
    keep = null;
  }
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": status === 200 && keep ? keep : "no-store", "x-content-type-options": "nosniff" });
  res.end(s);
}
const edge = (seconds, refresh) => "public, max-age=0, s-maxage=" + seconds + ", stale-while-revalidate=" + refresh;
const starter = (ids) => ids.length === 3 && ["bitcoin", "ethereum", "solana"].every((id) => ids.includes(id));
export async function handler(req, res) {
  const url = new URL(req.url, "http://folio.local");
  const q = url.searchParams;
  if (url.pathname === "/api/account" || url.pathname === "/api/game") {
    if (!process.env.PRIVY_APP_ID || !process.env.PRIVY_APP_SECRET) return json(res, 503, { active: false });
    try {
      const { account } = await import("./identity/cloud.mjs");
      const response = await account(req, url);
      return json(res, response.status, response.body, url.pathname === "/api/account" ? edge(20, 30) : null);
    } catch {
      return json(res, 503, { error: "unavailable" });
    }
  }
  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "GET only");
  try {
    switch (url.pathname) {
      case "/api/health": {
        let plan = null, rpm = null, why;
        try {
          const k = await Y.key();
          plan = k.plan ?? null;
          rpm = k.rate_limit_request_per_minute ?? null;
        } catch (e) {
          why = e.message;
        }
        return json(res, 200, { ok: plan !== null, plan, rpm, why, counters: Y.stats(), stream: NAGARE.stats(), at: (new Date()).toISOString() });
      }
      case "/api/stream":
        return NAGARE.serve(req, res, q);
      case "/api/chart": {
        const SPANS = {
          "1h": { days: 1, cut: 36e5, kind: "chartShort", tf: ["minute", 5, 12] },
          "1d": { days: 1, kind: "chartShort", tf: ["minute", 15, 96] },
          "1w": { days: 7, kind: "chartMid", tf: ["hour", 1, 168] },
          "1m": { days: 30, kind: "chartLong", tf: ["hour", 4, 180] },
          "1y": { days: 365, kind: "chartLong", tf: ["day", 1, 365] },
          /* ALL: the coin's whole life as CoinGecko has it (a day a point, back to 2013 for the oldest coins; a token known only on chain: the
             thousand days of candles the API hands over in one call). Thinned to a phone's width, its low and its high kept (thin(), above). */
          all: { days: "max", kind: "life", tf: ["day", 1, 1e3], thin: 377 }
        };
        const span = SPANS[q.get("span") || "1d"] ? q.get("span") || "1d" : null, S = span && SPANS[span];
        const mint = q.get("mint"), id = q.get("id");
        if (!S || (mint ? !MINT.test(mint) : !(id && COIN.test(id)))) return json(res, 400, { ok: false, error: "give ?id= (a coin id) or ?mint= (a Solana mint), and ?span= 1h, 1d, 1w, 1m, 1y or all" });
        let points = [], low = null, high = null, src;
        if (!mint) {
          const r = await Y.chart(id, S.days, S.kind);
          src = Y.paths.chart(id, S.days);
          const now = Date.now();
          points = (r && Array.isArray(r.prices) ? r.prices : []).filter((p) => Array.isArray(p) && num(p[1]) !== null && (!S.cut || p[0] >= now - S.cut)).map((p) => [p[0], num(p[1])]);
          for (const p of points) {
            if (low === null || p[1] < low) low = p[1];
            if (high === null || p[1] > high) high = p[1];
          }
        } else {
          const [tf, agg, limit] = S.tf, r = await Y.candles(mint, tf, agg, limit, S.kind);
          src = Y.paths.candles(mint, tf, agg, limit);
          const L = r && r.data && r.data.attributes && Array.isArray(r.data.attributes.ohlcv_list) ? r.data.attributes.ohlcv_list.slice().reverse() : [];
          points = L.filter((c) => num(c[4]) !== null).map((c) => [c[0] * 1e3, num(c[4])]);
          for (const c of L) {
            const l = num(c[3]), h = num(c[2]);
            if (l !== null && (low === null || l < low)) low = l;
            if (h !== null && (high === null || h > high)) high = h;
          }
        }
        if (S.thin && points.length > S.thin) {
          const n = points.length;
          points = thin(points, S.thin);
          src += " (" + points.length + " of its " + n + " points: evenly spaced, with the first, the last, the lowest and the highest)";
        }
        return json(
          res,
          200,
          { ok: true, id: id || null, mint: mint || null, span, points, low, high, src, at: (new Date()).toISOString(), why: points.length ? void 0 : "CoinGecko gave no points for this span" },
          points.length && !(mint && id) ? edge(30, 60) : null
        );
      }
      case "/api/cat": {
        const mint = q.get("mint"), id = q.get("id");
        if (mint ? !MINT.test(mint) : !(id && COIN.test(id))) return json(res, 400, { ok: false, error: "give ?mint= (a Solana mint) or ?id= (a CoinGecko coin id)" });
        const [cat] = await buildCats([mint ? { mint } : { id }]);
        return json(res, cat.error ? 404 : 200, cat.error ? { ok: false, ...cat } : { ok: true, cat });
      }
      case "/api/list": {
        const ids = [...new Set((q.get("ids") || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean))];
        if (!ids.length || ids.length > 50 || !ids.every((s) => COIN.test(s))) return json(res, 400, { ok: false, error: "give ?ids= with 1 to 50 CoinGecko coin ids" });
        const cats = await buildCats(ids.map((id) => ({ id })), Date.now(), true);
        const shared = starter(ids) && cats.length === ids.length && cats.every((c) => !c.error && c.price > 0);
        return json(res, 200, { ok: true, cats, at: (new Date()).toISOString() }, shared ? edge(10, 15) : null);
      }
      case "/api/ens": {
        const name = q.get("name");
        if (!NETWORKS.ens(name)) return json(res, 400, { ok: false, error: "Check the ENS name." });
        const { resolveName } = await import("./identity/ens.mjs");
        const { status, body } = await resolveName(name);
        return json(res, status, body);
      }
      case "/api/wallet": {
        const a = q.get("address");
        const n = Math.max(1, Math.min(50, Number(q.get("n")) || 24));
        const r = await wallet(a, n);
        return json(res, r.status, r.body);
      }
      case "/api/days": {
        const list = (k) => [...new Set((q.get(k) || "").split(",").map((s) => s.trim()).filter(Boolean))];
        const ids = list("ids").map((s) => s.toLowerCase()), mints = list("mints"), DAYID = /^[a-z0-9][a-z0-9._-]{0,79}$/;
        if (!ids.length && !mints.length || ids.length + mints.length > 50 || !ids.every((s) => DAYID.test(s)) || !mints.every((s) => MINT.test(s))) return json(res, 400, { ok: false, error: "give ?ids= (CoinGecko coin ids) and/or ?mints= (Solana mints), 1 to 50 in all" });
        const history = await days(ids, mints);
        const shared = !mints.length && starter(ids) && ids.every((id) => history[id]?.moves?.length);
        return json(res, 200, { ok: true, days: history, sigmaMin: SIGMA_MIN, at: (new Date()).toISOString() }, shared ? edge(300, 600) : null);
      }
      case "/api/search": {
        const s = (q.get("q") || "").trim();
        if (!s || s.length > 60) return json(res, 400, { ok: false, error: "give ?q= (1 to 60 letters)" });
        return json(res, 200, await search(s));
      }
      case "/api/markets": {
        const mint = q.get("mint"), id = q.get("id");
        if (mint ? !MINT.test(mint) : !(id && COIN.test(id))) return json(res, 400, { ok: false, error: "give ?id= (a CoinGecko coin id) or ?mint= (a Solana mint)" });
        return json(res, 200, await venuesOf(mint ? null : id, mint || null));
      }
      case "/api/insights": {
        const id = q.get("id");
        if (!(id && COIN.test(id))) return json(res, 400, { ok: false, error: "give ?id= (a CoinGecko coin id)" });
        return json(res, 200, await insightsOf(id));
      }
      case "/api/treasury":
      case "/api/perps":
      case "/api/news": {
        const id = q.get("id");
        if (!(id && COIN.test(id))) return json(res, 400, { ok: false, error: "give ?id= (a CoinGecko coin id)" });
        const a = await (url.pathname === "/api/treasury" ? treasuryOf(id) : url.pathname === "/api/perps" ? perpsOf(id) : newsOf(id));
        const whole = url.pathname === "/api/news" ? Array.isArray(a.items) && a.items.length > 0 : !!a.total;
        const keep = url.pathname === "/api/treasury" ? "public, max-age=0, s-maxage=900, stale-while-revalidate=3600" : url.pathname === "/api/perps" ? "public, max-age=0, s-maxage=120, stale-while-revalidate=480" : "public, max-age=0, s-maxage=300, stale-while-revalidate=900";
        return json(res, 200, a, whole ? keep : null);
      }
      case "/api/highlights": {
        const data = await highlights();
        const complete = data.top.length === 100 && !Object.keys(data.why).length;
        return json(res, 200, data, complete ? edge(30, 90) : null);
      }
      case "/api/stray": {
        const list = (k) => (q.get(k) || "").split(",").map((v) => v.trim()).filter((v) => MINT.test(v) || COIN.test(v)).slice(0, 233);
        return json(res, 200, await strayOf(list("have"), list("met")));
      }
      case "/api/mark": {
        const r = await mark(q.get("u") || "");
        if (r.json) return json(res, r.status, r.json);
        res.writeHead(200, { "content-type": r.type, "content-length": r.buf.length, "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" });
        return res.end(r.buf);
      }
      default:
        if (url.pathname.startsWith("/api/")) return json(res, 404, { ok: false, error: "no such route" });
        return ui(url.pathname, res);
    }
  } catch (e) {
    const msg = e && e.status !== void 0 && e.path ? e.message : "something went wrong inside the server";
    return json(res, 502, { ok: false, error: msg });
  }
}
export { buildCats, wallet, days, sigmaOf, venuesOf, insightsOf, highlights, strayOf, thin, treasuryOf, perpsOf, newsOf };
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!KEY) {
    console.error("Set COINGECKO_API_KEY in .env and run node --env-file=.env server.mjs. To try CoinMeow without a key, open https://coinmeow.app/");
    process.exit(1);
  }
  const port = Number(process.env.PORT) || 8790;
  const host = "127.0.0.1:" + port;
  http.createServer((req, res) => {
    if (req.headers.host !== host || !/^\/(?!\/)/.test(req.url) ||
        (req.headers.origin && req.headers.origin !== "http://" + host) ||
        (req.headers["sec-fetch-site"] === "cross-site" && req.url.startsWith("/api/"))) {
      res.writeHead(403).end();
      return;
    }
    handler(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  }).listen(port, "127.0.0.1", () => console.log("CoinMeow at http://" + host));
}
