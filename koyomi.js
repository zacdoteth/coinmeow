var KOYOMI = (function() {
  "use strict";
  const PHI = 1.618033988749895, KEY = globalThis.ACCOUNT?.gameKey?.("folio.koyomi.v1") || "folio.koyomi.v1", TURN = 5 * 36e5;
  const PTS = [1, 1, 2, 2, 3, 3], BUNDLE = [5, 8, 13, 21], PRIZE = 34;
  const PINS = [
    ["bloom", "Blossom"],
    ["stars", "Shooting star"],
    ["onigiri", "Onigiri"],
    ["gift-koi", "Koi"],
    ["kise-ribbon", "Bow"],
    ["gift-bell", "Bell"],
    ["kise-hat", "Hat"],
    ["kise-crown", "Crown"],
    ["rosette", "Rosette"]
  ].map(([pic, name]) => ({ pic, name }));
  function photoPin(w) {
    if (!w?.idx || w.present.k !== "pts") return null;
    const day = w.idx % 7;
    if (day !== 3 && day !== 5) return null;
    return PINS[Math.floor(w.idx / 7) * 2 + (day === 3 ? 0 : 1)] || null;
  }
  function collect(cards) {
    const earned = new Set();
    for (const card of cards) for (const w of card?.wells || []) {
      if (w.st === "stamped" && w.seen && photoPin(w)) earned.add(photoPin(w));
    }
    return PINS.filter((pin) => earned.has(pin));
  }
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const MON = MONTHS.map((m) => m.slice(0, 3));
  const ok = (v) => typeof v === "number" && isFinite(v);
  const BROWSER = typeof window !== "undefined" && typeof document !== "undefined";
  const DAYRX = /^\d{4}-\d\d-\d\d$/;
  const pad = (n) => (n < 10 ? "0" : "") + n;
  const dayKey = (t) => {
    const d = new Date(t - TURN);
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  };
  const monthOf = (day) => day.slice(0, 7);
  const daysIn = (month) => {
    const [y, m] = month.split("-").map(Number);
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  };
  const nOf = (day) => Math.round(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) / 864e5);
  const dayAt = (month, i) => month + "-" + pad(i);
  const nextMonth = (month) => {
    const [y, m] = month.split("-").map(Number);
    return m === 12 ? y + 1 + "-01" : y + "-" + pad(m + 1);
  };
  const presentOf = (idx) => idx > 0 && idx % 7 === 0 ? { k: "gift", g: idx / 7, n: BUNDLE[Math.min(BUNDLE.length, idx / 7) - 1] } : { k: "pts", n: PTS[(idx - 1) % 7] };
  function seeds(s) {
    const out = [];
    for (const part of String(s || "").split(",")) {
      const [a, b] = part.trim().split("..");
      if (!DAYRX.test(a || "")) continue;
      if (!b) {
        out.push(a);
        continue;
      }
      if (!DAYRX.test(b)) continue;
      for (let n = nOf(a); n <= nOf(b); n++) {
        const d = new Date(n * 864e5);
        out.push(d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()));
      }
    }
    return [...new Set(out)].sort();
  }
  function clean(raw) {
    const B = { v: 1, months: {}, owe: 0 };
    if (!raw || raw.v !== 1 || !raw.months || typeof raw.months !== "object") return B;
    for (const m of Object.keys(raw.months)) {
      const r = raw.months[m];
      if (!/^\d{4}-\d\d$/.test(m) || !r || !DAYRX.test(r.first || "") || monthOf(r.first) !== m) continue;
      const days = (L) => Array.isArray(L) ? [...new Set(L.filter((d) => DAYRX.test(d) && monthOf(d) === m && d >= r.first))].sort() : [];
      const G = (L) => Array.isArray(L) ? [...new Set(L.filter((g) => [1, 2, 3, 4].includes(g)))] : [];
      B.months[m] = { first: r.first, stamped: days(r.stamped), seen: days(r.seen), gifts: G(r.gifts), kept: G(r.kept), prize: r.prize ? 1 : 0, cup: r.cup ? 1 : 0 };
      if (DAYRX.test(r.welcome || "") && monthOf(r.welcome) === m && r.welcome >= r.first) B.months[m].welcome = r.welcome;
    }
    B.owe = ok(raw.owe) && raw.owe > 0 ? Math.round(raw.owe) : 0;
    if (["first", "owed", "given", "had"].includes(raw.welcome)) B.welcome = raw.welcome;
    return B;
  }
  function cardOf(B, month, today) {
    const r = B.months[month];
    if (!r) return null;
    const N = daysIn(month), S = new Set(r.stamped), seen = new Set(r.seen), wells = [];
    const f = +r.first.slice(8, 10), of = N - f + 1;
    for (let i = 1; i <= N; i++) {
      const d = dayAt(month, i), idx = i >= f ? i - f + 1 : 0;
      let st;
      if (!idx) st = "before";
      else if (S.has(d)) st = "stamped";
      else if (d === today) st = "today";
      else if (d < today) st = "catch";
      else st = "future";
      wells.push({ d, i, idx, st, present: idx ? presentOf(idx) : null, seen: seen.has(d) });
    }
    const wd = r.welcome && wells.some((w) => w.d === r.welcome && w.idx) ? r.welcome : null;
    if (wd) {
      let g = 2;
      for (const w of wells) {
        if (!w.idx) continue;
        if (w.d === wd) w.present = { k: "gift", g: 1, n: BUNDLE[0], welcome: true };
        else if (w.present.k === "gift") {
          w.present = g <= 4 ? { k: "gift", g, n: BUNDLE[g - 1] } : { k: "gift", g: 0, n: BUNDLE[BUNDLE.length - 1] };
          g++;
        }
      }
    }
    const count = r.stamped.length;
    const K = new Set(r.kept || []);
    for (const w of wells) if (w.present && w.present.k === "gift") w.kept = w.present.g > 0 && K.has(w.present.g);
    return { month, today, first: r.first, wells, count, of, full: count >= of, prize: !!r.prize, cup: !!r.cup, gifts: r.gifts.slice(), past: today > dayAt(month, N), welcome: wd };
  }
  function moveOf(day, holdings2) {
    let w = 0, s = 0;
    for (const h of holdings2 || []) {
      if (!h || !ok(h.v) || !(h.v > 0) || !Array.isArray(h.moves)) continue;
      const M = h.moves, j = M.findIndex((x) => x && x[0] === day);
      if (j < 0 || !ok(M[j][1])) continue;
      let k = 1;
      for (let i = j; i < M.length; i++) if (M[i] && ok(M[i][1]) && M[i][1] > -100) k *= 1 + M[i][1] / 100;
      const v0 = h.v / k;
      w += v0;
      s += v0 * M[j][1];
    }
    return w > 0 ? s / w : null;
  }
  function make(o) {
    const KEEP = !o.bench && o.store;
    let B, saved = null, bundle = null;
    if (o.bench) {
      B = { v: 1, months: {}, owe: 0 };
      for (const d of seeds(o.seed)) {
        const m = monthOf(d);
        const r = B.months[m] || (B.months[m] = { first: d, stamped: [], seen: [], gifts: [], kept: [], prize: 0, cup: 0 });
        r.stamped.push(d);
        r.seen.push(d);
      }
      for (const m of Object.keys(B.months)) {
        const c = cardOf(B, m, "9999-12-31");
        for (const w of c.wells) if (w.st === "stamped" && w.present.k === "gift") {
          B.months[m].gifts.push(w.present.g);
          if (o.kept) B.months[m].kept.push(w.present.g);
        }
        if (c.full) {
          B.months[m].prize = 1;
          if (o.kept) B.months[m].cup = 1;
        }
      }
    } else {
      let raw = null;
      try {
        saved = o.store && o.store.getItem(KEY);
        raw = JSON.parse(saved || "null");
      } catch (e) {
        raw = null;
      }
      B = clean(raw);
    }
    if (!B.welcome) {
      const ms = Object.keys(B.months);
      B.welcome = !ms.length ? "first" : ms.some((m) => B.months[m].gifts.length) ? "had" : "owed";
    }
    function save() {
      if (!KEEP || bundle) return;
      try {
        const raw = JSON.stringify(B);
        o.store.setItem(KEY, raw);
        saved = raw;
        o.changed?.();
      } catch (e) {
      }
    }
    function refresh2() {
      if (!KEEP || bundle) return false;
      try {
        const raw = o.store.getItem(KEY);
        if (!raw || saved === raw) return false;
        const next = clean(JSON.parse(raw));
        if (!next.welcome) return false;
        B = next;
        saved = raw;
        return true;
      } catch (e) {
        return false;
      }
    }
    const today = () => o.at && DAYRX.test(o.at) ? o.at : dayKey(o.now());
    const emit = (name, detail) => o.emit ? o.emit(name, detail) || detail : detail;
    function give(n, x, y) {
      if (!(n > 0)) return;
      if (bundle) {
        bundle.hearts += n;
        return;
      }
      if (!(o.give && o.give(n, x, y))) B.owe += n;
      save();
    }
    function settle(x, y) {
      if (B.owe > 0 && o.give && o.give(B.owe, x, y)) {
        B.owe = 0;
        save();
        return true;
      }
      return false;
    }
    function arrive() {
      if (!o.eligible()) return false;
      const t = today(), m = monthOf(t);
      if (!B.months[m]) refresh2();
      if (B.months[m]) {
        owed();
        return false;
      }
      if (B.welcome === "given" && Object.values(B.months).some((r) => r.welcome && !r.seen.includes(r.welcome)) && !Object.values(B.months).some((r) => r.gifts.includes(1))) B.welcome = "first";
      B.months[m] = { first: t, stamped: [t], seen: [], gifts: [], kept: [], prize: 0, cup: 0 };
      if (B.welcome === "first") {
        B.months[m].welcome = t;
        B.welcome = "given";
      }
      owed();
      save();
      return true;
    }
    function pay(m, w, x, y) {
      const p = w.present;
      let out = { present: p, took: false };
      if (p.k === "pts" || p.k === "gift" && !p.g) give(p.n, x, y);
      else {
        const r = B.months[m];
        if (r.gifts.indexOf(p.g) < 0) r.gifts.push(p.g);
        const ev = emit("folio:gift", { n: p.g, month: m, took: false });
        out.took = !!(ev && ev.took);
        if (!out.took) give(p.n, x, y);
        else if (r.kept.indexOf(p.g) < 0) r.kept.push(p.g);
        out.name = out.took && typeof ev.name === "string" ? ev.name.slice(0, 21) : "";
      }
      return out;
    }
    function prized(m, x, y) {
      const r = B.months[m], c = cardOf(B, m, today());
      if (!c || !c.full || r.prize || r.stamped.some((d) => !r.seen.includes(d))) return null;
      r.prize = 1;
      const ev = emit("folio:prize", { month: m, took: false });
      const took = !!(ev && ev.took);
      if (!took) give(PRIZE, x, y);
      else r.cup = 1;
      save();
      return { took, name: took && ev && typeof ev.name === "string" ? ev.name.slice(0, 21) : "" };
    }
    function stamp(d, x, y) {
      const t = today(), m = monthOf(t), r = B.months[m];
      if (!r || !o.eligible()) return null;
      if (!DAYRX.test(d || "") || monthOf(d) !== m || d < r.first || d > t || r.stamped.indexOf(d) >= 0) return null;
      r.stamped.push(d);
      r.stamped.sort();
      r.seen.push(d);
      r.seen.sort();
      const w = cardOf(B, m, t).wells.find((q) => q.d === d), res = pay(m, w, x, y);
      save();
      res.prize = prized(m, x, y);
      res.d = d;
      return res;
    }
    function catchUp(x, y) {
      const c = card();
      if (!c || bundle) return null;
      const days = c.wells.filter((w) => w.st === "catch");
      if (!days.length) return null;
      const result = { hearts: 0, stamps: [] };
      bundle = result;
      try {
        for (const w of days) {
          const claim2 = stamp(w.d, x, y);
          if (claim2) result.stamps.push(claim2);
        }
      } finally {
        bundle = null;
      }
      if (result.hearts) give(result.hearts, x, y);
      else save();
      return result;
    }
    function land(d, x, y) {
      const t = today(), m = monthOf(t), r = B.months[m];
      if (!r || r.stamped.indexOf(d) < 0 || r.seen.indexOf(d) >= 0) return null;
      r.seen.push(d);
      r.seen.sort();
      const w = cardOf(B, m, t).wells.find((q) => q.d === d), res = pay(m, w, x, y);
      save();
      res.prize = prized(m, x, y);
      res.d = d;
      return res;
    }
    function owed() {
      if (B.welcome !== "owed" || !o.eligible()) return false;
      const t = today(), m = monthOf(t), r = B.months[m];
      if (!r) return false;
      const c = cardOf(B, m, t), W = c.wells.filter((w2) => w2.idx);
      const nx = (() => {
        const d = new Date(Date.UTC(+t.slice(0, 4), +t.slice(5, 7) - 1, +t.slice(8, 10) + 1));
        return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
      })();
      const w = W.find((q) => q.st === "stamped" && !q.seen) || W.find((q) => q.st === "today") || W.find((q) => q.st === "catch") || W.find((q) => q.d === nx && q.st === "future");
      if (!w) return false;
      r.welcome = w.d;
      B.welcome = "given";
      save();
      return true;
    }
    const card = () => {
      if (!o.eligible()) return null;
      owed();
      return cardOf(B, monthOf(today()), today());
    };
    const unseen = () => {
      const c = card();
      return c ? c.wells.filter((w) => w.st === "stamped" && !w.seen).map((w) => w.d) : [];
    };
    function state() {
      const c = card();
      if (!c) return null;
      return { month: c.month, today: c.today, first: c.first, stamped: c.wells.filter((w) => w.st === "stamped").map((w) => w.d), stampable: c.wells.filter((w) => w.st === "today" || w.st === "catch").map((w) => w.d), count: c.count, of: c.of, full: c.full, gifts: c.gifts };
    }
    const badge = () => {
      const c = card();
      return !!c && c.wells.some((w) => w.st === "today" || w.st === "catch" || w.st === "stamped" && !w.seen);
    };
    const gifts = () => {
      const out = [];
      for (const m of Object.keys(B.months).sort()) {
        const c = cardOf(B, m, "9999-12-31");
        for (const g of B.months[m].gifts) {
          const w = c.wells.find((q) => q.present && q.present.k === "gift" && q.present.g === g);
          out.push({ month: m, n: g, d: w ? w.d : null, kept: (B.months[m].kept || []).indexOf(g) >= 0 });
        }
      }
      return out;
    };
    const shelf = () => Object.keys(B.months).filter((m) => m < monthOf(today())).sort().reverse().map((m) => cardOf(B, m, "9999-12-31"));
    return { arrive, stamp, catchUp, refresh: refresh2, land, card, unseen, state, badge, gifts, shelf, settle, today, get welcome() {
      return B.welcome;
    }, get book() {
      return B;
    }, get owe() {
      return B.owe;
    } };
  }
  if (!BROWSER) return { make, photoPin, collect, dayKey, monthOf, daysIn, presentOf, seeds, clean, cardOf, moveOf, KEY, PTS, BUNDLE, PRIZE };
  const Q = new URLSearchParams(location.search), BENCH = Q.has("bench");
  const APP = () => window.__APP || null;
  const KS = () => window.KISE || null;
  const kOf = (c) => !c ? "" : c.id || c.mint || c.key || "";
  function holdings() {
    const A = APP(), K = KS();
    if (!A || !K) return [];
    const D = K.days, out = [];
    for (const c of A.coins || []) {
      if (!(c.held > 0) || !ok(c.value)) continue;
      const e = D && D.get(kOf(c));
      if (e && e.d && Array.isArray(e.d.moves)) out.push({ v: c.value, moves: e.d.moves });
    }
    return out;
  }
  function eligible() {
    const A = APP();
    if (!A) return false;
    const w = A.wallet;
    if (w && w.how === "watched") return false;
    if (!(A.coins && A.coins.length)) return false;
    if (BENCH && Q.has("fix") && !(KS() && KS().days && KS().days.size)) return false;
    return true;
  }
  const CORE = make({
    store: (() => {
      try {
        return window.localStorage;
      } catch (e) {
        return null;
      }
    })(),
    bench: BENCH,
    seed: Q.get("koyomi"),
    at: BENCH ? Q.get("koyomiat") : null,
    kept: BENCH && Q.get("koyomikept") === "1",
    changed: () => window.ACCOUNT?.changed(),
    now: () => KS() ? KS().clock() : Date.now(),
    eligible,
    give: (n, x, y) => {
      const A = APP();
      if (!A || typeof A.give !== "function") return false;
      try {
        return A.give(n, x, y) !== false;
      } catch (e) {
        return false;
      }
    },
    emit: (name, detail) => {
      try {
        window.dispatchEvent(new CustomEvent(name, { detail }));
      } catch (e) {
      }
      return detail;
    }
  });
  if (window.CHANOMA && CHANOMA.restoreGifts) CHANOMA.restoreGifts(CORE);
  const esc = (s) => String(s === null || s === void 0 ? "" : s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  const said = (d) => +d.slice(8, 10) + " " + MON[+d.slice(5, 7) - 1];
  const tilt = (d) => {
    let h = 0;
    for (const ch of d) h = h * 31 + ch.charCodeAt(0) >>> 0;
    return h % 17 - 8;
  };
  const INK = '<svg viewBox="0 0 40 40" aria-hidden="true"><g filter="url(#ky-rough)"><circle cx="20" cy="20" r="16.2" fill="none" stroke="currentColor" stroke-width="2.6"/><circle cx="20" cy="20" r="13.4" fill="none" stroke="currentColor" stroke-width=".9" opacity=".7"/><ellipse cx="20" cy="24.2" rx="6.3" ry="5.2"/><ellipse cx="12.9" cy="17.6" rx="2.6" ry="3.2" transform="rotate(-24 12.9 17.6)"/><ellipse cx="17.4" cy="13.4" rx="2.6" ry="3.3" transform="rotate(-8 17.4 13.4)"/><ellipse cx="22.7" cy="13.4" rx="2.6" ry="3.3" transform="rotate(8 22.7 13.4)"/><ellipse cx="27.2" cy="17.6" rx="2.6" ry="3.2" transform="rotate(24 27.2 17.6)"/></g></svg>';
  const ROUGH = '<svg class="ky-defs" width="0" height="0" aria-hidden="true"><filter id="ky-rough" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="8" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.2 1.9" result="m"/><feComposite in="SourceGraphic" in2="m" operator="in"/></filter></svg>';
  const unitPic = () => {
    const e = window.GLASS && GLASS.hearts && GLASS.hearts.el, i = e && e.querySelector("img");
    return i && i.getAttribute("src") || "toys/heart.png";
  };
  const unitWord = (n) => {
    const e = window.GLASS && GLASS.hearts && GLASS.hearts.el, a = e && e.getAttribute("aria-label"), m = a && a.match(/^\d+\s+(\S+?)s?$/);
    const w = m ? m[1] : "heart";
    return n + " " + w + (n === 1 ? "" : "s");
  };
  const HEART = (cls) => '<img class="' + cls + '" src="' + esc(unitPic()) + '" alt="" draggable="false">';
  const TOY = (name, cls) => '<img class="' + cls + '" src="toys/' + name + '@2x.png" srcset="toys/' + name + "@2x.png 2x, toys/" + name + '@3x.png 3x" alt="" draggable="false">';
  const parcel = (w) => ["bundle", "bundle-sky", "bundle-plum", "bundle-honey"][w.present.g - 1] || "bundle-honey";
  const pins = () => collect([CORE.card(), ...CORE.shelf()]);
  const THING = (g) => window.MONO ? MONO.ofGift(g) : null;
  const CUPT = () => window.MONO ? MONO.thing("cup") : null;
  const moveTxt = (v) => {
    const r = Math.round(v * 10) / 10;
    return { t: (r > 0 ? "+" : r < 0 ? "−" : "") + Math.abs(r).toFixed(1) + "%", c: r > 0 ? "up" : r < 0 ? "dn" : "flat" };
  };
  const presentSaid = (p) => p.k === "gift" ? p.g ? "a present" : "a present of " + unitWord(p.n) : unitWord(p.n);
  let SH = null, CARD = null, SAY = "", LAST = null, GOT = null, GOTT = 0;
  function claim(fn) {
    const a = APP();
    const take = () => {
      CORE.refresh();
      if (eligible()) fn();
    };
    if (a && a.withHearts) a.withHearts(take);
    else take();
  }
  function refresh() {
    if (!CORE.refresh()) return;
    if (window.CHANOMA && CHANOMA.restoreGifts) CHANOMA.restoreGifts(CORE);
    if (SH && SH.up) paint();
    told();
  }
  if (!BENCH) window.addEventListener("storage", (e) => {
    if (e.key === KEY) refresh();
  });
  const BADGERS = [];
  const told = () => {
    const D = window.GLASS && GLASS.door;
    if (D && lastDoor) D.dot(CORE.badge());
    for (const f of BADGERS) {
      try {
        f(CORE.badge());
      } catch (e) {
      }
    }
  };
  function sheet() {
    if (SH) return SH;
    SH = window.GLASS.sheet("koyomi", "This month's stamp card", { fit: true });
    SH.el.classList.add("ky-paper");
    SH.body.innerHTML = ROUGH + '<div class="ky"></div>';
    CARD = SH.body.querySelector(".ky");
    SH.el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-ky]");
      if (!b || !SH.el.contains(b)) return;
      const w = b.dataset.ky;
      if (w === "by") {
        SAY = SAY === "by" ? "" : "by";
        paint();
        return;
      }
      if (w === "prize") {
        SAY = SAY === "prize" ? "" : "prize";
        paint();
        return;
      }
      if (w === "catch") {
        earlier(b);
        return;
      }
      if (w === "stamp") {
        const c = CORE.card(), t = c && nextStamp(c);
        if (t) {
          const el = CARD.querySelector('[data-ky="d:' + t.d + '"]');
          press(t.d, el || b);
        }
        return;
      }
      if (w === "see") {
        seeIt();
        return;
      }
      if (w.indexOf("d:") === 0) press(w.slice(2), b);
    });
    SH.onclose = () => {
      SAY = "";
      GOT = null;
      clearTimeout(GOTT);
      GOTT = 0;
    };
    return SH;
  }
  const reserved = (w) => w.st === "stamped" && !w.seen;
  const nextStamp = (c) => c.wells.find(reserved) || c.wells.find((w) => w.st === "today");
  function press(d, b) {
    if (GOT) return;
    const c = CORE.card();
    if (!c) return;
    const w = c.wells.find((q) => q.d === d);
    if (!w) return;
    if (reserved(w) || w.st === "today" || w.st === "catch") {
      if (GOTT) return;
      const r = b.getBoundingClientRect();
      claim(() => {
        if (!SH.up || GOTT || GOT) return;
        const res = (reserved(w) ? CORE.land : CORE.stamp)(d, r.left + r.width / 2, r.top + r.height / 2);
        if (!res) {
          paint();
          told();
          return;
        }
        LAST = res;
        SAY = (w.st === "catch" ? "late:" : "got:") + d;
        paint();
        seal(d, res);
        told();
      });
      return;
    }
    SAY = SAY === "w:" + d ? "" : "w:" + d;
    paint();
  }
  function earlier(key) {
    if (GOTT || GOT) return;
    const r = key.getBoundingClientRect();
    claim(() => {
      if (GOTT || GOT) return;
      const result = CORE.catchUp(r.left + r.width / 2, r.top);
      if (!result || !result.stamps.length) {
        paint();
        told();
        return;
      }
      const { hearts, stamps } = result;
      LAST = stamps[stamps.length - 1];
      SAY = hearts ? "bundle:" + hearts : "";
      paint();
      const gifts = stamps.flatMap((s) => gets(s.d, s));
      const hero = stamps.find((s) => s.took || s.prize) || LAST;
      seal(hero.d, hero, gifts);
      told();
    });
  }
  function seal(d, res, gifts) {
    const el = CARD && CARD.querySelector('[data-ky="d:' + d + '"]');
    if (!el) return;
    el.classList.add("fresh");
    const t = document.createElement("i");
    t.innerHTML = TOY("seal", "ky-seal");
    const s = t.firstChild;
    s.setAttribute("aria-hidden", "true");
    el.appendChild(s);
    setTimeout(() => {
      if (window.OTO) {
        try {
          OTO.play("tock", { deg: 4 });
        } catch (e) {
        }
      }
    }, 236);
    setTimeout(() => {
      s.remove();
      el.classList.remove("fresh");
    }, 1236);
    const L = gifts || gets(d, res);
    if (!L.length) return;
    if (res.present && res.present.k === "gift") el.classList.add("opened");
    clearTimeout(GOTT);
    GOTT = setTimeout(() => {
      GOTT = 0;
      if (!SH || !SH.up) return;
      GOT = { list: L, i: 0 };
      paint();
    }, 854);
  }
  function gets(d, res) {
    const out = [], c = CORE.card(), w = c && c.wells.find((q) => q.d === d), p = res && res.present;
    if (p && p.k === "gift") {
      const t = res.took ? THING(p.g) : null;
      out.push({ cap: "DAY " + (w ? w.idx : "") + " · A PRESENT", t, pts: t ? 0 : p.n });
    }
    if (res && res.prize) {
      const t = res.prize.took ? CUPT() : null;
      out.push({ cap: "FULL CARD · THE MONTH'S PRIZE", t, pts: t ? 0 : PRIZE });
    }
    return out;
  }
  function seeIt() {
    if (!GOT) return;
    const g = GOT.list[GOT.i];
    if (GOT.i < GOT.list.length - 1) {
      GOT.i++;
      paint();
      return;
    }
    GOT = null;
    if (g && g.t) {
      SH.close();
      return;
    }
    SAY = "";
    paint();
    const k = CARD.querySelector(".ky-card");
    if (k) k.classList.add("back");
  }
  function getHtml() {
    const g = GOT.list[GOT.i], last = GOT.i === GOT.list.length - 1, t = g.t;
    const [day, kind] = g.cap.split(" · "), koi = t && t.pic === "gift-koi";
    let h = '<div class="ky-get" role="group" aria-label="' + esc(t ? "You got " + t.name.toLowerCase() : "You got " + unitWord(g.pts)) + '">';
    h += '<p class="ky-gc">' + esc(day) + (kind ? '<span class="ky-voice"> · ' + esc(kind) + "</span>" : "") + "</p>";
    h += '<span class="ky-halo' + (koi ? " pond" : t ? "" : " pts") + '" aria-hidden="true">' + (t ? TOY(t.pic, "ky-gpic") : HEART("ky-gpic ky-gh")) + "<s></s><s></s><s></s><s></s></span>";
    h += '<b class="ky-gname">' + (t ? esc(t.name) : "× " + g.pts) + "</b>";
    h += '<div id="ky-detail" hidden>' + (t ? esc(t.name) + ". " : "") + '<span class="ky-gline">' + (t ? esc(t.line) : esc(unitWord(g.pts))) + '</span> <span class="ky-gwhere">' + (t ? "In your room now. Find it in Items." : "Added to your hearts.") + "</span></div>";
    h += '<button type="button" class="ky-key" data-ky="see" aria-describedby="ky-detail">' + (!last ? "NEXT" : koi ? "LET IT SWIM" : t ? "SEE IT" : "BACK TO THE CARD") + "</button></div>";
    return h;
  }
  function untilNext() {
    const now = KS() ? KS().clock() : Date.now(), d = new Date(now - TURN), nx = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 5, 0, 0).getTime(), m = Math.max(1, Math.ceil((nx - now) / 6e4));
    return { t: m >= 60 ? Math.floor(m / 60) + " H " + m % 60 + " M" : m + " M", newCard: new Date(nx - TURN).getMonth() !== d.getMonth() };
  }
  function foot(h) {
    if (!SH) return;
    const F = SH.foot;
    F.hidden = !h;
    F.classList.add("ky-ft");
    if (F.__h !== h) {
      F.__h = h;
      F.innerHTML = h;
    }
  }
  const tellNext = () => {
    const e = SH && SH.foot.querySelector(".ky-left b");
    if (e) {
      const u = untilNext();
      if (e.textContent !== u.t) e.textContent = u.t;
    }
  };
  function box(w, mv) {
    const st = reserved(w) ? "today" : w.st, p = w.present, gift = p.k === "gift", T = gift && w.kept ? THING(p.g) : null;
    let cls = "ky-w " + st + (gift ? " gift" : "") + (w.idx % 7 === 0 ? " wide" : "") + (T ? " kept" : "") + (SAY === "w:" + w.d || SAY === "got:" + w.d || SAY === "late:" + w.d ? " sel" : "");
    const pin = photoPin(w);
    let pic, word, label = said(w.d);
    if (st === "stamped") {
      const m = mv(w.d), M = m === null ? null : moveTxt(m);
      if (T) {
        pic = TOY(T.pic, "ky-pic");
        word = '<b class="ky-l">' + esc(T.short) + "</b>";
        label += ", " + T.name.toLowerCase();
      } else if (gift) {
        pic = HEART("ky-pic ky-ph");
        word = '<b class="ky-l">× ' + p.n + "</b>";
        label += ", " + unitWord(p.n);
      } else {
        pic = TOY("heart-gem", "ky-pic ky-heart");
        word = M ? '<b class="ky-l ky-mv ' + M.c + '">' + M.t + "</b>" : '<b class="ky-l">× ' + p.n + "</b>";
      }
      pic += '<i class="ky-ink" style="--r:' + tilt(w.d) + 'deg">' + INK + "</i>";
      label += ", stamped" + (M ? ", your total " + M.t.replace("−", "minus ") : "");
    } else {
      pic = gift ? TOY(parcel(w), "ky-fur ky-pic") : TOY("heart-gem", "ky-pic ky-heart");
      word = '<b class="ky-l">' + (gift ? w.idx % 7 ? "GIFT" : "PRESENT" : "× " + p.n) + "</b>";
      if (reserved(w)) word = '<b class="ky-l">CLAIM</b>';
      label += (reserved(w) ? ", claim" : st === "today" ? ", today, stamp it" : st === "catch" ? ", missed, stamp it" : "") + ", " + presentSaid(p);
    }
    if (pin) {
      cls += " ky-pin";
      pic = TOY(pin.pic, "ky-pic") + (st === "stamped" ? '<i class="ky-ink" aria-hidden="true"></i>' : "");
      if (st !== "stamped" || !word.includes("ky-mv")) word = '<b class="ky-l">PIN</b>';
      label += ", " + pin.name + " photo pin";
    }
    return '<button type="button" class="' + cls + '" data-ky="d:' + w.d + '" aria-label="' + esc(label) + '"><i class="ky-n">' + w.i + "</i>" + pic + word + "</button>";
  }
  function paint() {
    if (!CARD) return;
    if (GOT) {
      SH.el.classList.remove("ky-more");
      const h2 = getHtml();
      if (CARD.__h === h2) return;
      CARD.__h = h2;
      CARD.innerHTML = h2;
      foot("");
      SH.body.scrollTop = 0;
      if (SH.up) CARD.querySelector(".ky-key").focus({ preventScroll: true });
      return;
    }
    const c = CORE.card();
    if (!c) {
      CARD.innerHTML = "";
      CARD.__h = "";
      foot("");
      return;
    }
    const H = holdings(), mv = (d) => H.length ? moveOf(d, H) : null;
    const claimed = c.count - c.wells.filter(reserved).length;
    const name = MONTHS[+c.month.slice(5, 7) - 1].toUpperCase(), won = claimed === c.of || c.cup;
    let h = '<div class="ky-card' + (won ? " full" : "") + '">';
    h += '<div class="ky-head"><b class="ky-mon">' + name + '</b><span class="ky-ct"><i>FULL CARD</i><b><em>' + claimed + "</em> / " + c.of + '</b></span><button type="button" class="ky-prize' + (won ? " won" : "") + `" data-ky="prize" aria-label="The month's prize, a gold cup: ` + (won ? "won" : "a full card earns it") + '">' + TOY("gift-cup", "ky-cup" + (won ? "" : " dim") + (LAST && LAST.prize && LAST.prize.took ? " fresh" : "")) + "</button></div>";
    const W = c.wells.filter((w) => w.idx);
    h += '<div class="ky-rows' + (W.length > 28 ? " r5" : "") + '" role="group">';
    for (let r = 0; r < W.length; r += 7) h += '<div class="ky-row">' + W.slice(r, r + 7).map((w) => box(w, mv)).join("") + "</div>";
    h += "</div></div>";
    const earned = pins();
    h += '<div class="ky-album"><span>Photo pins <b>' + earned.length + " / " + PINS.length + '</b></span><div aria-label="Photo pins for your prints">' + PINS.map((pin) => '<i class="' + (earned.includes(pin) ? "mine" : "") + '" title="' + pin.name + (earned.includes(pin) ? " · ready to use" : "") + '">' + TOY(pin.pic, "") + "</i>").join("") + "</div></div>";
    const due = nextStamp(c);
    const missed = c.wells.filter((w) => w.st === "catch").length;
    if (due) foot('<button type="button" class="ky-key" data-ky="stamp">' + TOY("seal", "ky-kseal") + (reserved(due) ? due.present.k === "gift" ? "CLAIM GIFT" : "CLAIM STAMP" : "STAMP TODAY") + "</button>");
    else if (missed) foot('<button type="button" class="ky-key" data-ky="catch">' + TOY("seal", "ky-kseal") + "STAMP " + missed + (missed === 1 ? " EARLIER DAY" : " EARLIER DAYS") + "</button>");
    else if (!c.past) {
      const u = untilNext();
      foot('<p class="ky-left"><i>' + (u.newCard ? "NEW CARD IN" : "NEXT STAMP IN") + "</i><b></b></p>");
    } else foot("");
    h += '<button type="button" class="ky-say" data-ky="by" aria-live="polite" aria-expanded="' + (SAY === "by") + '">' + sayOf(c) + "</button>";
    const S = CORE.shelf();
    if (S.length) h += '<div class="ky-shelf" role="list" aria-label="Past months">' + S.map((p) => '<span class="ky-old' + (p.full ? " full" : "") + '" role="listitem" aria-label="' + MONTHS[+p.month.slice(5, 7) - 1] + ", " + p.count + " of " + p.of + (p.full ? ", full card" : "") + '"><i class="ky-dots">' + "<i></i>".repeat((new Date(Date.UTC(+p.month.slice(0, 4), +p.month.slice(5, 7) - 1, 1)).getUTCDay() + 6) % 7) + p.wells.map((w) => '<i class="' + (w.st === "stamped" ? "s" : w.st === "before" ? "b" : "o") + '"></i>').join("") + "</i><b>" + MON[+p.month.slice(5, 7) - 1].toUpperCase() + "</b><em>" + p.count + "/" + p.of + "</em></span>").join("") + "</div>";
    if (CARD.__h !== h) {
      CARD.__h = h;
      CARD.innerHTML = h;
    }
    tellNext();
    requestAnimationFrame(() => {
      if (SH) {
        const B = SH.body;
        SH.el.classList.toggle("ky-more", B.scrollHeight > B.clientHeight + 2);
      }
    });
  }
  function sayOf(c) {
    const src = '<i class="ky-dot" aria-hidden="true"></i>Your day · CoinGecko daily closes<span>·</span>Kept on this device';
    if (SAY.startsWith("bundle:")) return '<b class="ky-gw">+' + Number(SAY.slice(7)) + "</b>" + HEART("ky-sh");
    if (SAY === "by") return "Each day's move is worked out from what you hold today and CoinGecko's daily closes.";
    if (SAY === "prize") return c.full && !c.wells.some(reserved) ? "Every day stamped. This card is kept." : "Stamp every day to the end of the month: a gold cup.";
    if ((SAY.indexOf("got:") === 0 || SAY.indexOf("late:") === 0) && LAST && LAST.d === SAY.slice(SAY.indexOf(":") + 1)) {
      const p = LAST.present, late = SAY.indexOf("late:") === 0 ? "A missed day keeps until the month ends" : "";
      const pin = photoPin(c.wells.find((w) => w.d === LAST.d));
      if (pin) return (late ? esc(late) + "<span>·</span>" : "") + pin.name + " pin · Use in Photo<span>+</span>" + p.n + HEART("ky-sh");
      if (p.k === "pts") return (late ? esc(late) + "<span>·</span>" : "") + '<b class="ky-gw">+' + p.n + "</b>" + HEART("ky-sh");
      return late ? esc(late) : src;
    }
    if (SAY.indexOf("w:") === 0) {
      const w = c.wells.find((q) => q.d === SAY.slice(2));
      if (w && w.idx) {
        const T = w.present.k === "gift" && w.kept ? THING(w.present.g) : null;
        const pin = photoPin(w);
        if (pin) return esc(said(w.d) + " · " + pin.name + " photo pin · " + unitWord(w.present.n));
        return esc(said(w.d) + " · " + (w.st === "stamped" ? T ? T.name : "stamped" : presentSaid(w.present)));
      }
    }
    return src;
  }
  function open() {
    if (!window.GLASS || !eligible()) return false;
    CORE.refresh();
    CORE.arrive();
    sheet();
    SAY = "";
    GOT = null;
    paint();
    SH.open(null, { cascade: [CARD] });
    if (CORE.owe) claim(() => CORE.settle(innerWidth / 2, innerHeight / 2));
    return true;
  }
  let lastDay = "", lastBadge = null, ARRIVED = false, HOPPED = false, lastDoor = null;
  function door(on, due) {
    const D = window.GLASS && GLASS.door;
    if (!D) return;
    if (on !== lastDoor) {
      lastDoor = on;
      D.press(on ? () => {
        open();
      } : null);
      D.show(on);
    }
    D.dot(on && due);
    if (on && ARRIVED && !HOPPED && !document.documentElement.classList.contains("hj-hold") && !(GLASS.sheetUp && GLASS.sheetUp())) {
      HOPPED = true;
      setTimeout(() => {
        if (!(GLASS.sheetUp && GLASS.sheetUp())) D.hop();
      }, 1618);
    }
  }
  function tick() {
    if (!eligible()) {
      door(false, false);
      if (lastBadge !== false) {
        lastBadge = false;
        told();
      }
      return;
    }
    const fresh = CORE.arrive(), t = CORE.today();
    if (fresh) ARRIVED = true;
    if (fresh || t !== lastDay) {
      lastDay = t;
      if (SH && SH.up) paint();
    }
    if (SH && SH.up) tellNext();
    if (CORE.owe) claim(() => CORE.settle(innerWidth / 2, 89));
    const b = CORE.badge();
    door(true, b);
    if (b !== lastBadge) {
      lastBadge = b;
      told();
    }
  }
  if (!BENCH) setInterval(tick, PHI * 1e3);
  else setInterval(tick, 300);
  return {
    open,
    tick,
    paint,
    pins,
    refresh,
    state: () => CORE.state(),
    badge: () => CORE.badge(),
    gifts: () => CORE.gifts(),
    onBadge: (fn) => {
      BADGERS.push(fn);
    },
    get up() {
      return !!(SH && SH.up);
    },
    get core() {
      return CORE;
    },
    make,
    dayKey,
    presentOf,
    moveOf,
    seeds,
    KEY
  };
})();
if (typeof module !== "undefined" && module.exports) module.exports = KOYOMI;
