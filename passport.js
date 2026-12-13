var PASSPORT = (function() {
  "use strict";
  const CATS = ["bitcoin", "ethereum", "solana", "hyperliquid", "dogecoin", "bonk"];
  const HEARTS = "folio.hearts.v1", MAX = 256 * 1024;
  const invalid = "Choose a valid CoinMeow room file. Nothing changed.";
  const storage = "Couldn’t save on this device. Check browser storage and try again.";
  const conflict = "This room has progress missing from the file. Your room is unchanged.";
  const changed = "Your room changed. Choose the file again for a fresh preview.";
  const check = (ok, why = invalid) => {
    if (!ok) throw new Error(why);
  };
  const object = (v) => v && typeof v === "object" && !Array.isArray(v);
  const fields = (v, keys) => object(v) && Object.keys(v).length === keys.length && keys.every((k) => Object.hasOwn(v, k));
  const uint = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
  const covers = (a, b) => b.every((x) => a.includes(x));
  const list = (a, max, test) => Array.isArray(a) && a.length <= max && new Set(a).size === a.length && a.every(test);
  const iso = (d) => typeof d === "string" && /^20\d\d-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
  const today = () => KOYOMI.dayKey(Date.now());
  const petDay = (d) => d.split("-").map(Number).join("-");
  function validate(file, limit = KOYOMI.dayKey(Date.now() + 864e5)) {
    check(fields(file, ["format", "version", "hearts", "day", "limits", "calendar"]) && file.format === "CoinMeow" && file.version === 1 && uint(file.hearts, 1e7));
    check(iso(file.day) && file.day <= limit && Array.isArray(file.limits) && file.limits.length === CATS.length && file.limits.every((n) => uint(n, 3)) && file.limits.reduce((a, b) => a + b, 0) <= file.hearts);
    const book = file.calendar;
    check(fields(book, ["v", "months", "owe", "welcome"]) && book.v === 1 && book.owe === 0 && ["first", "given", "owed", "had"].includes(book.welcome) && object(book.months));
    const months = Object.entries(book.months);
    check(months.length <= 240 && book.welcome === "first" === !months.length);
    for (const [month, card] of months) {
      const keys = ["first", "stamped", "seen", "gifts", "kept", "prize", "cup"];
      if (card?.welcome !== void 0) keys.push("welcome");
      check(fields(card, keys) && iso(card.first) && card.first.slice(0, 7) === month);
      const belongs = (d) => iso(d) && d.startsWith(month) && d >= card.first;
      const gift = (n) => uint(n, 4) && n > 0;
      check(list(card.stamped, 31, (d) => belongs(d) && d <= file.day) && card.stamped[0] === card.first && list(card.seen, 31, (d) => card.stamped.includes(d)) && list(card.gifts, 4, gift) && list(card.kept, 4, (n) => card.gifts.includes(n)) && uint(card.prize, 1) && uint(card.cup, card.prize));
      check(card.welcome === void 0 || belongs(card.welcome));
      const gifts = [];
      let next = card.welcome ? 2 : 1;
      const last = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate();
      const start = +card.first.slice(-2);
      for (let i = start; i <= last; i++) {
        const d = month + "-" + String(i).padStart(2, "0");
        const g = d === card.welcome ? 1 : (i - start + 1) % 7 === 0 ? next++ : 0;
        if (g && g <= 4 && card.seen.includes(d)) gifts.push(g);
      }
      check(covers(gifts, card.gifts) && covers(card.gifts, gifts) && (!card.prize || card.seen.length === last - start + 1));
    }
    return file;
  }
  function snapshot() {
    const h = window.__APP.hearts, day = today();
    return validate({
      format: "CoinMeow",
      version: 1,
      hearts: h.n,
      day,
      limits: CATS.map((k) => h.day === petDay(day) ? h.today[k] || 0 : 0),
      calendar: KOYOMI.core.book
    });
  }
  async function readFile(file) {
    check(file.size > 0 && file.size <= MAX);
    return validate(JSON.parse(await file.text()));
  }
  function download() {
    const data = snapshot();
    const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
    check(blob.size <= MAX, "This room is too large to save.");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "CoinMeow-room-" + data.day + ".json";
    document.body.append(a);
    try {
      a.click();
    } finally {
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 3e4);
    }
  }
  function compare(local, file, firstDay) {
    check(file.hearts >= local.hearts, conflict);
    const cards = Object.entries(local.calendar.months);
    for (const [month, c] of cards) {
      if (cards.length === 1 && c.first === firstDay && c.welcome === c.first && c.stamped.length === 1 && !c.seen.length) continue;
      const r = file.calendar.months[month];
      check(r && r.first === c.first && r.welcome === c.welcome && r.prize >= c.prize && r.cup >= c.cup && ["stamped", "seen", "gifts", "kept"].every((k) => covers(r[k], c[k])), conflict);
    }
    const limits = local.limits.map((n, i) => Math.max(n, file.day === local.day ? file.limits[i] : 0));
    check(limits.reduce((a, b) => a + b, 0) <= file.hearts, conflict);
    const same = local.hearts === file.hearts && limits.every((n, i) => n === local.limits[i]) && local.calendar.welcome === file.calendar.welcome && cards.length === Object.keys(file.calendar.months).length && cards.every(([month, c]) => {
      const r = file.calendar.months[month];
      return r && r.first === c.first && r.welcome === c.welcome && r.prize === c.prize && r.cup === c.cup && ["stamped", "seen", "gifts", "kept"].every((k) => r[k].length === c[k].length && covers(r[k], c[k]));
    });
    return { local, limits, same };
  }
  function plan(file) {
    return compare(snapshot(), file, KOYOMI.core.today());
  }
  function continues(previous, next) {
    if (!previous) return true;
    try {
      compare(previous, next);
      return previous.day < next.day || previous.day === next.day && previous.limits.every((n, i) => n <= next.limits[i]);
    } catch (_) {
      return false;
    }
  }
  function commit(file, preview) {
    check(!GLASS.BENCH, "Restore is unavailable in preview mode.");
    KOYOMI.core.refresh();
    const { local, limits } = plan(file);
    check(JSON.stringify(local) === preview, changed);
    check(saved(), storage);
    const oldH = localStorage.getItem(HEARTS), oldC = localStorage.getItem(KOYOMI.KEY);
    const h = JSON.parse(oldH);
    check(h?.v === 1 && h.n === local.hearts && object(h.cats), storage);
    if (h.day !== petDay(local.day)) {
      h.day = petDay(local.day);
      h.cats = {};
    }
    limits.forEach((n, i) => {
      if (n) h.cats[CATS[i]] = n;
    });
    h.n = file.hearts;
    const writes = [[HEARTS, oldH, JSON.stringify(h)], [KOYOMI.KEY, oldC, JSON.stringify(file.calendar)]];
    const done = [];
    try {
      for (const entry of writes) {
        const [key, before, after] = entry;
        if (before === after) continue;
        localStorage.setItem(key, after);
        done.push(entry);
        check(localStorage.getItem(key) === after, storage);
      }
    } catch (_) {
      for (const [key, before] of done.reverse()) {
        if (before === null) localStorage.removeItem(key);
        else localStorage.setItem(key, before);
      }
      throw new Error(storage);
    }
    location.reload();
  }
  function saved() {
    try {
      const h = JSON.parse(localStorage.getItem(HEARTS)), live = window.__APP.hearts;
      if (h?.v !== 1 || h.n !== live.n || h.day !== live.day || JSON.stringify(h.cats) !== JSON.stringify(live.today)) return false;
      const book = KOYOMI.core.book, raw = localStorage.getItem(KOYOMI.KEY);
      if (raw === null) return !Object.keys(book.months).length;
      const current = JSON.stringify(book);
      return raw === current || JSON.parse(raw)?.v === 1 && JSON.stringify(KOYOMI.make({ store: { getItem: () => raw } }).book) === current;
    } catch (_) {
      return false;
    }
  }
  function mount() {
    const glass = document.getElementById("glass");
    if (!glass || !window.__APP || !window.KOYOMI || GLASS.BENCH) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "room-local";
    button.innerHTML = '<span></span><svg aria-hidden="true" viewBox="0 0 20 20"><path d="M10 2v10m-4-4 4 4 4-4M3 13v4h14v-4"/></svg>';
    button.onclick = () => open();
    button.hidden = true;
    glass.append(button);
    function update() {
      const ok = saved(), label = ok ? "On this device" : "Not saved";
      button.hidden = false;
      button.firstChild.textContent = ok ? "Save game" : label;
      button.classList.toggle("rp-wide-count", window.__APP.hearts.n >= 1e3);
      button.setAttribute("aria-label", "Save game. " + label + ". Back up or restore");
      button.classList.toggle("rp-warning", !ok);
      const row = document.querySelector(".room-carry");
      if (row) {
        row.querySelector("small").textContent = ok ? "On this device" : "Not saved · Back up now";
        row.classList.toggle("rp-warning", !ok);
      }
    }
    Promise.resolve(window.__APP.withHearts(update)).catch(update);
    if (GLASS.hearts.el) new MutationObserver(update).observe(GLASS.hearts.el, { attributeFilter: ["aria-label"] });
    KOYOMI.onBadge(update);
    GLASS.onSheet((name) => {
      if (!name || name === "you") update();
    });
    window.addEventListener("storage", (e) => {
      if (!e.key || e.key === HEARTS || e.key === KOYOMI.KEY) update();
    });
  }
  if (typeof document !== "undefined") document.addEventListener("DOMContentLoaded", mount);
  let sheet;
  function open(back, backLabel) {
    if (!sheet) sheet = build();
    sheet.reset(back, backLabel);
    sheet.open();
  }
  function build() {
    const s = GLASS.sheet("passport", "Game backup", { fit: true });
    s.el.classList.add("passport");
    s.head.insertAdjacentHTML("beforeend", '<button class="rp-back k-press" type="button">Wallet</button>');
    s.body.innerHTML = `
      <div class="rp-heading"><img class="rp-parcel" src="toys/bundle-sky@3x.png" alt="">
      <h2 tabindex="-1"></h2></div>
      <p class="rp-copy"></p>
      <div class="rp-stats"></div>
      <div class="ac-cloud" hidden></div>
      <p class="rp-note" role="status"></p>
      <input type="file" hidden accept=".json,application/json" aria-label="CoinMeow game backup (.json)">`;
    s.foot.hidden = false;
    s.foot.innerHTML = `<div class="rp-actions">
        <button type="button" class="rp-main k-press"></button>
        <button type="button" class="rp-alt k-press"></button>
      </div>`;
    const find = (q) => s.el.querySelector(q);
    const title = find("h2"), note = find(".rp-note"), stats = find(".rp-stats");
    const main = find(".rp-main"), alt = find(".rp-alt"), picker = find("input"), host = find(".ac-cloud");
    let pending, reviewing, back, revision = 0;
    const summary = (data) => {
      const cards = Object.values(data.calendar.months);
      const counts = [
        data.hearts,
        cards.reduce((n, c) => n + c.seen.length, 0),
        cards.reduce((n, c) => n + c.kept.length + c.cup, 0)
      ];
      stats.innerHTML = ["heart", "stamp", "gift"].map((label, i) => '<span><img alt="" src="toys/' + ["heart-gem", "seal", "gift-koi"][i] + '@2x.png"><b>' + counts[i].toLocaleString() + "</b>" + label + (counts[i] === 1 ? "" : "s") + "</span>").join("");
    };
    function render(file, message) {
      revision++;
      pending = null;
      reviewing = !!file;
      main.disabled = false;
      title.textContent = file ? "Restore this room?" : "Game backup";
      find(".rp-parcel").src = "toys/" + (file ? "bundle-open" : "bundle-sky") + "@3x.png";
      const localSave = saved();
      find(".rp-copy").classList.toggle("rp-warning", !localSave);
      find(".rp-copy").textContent = !localSave ? "Progress may be lost when you leave. Back up now." : file ? "Game backup from " + (new Date(file.day + "T12:00")).toLocaleDateString(void 0, { month: "short", day: "numeric", year: "numeric" }) : "Your game saves in this browser.";
      main.textContent = file ? "Confirm restore" : "Save .json";
      alt.textContent = file ? "Cancel" : "Restore";
      note.textContent = message || "Move progress with a .json file. Wallets, balances and trades stay here.";
      stats.hidden = false;
      try {
        const data = file || snapshot();
        summary(data);
        if (file) {
          const { local, same } = plan(file);
          if (!localSave) {
            note.textContent = storage;
            main.disabled = true;
          } else if (same) {
            note.textContent = "This progress is already here. Nothing changed.";
            main.disabled = true;
          } else {
            pending = { file, preview: JSON.stringify(local) };
            note.textContent = "You have " + local.hearts + (local.hearts === 1 ? " heart" : " hearts") + " here. Restore to " + file.hearts + " and reload the room?";
          }
        }
      } catch (e) {
        main.disabled = true;
        if (!file) stats.hidden = true;
        note.textContent = e.message === conflict ? conflict : "Couldn’t read your progress. Try reopening the room.";
      }
      host.hidden = true;
      host.replaceChildren();
      s.el.classList.remove("with-cloud");
      if (!file && !message && window.ACCOUNT && !GLASS.BENCH) {
        const id = revision;
        ACCOUNT.mount(
          host,
          { validate, plan, saved, snapshot, continues, preview: render },
          () => s.up && revision === id
        ).catch(() => {
          if (revision === id) host.hidden = true;
        });
      }
      s.body.scrollTop = 0;
      if (s.up) title.focus({ preventScroll: true });
    }
    s.reset = (returnToWallet, backLabel) => {
      back = returnToWallet || (() => s.close());
      find(".rp-back").textContent = backLabel || (returnToWallet ? "Wallet" : "Room");
      render();
    };
    s.back = () => reviewing ? render() : back();
    s.onclose = () => {
      revision++;
      pending = null;
      host.replaceChildren();
    };
    find(".rp-back").onclick = () => back();
    alt.onclick = () => {
      if (reviewing) render();
      else {
        picker.value = "";
        picker.click();
      }
    };
    picker.onchange = async () => {
      const file = picker.files[0], id = ++revision;
      picker.value = "";
      if (!file) return;
      try {
        const data = await readFile(file);
        if (s.up && id === revision) render(data);
      } catch (_) {
        if (s.up && id === revision) render(null, invalid);
      }
    };
    main.onclick = async () => {
      if (!pending) {
        try {
          download();
          note.textContent = "Check Downloads for your room file. Choose Restore on your new device.";
        } catch (_) {
          note.textContent = "Couldn’t download your room. Check downloads and try again.";
        }
        return;
      }
      const id = revision, { file, preview } = pending;
      main.disabled = true;
      try {
        await window.__APP.withHearts(() => {
          if (id === revision && s.up) commit(file, preview);
        });
      } catch (e) {
        if (id === revision) render(null, [changed, conflict].includes(e.message) ? e.message : storage);
      }
    };
    return s;
  }
  if (typeof module !== "undefined" && module.exports) module.exports = { readFile, snapshot, plan, commit, saved, validate, continues };
  return { open };
})();
