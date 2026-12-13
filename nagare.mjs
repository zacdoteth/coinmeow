const KEY = process.env.COINGECKO_API_KEY || "";
const URL_ = "wss://stream.coingecko.com/v1?x_cg_pro_api_key=" + encodeURIComponent(KEY);
const hide = (s) => KEY ? String(s).split(KEY).join("***") : String(s);
const CH = {
  /* the three channels we use, as CoinGecko names them, and how each wants to be told what to send */
  C1: { name: "CGSimplePrice", set: (keys, on) => ({ coin_id: keys, vs_currencies: ["usd"], action: on ? "set_tokens" : "unset_tokens" }) },
  G1: { name: "OnchainSimpleTokenPrice", set: (keys, on) => ({ "network_id:token_addresses": keys.map((k) => "solana:" + k), action: on ? "set_tokens" : "unset_tokens" }) },
  G2: { name: "OnchainTrade", set: (keys, on) => ({ "network_id:pool_addresses": keys.map((k) => "solana:" + k), action: on ? "set_pools" : "unset_pools" }) }
};
const LIMIT = 100;
const MAX_VIEWERS = 512;
const IDLE_MS = 6e4;
const BEAT_MS = 15e3;
const COIN = /^[a-z0-9][a-z0-9._-]{0,79}$/, ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
let ws = null, live = false, wanted = false, backoff = 1e3, idleT = null, beatT = null, retryT = null;
const confirmed = { C1: false, G1: false, G2: false };
const refs = { C1: new Map(), G1: new Map(), G2: new Map() };
const sent = { C1: new Set(), G1: new Set(), G2: new Set() };
const last = { C1: new Map(), G1: new Map() };
const viewers = new Set();
const S = { msgs: 0, prices: 0, trades: 0, opens: 0, drops: 0, since: null, lastError: null };
function open() {
  if (ws || !KEY || typeof WebSocket === "undefined") {
    if (!KEY) S.lastError = "no key";
    else if (typeof WebSocket === "undefined") S.lastError = "this Node has no WebSocket";
    return;
  }
  wanted = true;
  try {
    ws = new WebSocket(URL_);
  } catch (e) {
    S.lastError = hide(e.message);
    ws = null;
    return retry();
  }
  ws.onopen = () => {
    live = true;
    backoff = 1e3;
    S.opens++;
    S.since = (new Date()).toISOString();
    for (const c of Object.keys(CH)) {
      confirmed[c] = false;
      sent[c].clear();
      ws.send(JSON.stringify({ command: "subscribe", identifier: JSON.stringify({ channel: CH[c].name }) }));
    }
    tell("state", { open: true });
  };
  ws.onmessage = (ev) => hear(ev.data);
  ws.onerror = (e) => {
    S.lastError = hide(e && e.message ? e.message : "socket error");
  };
  ws.onclose = () => {
    const was = live;
    ws = null;
    live = false;
    for (const c of Object.keys(CH)) confirmed[c] = false;
    if (was) {
      S.drops++;
      tell("state", { open: false });
    }
    if (wanted && viewers.size) retry();
  };
}
function retry() {
  if (retryT) return;
  const wait = Math.min(3e4, backoff) * (0.8 + 0.4 * Math.random());
  backoff = Math.min(3e4, backoff * 2);
  retryT = setTimeout(() => {
    retryT = null;
    if (viewers.size) open();
  }, wait);
}
function shut() {
  wanted = false;
  if (retryT) {
    clearTimeout(retryT);
    retryT = null;
  }
  if (ws) {
    try {
      ws.close();
    } catch (e) {
    }
  }
  ws = null;
  live = false;
}
function hear(data) {
  let j;
  try {
    j = JSON.parse(data);
  } catch (e) {
    return;
  }
  const m = j && j.message && typeof j.message === "object" ? j.message : j;
  if (j && j.type === "confirm_subscription") {
    for (const c of Object.keys(CH)) if (String(j.identifier).includes(CH[c].name)) {
      confirmed[c] = true;
    }
    return flush();
  }
  if (m && m.code && m.code >= 4e3) {
    S.lastError = hide(m.message || "code " + m.code);
    return;
  }
  if (!m || !m.c) return;
  S.msgs++;
  const n = (v) => typeof v === "number" && isFinite(v) ? v : null;
  if (m.c === "C1" && typeof m.i === "string") {
    const e = { id: m.i, p: n(m.p), pp: n(m.pp), t: n(m.t), src: "CoinGecko stream C1 CGSimplePrice" };
    last.C1.set(m.i, e);
    S.prices++;
    fan("price", e, "C1", m.i);
  } else if (m.c === "G1" && typeof m.ta === "string") {
    const e = { mint: m.ta, p: n(m.p), pp: n(m.pp), t: n(m.t), src: "CoinGecko stream G1 OnchainSimpleTokenPrice" };
    last.G1.set(m.ta, e);
    S.prices++;
    fan("price", e, "G1", m.ta);
  } else if (m.c === "G2" && typeof m.pa === "string") {
    const e = { pool: m.pa, kind: m.ty === "b" ? "buy" : m.ty === "s" ? "sell" : null, usd: n(m.vo), pu: n(m.pu), tx: typeof m.tx === "string" ? m.tx : null, t: n(m.t), src: "CoinGecko stream G2 OnchainTrade" };
    S.trades++;
    fan("trade", e, "G2", m.pa);
  }
}
let flushT = null;
function flush() {
  if (flushT) return;
  flushT = setTimeout(() => {
    flushT = null;
    if (!live || !ws) return;
    for (const c of Object.keys(CH)) {
      if (!confirmed[c]) continue;
      const add = [...refs[c].keys()].filter((k) => !sent[c].has(k)), drop = [...sent[c]].filter((k) => !refs[c].has(k));
      if (drop.length) {
        ws.send(JSON.stringify({ command: "message", identifier: JSON.stringify({ channel: CH[c].name }), data: JSON.stringify(CH[c].set(drop, false)) }));
        drop.forEach((k) => sent[c].delete(k));
      }
      if (add.length) {
        ws.send(JSON.stringify({ command: "message", identifier: JSON.stringify({ channel: CH[c].name }), data: JSON.stringify(CH[c].set(add, true)) }));
        add.forEach((k) => sent[c].add(k));
      }
    }
  }, 0);
}
function want(c, keys, on) {
  const left = [];
  for (const k of keys) {
    const r = refs[c].get(k) || 0;
    if (on) {
      if (!r && refs[c].size >= LIMIT) {
        left.push(k);
        continue;
      }
      refs[c].set(k, r + 1);
    } else if (r <= 1) {
      refs[c].delete(k);
      last[c]?.delete(k);
    } else refs[c].set(k, r - 1);
  }
  flush();
  return left;
}
function line(res, event, obj) {
  let s = JSON.stringify(obj);
  if (KEY && s.includes(KEY)) return;
  try {
    res.write("event: " + event + "\ndata: " + s + "\n\n");
  } catch (e) {
  }
}
function fan(event, obj, c, key) {
  for (const v of viewers) if (v[c].has(key)) line(v.res, event, obj);
}
function tell(event, obj) {
  for (const v of viewers) line(v.res, event, obj);
}
const list = (q, name, re, max) => [...new Set((q.get(name) || "").split(",").map((s) => s.trim()).filter(Boolean))].filter((s) => re.test(s)).slice(0, max);
export function serve(req, res, q) {
  const ids = list(q, "ids", COIN, 50).map((s) => s.toLowerCase()), mints = list(q, "mints", ADDR, 50), pools = list(q, "pools", ADDR, 20);
  if (!ids.length && !mints.length && !pools.length) {
    res.writeHead(400, { "content-type": "application/json; charset=utf-8" });
    return res.end(JSON.stringify({ ok: false, error: "give ?ids= (coin ids), ?mints= (Solana mints) and/or ?pools= (Solana pools)" }));
  }
  if (viewers.size >= MAX_VIEWERS) {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
    return res.end("retry: " + (3e4 + Math.floor(Math.random() * 3e4)) + '\n\nevent: state\ndata: {"open":false}\n\n');
  }
  res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", connection: "keep-alive", "x-accel-buffering": "no", "x-content-type-options": "nosniff" });
  res.write("retry: 3000\n\n");
  const v = { res, C1: new Set(ids), G1: new Set(mints), G2: new Set(pools) };
  const left = [...want("C1", ids, true), ...want("G1", mints, true), ...want("G2", pools, true)];
  for (const k of left) {
    v.C1.delete(k);
    v.G1.delete(k);
    v.G2.delete(k);
  }
  viewers.add(v);
  if (idleT) {
    clearTimeout(idleT);
    idleT = null;
  }
  if (!ws) open();
  else flush();
  if (!beatT) beatT = setInterval(() => {
    for (const x of viewers) {
      try {
        x.res.write(": beat\n\n");
      } catch (e) {
      }
    }
  }, BEAT_MS);
  line(res, "hello", { open: live, ids: [...v.C1], mints: [...v.G1], pools: [...v.G2], left });
  for (const id of v.C1) if (last.C1.has(id)) line(res, "price", last.C1.get(id));
  for (const m of v.G1) if (last.G1.has(m)) line(res, "price", last.G1.get(m));
  const rotate = setTimeout(() => {
    release();
    res.end();
  }, 24e4 + Math.random() * 3e4);
  function release() {
    if (!viewers.delete(v)) return;
    clearTimeout(rotate);
    want("C1", [...v.C1], false);
    want("G1", [...v.G1], false);
    want("G2", [...v.G2], false);
    if (!viewers.size) {
      if (beatT) {
        clearInterval(beatT);
        beatT = null;
      }
      idleT = setTimeout(() => {
        idleT = null;
        if (!viewers.size) shut();
      }, IDLE_MS);
      idleT.unref?.();
    }
  }
  req.once("close", release);
  res.once("close", release);
  res.once("error", release);
  if (res.destroyed || res.writableEnded) release();
}
export function stats() {
  return {
    open: live,
    viewers: viewers.size,
    coins: refs.C1.size,
    mints: refs.G1.size,
    pools: refs.G2.size,
    msgs: S.msgs,
    prices: S.prices,
    trades: S.trades,
    credits: Math.round(S.msgs) / 10,
    opens: S.opens,
    drops: S.drops,
    since: S.since,
    lastError: S.lastError
  };
}
