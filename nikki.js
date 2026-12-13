// Pulse calculations shared by the portfolio and the daily recap.
// Inputs supply the time and the holdings, including zero-balance watch entries.
var NIKKI = (function() {
  "use strict";
  const AWAY = 3 * 36e5;
  const BIG = 8;
  const NEWS = 2;
  const STORIES = 5;
  const ok = (v) => typeof v === "number" && isFinite(v);
  const ITEMRANK = { crown: 3, hat: 2, wagasa: 2, ribbon: 1 };
  function news(page, cs, bl, now, got, report2) {
    const was = page && page.coins || {}, at = page && ok(page.at) ? page.at : now - 864e5, out = [];
    const best = {};
    for (const g of got || []) {
      const c = cs.find((o) => (o.id || o.mint || o.key) === g.key);
      if (!c || !ITEMRANK[g.k]) continue;
      const b = best[c.key];
      if (!b) {
        best[c.key] = { kind: "earned", key: c.key, sym: c.sym, item: g.k, d: g.d, f: g.f || {}, n: 1, rank: 0.5, w: -(g.t0 || 0) };
        continue;
      }
      b.n++;
      if (ITEMRANK[g.k] > ITEMRANK[b.item] || ITEMRANK[g.k] === ITEMRANK[b.item] && (g.t0 || 0) > -b.w) {
        b.item = g.k;
        b.d = g.d;
        b.f = g.f || {};
        b.w = -(g.t0 || 0);
      }
    }
    for (const k of Object.keys(best)) out.push(best[k]);
    let v0 = 0, v1 = 0, n = 0, sample = false;
    const quiet = [];
    for (const c of cs) {
      if (!ok(c.price) || c.price <= 0) continue;
      const o = was[c.key];
      if (!o) {
        if (page && page.wallet) out.push({ kind: "home", key: c.key, sym: c.sym, p1: c.price, rank: 1, w: 0 });
        continue;
      }
      const p0 = o.p;
      if (!ok(p0) || p0 <= 0) continue;
      const sameAmount = ok(o.h) && ok(c.held) && c.held > 0 && Math.abs(o.h - c.held) <= Math.max(1e-12, c.held * 1e-9);
      if (sameAmount) {
        v0 += c.held * p0;
        v1 += c.held * c.price;
        n++;
        if (c.sample) sample = true;
      }
      const b = (bl || []).find((x) => x.key === c.key);
      if (b) {
        const rang = [[b.rangA, 1, b.above], [b.rangB, -1, b.below]].filter((r) => ok(r[0]) && r[0] > at && r[0] <= now && ok(r[2]));
        for (const r of rang) out.push({ kind: "rang", key: c.key, sym: c.sym, dir: r[1], line: r[2], t: r[0], rank: 0, w: r[0] });
        if (!rang.length) {
          if (ok(b.above) && p0 < b.above && c.price >= b.above) out.push({ kind: "passed", key: c.key, sym: c.sym, dir: 1, line: b.above, rank: 0, w: 0 });
          if (ok(b.below) && p0 > b.below && c.price <= b.below) out.push({ kind: "passed", key: c.key, sym: c.sym, dir: -1, line: b.below, rank: 0, w: 0 });
        }
      }
      const mv = (c.price / p0 - 1) * 100;
      const e = best[c.key], same = e && (e.item === "wagasa" ? mv < 0 : e.item === "ribbon" ? false : mv > 0);
      const move = { kind: "move", key: c.key, sym: c.sym, mv, p0, p1: c.price, rank: 2, w: -Math.abs(mv) };
      if (report2 === "amounts" && sameAmount) move.usd = c.held * (c.price - p0);
      if (Math.abs(mv) < NEWS && !report2) quiet.push(move);
      else if (!same || report2) {
        if (same) move.folded = true;
        out.push(move);
      }
    }
    out.sort((a, b) => {
      if (report2 === "amounts" && a.kind === "move" && b.kind === "move") {
        const impact = (ok(b.usd) ? Math.abs(b.usd) : -1) - (ok(a.usd) ? Math.abs(a.usd) : -1);
        if (impact) return impact;
      }
      return a.rank - b.rank || a.w - b.w;
    });
    const total = n && v0 > 0 ? { usd: v1 - v0, pct: (v1 / v0 - 1) * 100, sample } : null;
    return {
      since: at,
      lines: report2 ? out.filter((x) => !x.folded) : out.slice(0, STORIES),
      moves: report2 ? out.filter((x) => x.kind === "move") : null,
      total,
      quiet,
      more: report2 ? 0 : Math.max(0, out.length - STORIES),
      earned: (got || []).length
    };
  }
  const WINDOWS = { "24h": ["ch24", 1], "7d": ["ch7d", 7], "30d": ["ch30d", 30] };
  function dayPage(cs, now, span = "24h") {
    const [field, days] = WINDOWS[span];
    const page = { at: now - days * 864e5, coins: {} };
    for (const c of cs) if (ok(c.price) && ok(c[field]) && c[field] > -100)
      page.coins[c.key] = { s: c.sym, p: c.price / (1 + c[field] / 100), h: c.held };
    return page;
  }
  function agoText(ms) {
    const m = Math.max(1, Math.round(ms / 6e4));
    if (m < 60) return m + "M AGO";
    const h = Math.round(ms / 36e5);
    if (h < 48) return h + "H AGO";
    return Math.round(ms / 864e5) + "D AGO";
  }
  function welcome(lines, gone) {
    return lines.find((it) => it.kind === "rang" || it.kind === "passed") || lines.find((it) => it.kind === "earned") || lines.find((it) => it.kind === "home") || gone >= AWAY && lines.find((it) => it.kind === "move" && Math.abs(it.mv) >= BIG) || null;
  }
  return { news, dayPage, agoText, welcome };
})();
if (typeof module !== 'undefined') module.exports = NIKKI;
