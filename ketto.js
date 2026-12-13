var KETTO = (function() {
  "use strict";
  var DAY = 864e5;
  var FULL = 8;
  var ODD = 1e3;
  function num(x) {
    if (x === null || x === void 0 || x === "") return null;
    var n = typeof x === "number" ? x : Number(x);
    return isFinite(n) ? n : null;
  }
  function pose(ch) {
    if (ch === null) return null;
    if (ch <= -8) return "box";
    if (ch <= -2) return "loaf";
    if (ch < 2) return "sit";
    if (ch < 8) return "walk";
    return "zoom";
  }
  function mood(ch) {
    if (ch === null) return null;
    var a = Math.min(1, Math.abs(ch) / FULL);
    var m = 1 - (1 - a) * (1 - a);
    return ch < 0 ? -m : m;
  }
  function pick(series, n) {
    var clean = [];
    for (var i = 0; i < (series || []).length; i++) {
      var v = num(series[i]);
      if (v !== null) clean.push(v);
    }
    if (clean.length < 2) return null;
    var out = [];
    for (var k = 0; k < n; k++) out.push(clean[Math.round(k * (clean.length - 1) / (n - 1))]);
    return out;
  }
  function tail(series) {
    var p = pick(series, 13);
    if (!p) return { tail: null, flat: false };
    var lo = Math.min.apply(null, p), hi = Math.max.apply(null, p);
    if (hi === lo) return { tail: p.map(function() {
      return 0.5;
    }), flat: true };
    return { tail: p.map(function(v) {
      return Math.round((v - lo) / (hi - lo) * 1e4) / 1e4;
    }), flat: false };
  }
  function ageOf(born, now) {
    if (!born) return { age: null, days: null };
    var t = Date.parse(born);
    if (!isFinite(t)) return { age: null, days: null };
    var d = (now - t) / DAY;
    var age = d < 7 ? "kitten" : d < 90 ? "young" : d < 730 ? "adult" : "elder";
    return { age, days: Math.round(d * 100) / 100 };
  }
  function kind(categories, rank) {
    var c = (categories || []).join(" | ").toLowerCase();
    if (/stablecoin/.test(c)) return "stable";
    if (/tokenized stock|xstock|real world asset|\brwa\b|tokenized (gold|commodit|treasur|equit)/.test(c)) return "stock";
    if (/meme/.test(c)) return "meme";
    var r = num(rank);
    if (r !== null && r <= 20) return "major";
    return "other";
  }
  var ELEMENT = { stable: "water", stock: "metal", meme: "fire", major: "earth", other: "wood" };
  function money(n) {
    var a = Math.abs(n);
    var s = a >= 100 ? Math.round(a).toLocaleString("en-US") : a.toFixed(2);
    return "$" + s;
  }
  var FAMOUS = { BTC: "Bitcoin", ETH: "Ethereum", SOL: "Solana", USDC: "USD Coin", USDT: "Tether", BNB: "BNB", XRP: "XRP", DOGE: "Dogecoin", ADA: "Cardano", TRX: "TRON" };
  var FAMOUS_NAME = {};
  Object.keys(FAMOUS).forEach(function(k) {
    FAMOUS_NAME[FAMOUS[k].toLowerCase()] = FAMOUS[k];
  });
  function warnings(f) {
    f = f || {};
    var src = f.src || {};
    var out = [];
    if (f.mintAuthority === "yes" || f.mintAuthority === true) out.push({ key: "mint", text: "More of this coin can be made.", n: null, src: src.mintAuthority || null });
    if (f.freezeAuthority === "yes" || f.freezeAuthority === true) out.push({ key: "freeze", text: "It can be frozen in your wallet.", n: null, src: src.freezeAuthority || null });
    var top10 = num(f.top10);
    if (top10 !== null && top10 > 50) out.push({ key: "top10", text: "Ten wallets hold " + Math.round(top10 * 10) / 10 + "%.", n: top10, src: src.top10 || null });
    var liq = num(f.liquidity);
    if (liq !== null && liq < 1e4) out.push({ key: "liquidity", text: "Only " + money(liq) + " to sell into.", n: liq, src: src.liquidity || null });
    if (f.born && f.now) {
      var h = (f.now - Date.parse(f.born)) / 36e5;
      if (isFinite(h) && h >= 0 && h < 24) {
        var hh = Math.max(1, Math.floor(h));
        out.push({ key: "new", text: hh + (hh === 1 ? " hour old." : " hours old."), n: Math.round(h * 100) / 100, src: src.born || null });
      }
    }
    if (f.honeypot === "yes" || f.honeypot === true) out.push({ key: "trap", text: "Marked as a trap.", n: null, src: src.honeypot || null });
    var famous = FAMOUS[String(f.sym || "").toUpperCase()] || FAMOUS_NAME[String(f.name || "").trim().toLowerCase()];
    if (famous && !f.id && f.mint) out.push({ key: "name", text: "Named like " + famous + ", but CoinGecko does not list it as a coin.", n: null, src: src.name || src.sym || null });
    return out;
  }
  function state(f) {
    f = f || {};
    var why = {};
    var now = num(f.now) || Date.now();
    var ch = num(f.ch24);
    var odd = false;
    var used = ch;
    if (ch !== null && (ch > ODD || ch < -100)) {
      odd = true;
      used = Math.max(-100, Math.min(ODD, ch));
    }
    if (ch === null) why.pose = why.mood = "no day's move from CoinGecko";
    var t = tail(f.week);
    if (!t.tail) why.tail = "no week of prices from CoinGecko";
    var a = ageOf(f.born, now);
    if (!a.age) why.age = "no birth date or pool date from CoinGecko";
    var k = kind(f.categories, f.rank);
    var w = warnings({
      mintAuthority: f.mintAuthority,
      freezeAuthority: f.freezeAuthority,
      top10: f.top10,
      liquidity: f.liquidity,
      honeypot: f.honeypot,
      born: f.born,
      now,
      src: f.src,
      sym: f.sym,
      name: f.name,
      id: f.id,
      mint: f.mint
    });
    var s = {
      pose: pose(used),
      mood: used === null ? null : Math.round(mood(used) * 1e4) / 1e4,
      tail: t.tail,
      age: a.age,
      ageDays: a.days,
      kind: k,
      element: ELEMENT[k],
      elementIs: "our reading",
      fleas: w.length,
      odd
    };
    if (t.flat) s.tailFlat = true;
    if (odd) s.oddWhy = "day's move " + ch + "% is beyond belief; pose taken from " + used + "%";
    if (Object.keys(why).length) s.why = why;
    return s;
  }
  return { state, warnings, pick, num, pose, mood, tail, kind, ELEMENT, FULL, ODD };
})();
if (typeof module !== "undefined") module.exports = KETTO;
