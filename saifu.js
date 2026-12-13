var SAIFU = (function() {
  "use strict";
  const KEY = "folio.saifu.v1", MAX = 5;
  const ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
  const found = new Map();
  const shown = [];
  const hooks = [];
  let cur = null, addr = "", sht = "", busy = "", kept = "", off = null;
  const api = { name: "", address: "", busy: "", n: 0, list: shown };
  const label = (s) => String(s).replace(/[^A-Za-z0-9 ._-]/g, "").trim().slice(0, 12).toUpperCase() || "WALLET";
  const isSol = (w) => !!w && typeof w.name === "string" && !!w.features && !!w.features["standard:connect"] && typeof w.features["standard:connect"].connect === "function" && Array.isArray(w.chains) && w.chains.some((c) => typeof c === "string" && c.indexOf("solana:") === 0);
  const first = (w) => /^solflare/i.test(w.name) ? 0 : 1;
  const valid = (address) => typeof address === "string" && ADDR.test(address) && (!window.NETWORKS || NETWORKS.address(address) === "solana");
  function pick(list) {
    let fallback = null;
    for (const q of list || []) {
      if (!q || !valid(q.address)) continue;
      if (!q.chains?.length) fallback ||= q;
      else if (q.chains.some((c) => typeof c === "string" && c.startsWith("solana:"))) return q;
    }
    return fallback;
  }
  async function approved(w, quiet) {
    let changed, signal, unsubscribe, timer;
    const ready = new Promise((resolve) => {
      signal = resolve;
    });
    try {
      try {
        unsubscribe = w.features["standard:events"]?.on("change", (e) => {
          if (e?.accounts && (changed = pick(e.accounts))) signal();
        });
      } catch {
      }
      const reply = await w.features["standard:connect"].connect(quiet ? { silent: true } : void 0);
      const account = pick(reply?.accounts) || changed || pick(w.accounts);
      if (account || quiet) return account;
      const phantomKey = () => {
        if (w.name !== "Phantom") return null;
        const provider = window.phantom?.solana;
        if (!provider?.isPhantom || !provider.isConnected) return null;
        const address = provider.publicKey?.toString();
        return valid(address) ? { address } : null;
      };
      const key = phantomKey();
      if (key) return key;
      await Promise.race([ready, new Promise((resolve) => {
        timer = setTimeout(resolve, 1800);
      })]);
      return changed || pick(w.accounts) || phantomKey();
    } finally {
      clearTimeout(timer);
      try {
        unsubscribe?.();
      } catch {
      }
    }
  }
  const mark = (w) => typeof w.icon === "string" && w.icon.length < 3e5 && /^data:image\/(svg\+xml|png|webp|gif|jpeg);base64,/.test(w.icon) ? w.icon : "";
  function tell(what) {
    api.name = cur ? label(cur.name) : "";
    api.address = addr;
    api.busy = busy;
    api.n++;
    for (let i = 0; i < hooks.length; i++) {
      try {
        hooks[i](what);
      } catch (e) {
      }
    }
  }
  function shelve() {
    const all = Array.from(found.values()).sort((a, b) => first(a) - first(b));
    shown.length = 0;
    for (let i = 0; i < all.length && i < MAX; i++) shown.push({ name: all[i].name, label: label(all[i].name), icon: mark(all[i]) });
  }
  function add(w) {
    if (!isSol(w) || found.has(w.name)) return;
    found.set(w.name, w);
    shelve();
    tell("found");
    if (w.name === kept && !cur && !busy) connect(w.name, true);
  }
  function drop(w) {
    if (!w || found.get(w.name) !== w) return;
    found.delete(w.name);
    shelve();
    if (cur === w) let_go(false);
    else tell("lost");
  }
  const door = { register() {
    const ws = Array.prototype.slice.call(arguments);
    ws.forEach(add);
    return () => ws.forEach(drop);
  } };
  function keep(name) {
    kept = name;
    try {
      localStorage.setItem(KEY, JSON.stringify({ v: 1, name }));
    } catch (e) {
    }
  }
  function forget() {
    kept = "";
    try {
      localStorage.removeItem(KEY);
    } catch (e) {
    }
  }
  function hold(w, s) {
    cur = w;
    addr = s;
    sht = s.slice(0, 4) + "…" + s.slice(-4);
    const ev = w.features["standard:events"];
    if (ev && typeof ev.on === "function") {
      try {
        off = ev.on("change", (c) => {
          if (cur !== w || !c || !c.accounts) return;
          const a = pick(c.accounts), s2 = a ? a.address : "";
          if (!ADDR.test(s2)) let_go(false);
          else if (s2 !== addr) {
            addr = s2;
            sht = s2.slice(0, 4) + "…" + s2.slice(-4);
            tell("changed");
          }
        });
      } catch (e) {
        off = null;
      }
    }
  }
  function let_go(ask) {
    const w = cur;
    if (typeof off === "function") {
      try {
        off();
      } catch (e) {
      }
    }
    off = null;
    cur = null;
    addr = "";
    sht = "";
    forget();
    tell("gone");
    const d = ask && w && w.features["standard:disconnect"];
    if (d && typeof d.disconnect === "function") {
      try {
        Promise.resolve(d.disconnect()).catch(() => {
        });
      } catch (e) {
      }
    }
  }
  function connect(name, quiet) {
    const w = found.get(name);
    if (!w || busy) return Promise.resolve(false);
    busy = name;
    tell("busy");
    return approved(w, quiet).then((account) => {
      const s = found.get(name) === w && account ? account.address : "";
      busy = "";
      if (!ADDR.test(s)) {
        tell(quiet ? "quiet" : "refused");
        return false;
      }
      if (cur && cur !== w) let_go(true);
      if (cur === w && typeof off === "function") {
        try {
          off();
        } catch {
        }
        off = null;
      }
      hold(w, s);
      keep(name);
      tell("connected");
      return true;
    }, () => {
      busy = "";
      tell(quiet ? "quiet" : "refused");
      return false;
    });
  }
  api.connect = (name) => connect(name, false);
  api.disconnect = () => {
    if (cur) let_go(true);
  };
  api.short = () => sht;
  api.on = (fn) => {
    hooks.push(fn);
  };
  api.sign = (bytes) => {
    const w = cur, f = w && w.features["solana:signTransaction"], a = w && Array.prototype.find.call(w.accounts || [], (q) => q && q.address === addr);
    if (!f || typeof f.signTransaction !== "function" || !a || !(bytes instanceof Uint8Array) || !bytes.length) return Promise.reject(new Error(w ? "this wallet cannot sign a transaction" : "no wallet is connected"));
    let p;
    try {
      p = Promise.resolve(f.signTransaction({ account: a, transaction: bytes, chain: "solana:mainnet" }));
    } catch (e) {
      p = Promise.reject(e);
    }
    return p.then((r) => {
      const o = Array.isArray(r) ? r[0] : r, s = o && o.signedTransaction;
      if (cur !== w || !s || !s.length) throw new Error("the wallet did not sign");
      return s instanceof Uint8Array ? s : Uint8Array.from(s);
    });
  };
  api.canSign = () => {
    const f = cur && cur.features["solana:signTransaction"];
    return !!f && typeof f.signTransaction === "function" && !!addr;
  };
  api.signs = (v) => {
    const f = cur && cur.features["solana:signTransaction"], s = f && f.supportedTransactionVersions;
    try {
      return !!s && (typeof s.has === "function" ? s.has(v) : Array.prototype.indexOf.call(s, v) >= 0);
    } catch (e) {
      return false;
    }
  };
  try {
    const o = JSON.parse(localStorage.getItem(KEY) || "null");
    if (o && o.v === 1 && typeof o.name === "string") kept = o.name;
  } catch (e) {
  }
  try {
    window.addEventListener("wallet-standard:register-wallet", (e) => {
      try {
        if (typeof e.detail === "function") e.detail(door);
      } catch (err) {
      }
    });
    window.dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: door }));
  } catch (e) {
  }
  return api;
})();
