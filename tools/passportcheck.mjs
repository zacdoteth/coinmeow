import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import calendar from "../koyomi.js";
const script = readFileSync(new URL("../passport.js", import.meta.url), "utf8");
const hearts = "folio.hearts.v1", book = calendar.KEY;
const now = "2026-12-03";
class Clock extends Date {
  static now() {
    return Date.parse(now + "T12:00:00");
  }
}
function room() {
  const records = new Map(), KOYOMI = { ...calendar };
  const storage = {
    getItem(k) {
      return records.get(k) ?? null;
    },
    setItem(k, v) {
      records.set(k, v);
    },
    removeItem(k) {
      records.delete(k);
    }
  };
  const live = { n: 4, day: "2026-12-3", today: { solana: 3, privateCat: 1 } };
  const app = { hearts: live, wallet: { address: "privateAddress" } };
  const env = {
    module: { exports: {} },
    KOYOMI,
    window: { __APP: app },
    Date: Clock,
    localStorage: storage,
    GLASS: { BENCH: false },
    location: { reload() {
      env.reloads++;
    } },
    reloads: 0
  };
  runInNewContext(script, env);
  function arrive(day) {
    const core = KOYOMI.core = calendar.make({
      store: storage,
      now: () => Date.parse(day + "T12:00:00"),
      eligible: () => true,
      give: () => true,
      emit: (_, d) => ({ ...d, took: true })
    });
    core.arrive();
    return core;
  }
  storage.setItem(hearts, JSON.stringify({ v: 1, n: live.n, day: live.day, cats: live.today, wait: 5 }));
  storage.setItem("folio.watch.v1", "privateAddress");
  return { ...env.module.exports, arrive, records, storage, live, env };
}
function backup() {
  const source = room();
  for (const day of ["2026-10-31", "2026-11-30", now]) source.arrive(day).land(day);
  source.live.n = 22;
  source.live.today = { bitcoin: 1, solana: 2, privateCat: 2 };
  return structuredClone(source.snapshot());
}
const file = (data) => new Blob([JSON.stringify(data)]);
test("export contains only game data and round-trips real calendar rewards", async () => {
  const data = backup();
  assert.doesNotMatch(JSON.stringify(data), /private|bitcoin|solana|wait|wallet/i);
  assert.deepEqual(data.limits, [1, 0, 2, 0, 0, 0]);
  assert.equal(data.calendar.months["2026-10"].cup, 1);
  assert.deepEqual(structuredClone(await room().readFile(file(data))), data);
});
test("reject malformed, oversized, unexpected or impossible file contents before writes", async () => {
  const r = room(), before = new Map(r.records);
  await assert.rejects(r.readFile(new Blob(["{"])));
  await assert.rejects(r.readFile({ size: 262145, text: () => JSON.stringify(backup()) }));
  const bad = [
    (d) => d.version++,
    (d) => d.format = "Other",
    (d) => d.address = "x",
    (d) => d.hearts = -1,
    (d) => d.hearts = 0.5,
    (d) => d.hearts = 1e20,
    (d) => d.hearts = 2,
    (d) => d.day = "2026-02-30",
    (d) => d.limits.pop(),
    (d) => d.limits[0] = 4,
    (d) => d.limits[0] = "1",
    (d) => d.calendar.owe = 1,
    (d) => d.calendar.v++,
    (d) => d.calendar.months = JSON.parse('{"__proto__":{}}'),
    (_, c) => c.kept = [2],
    (_, c) => c.seen = [],
    (_, c) => c.stamped.push(c.first),
    (_, c) => c.gifts = [],
    (_, c) => c.extra = true,
    (_, c) => c.cup = 2,
    (_, c) => c.welcome = "2026-10-30",
    (_, c) => c.first = "2026-10-32"
  ];
  for (const edit of bad) {
    const d = backup();
    edit(d, d.calendar.months["2026-10"]);
    await assert.rejects(r.readFile(file(d)), /valid CoinMeow/, String(edit));
  }
  assert.deepEqual(r.records, before);
});
test("restore preserves higher limits, local rewards and unrelated records without adding totals", () => {
  const r = room(), data = backup();
  r.arrive(now);
  const { local } = r.plan(data);
  r.commit(data, JSON.stringify(local));
  assert.equal(r.env.reloads, 1);
  assert.deepEqual(JSON.parse(r.records.get(hearts)), {
    v: 1,
    n: 22,
    day: "2026-12-3",
    cats: { solana: 3, bitcoin: 1, privateCat: 1 },
    wait: 5
  });
  assert.equal(r.records.get("folio.watch.v1"), "privateAddress");
  assert.deepEqual(JSON.parse(r.records.get(book)), data.calendar);
  r.live.n = 22;
  r.live.today.bitcoin = 1;
  r.arrive(now);
  assert.equal(r.plan(data).same, true);
  assert.equal(r.saved(), true);
});
test("protect progress since preview, older totals, incompatible days and existing claims", () => {
  const r = room(), data = backup(), core = r.arrive(now);
  const preview = JSON.stringify(r.plan(data).local);
  const before = new Map(r.records);
  r.live.n++;
  assert.throws(() => r.commit(data, preview), /changed/);
  assert.throws(() => r.plan({ ...data, hearts: 4 }), /progress missing/);
  assert.throws(() => r.plan({ ...data, hearts: 5, limits: [3, 0, 0, 0, 0, 0] }), /progress missing/);
  assert.deepEqual([...r.plan({ ...data, day: "2026-12-02" }).limits], [0, 0, 3, 0, 0, 0]);
  assert.deepEqual(r.records, before);
  core.land(now);
  delete data.calendar.months["2026-12"];
  assert.throws(() => r.plan(data), /progress missing/);
});
test("failed or silent writes roll back both records and never reload", () => {
  for (const key of [hearts, book]) for (const silent of [true, false]) {
    const r = room(), data = backup();
    r.arrive(now);
    const before = new Map(r.records), write = r.storage.setItem;
    r.storage.setItem = (k, v) => {
      if (k !== key) return write(k, v);
      if (!silent) throw Error("quota");
    };
    assert.throws(() => r.commit(data, JSON.stringify(r.plan(data).local)), /storage/);
    assert.deepEqual(r.records, before);
    assert.equal(r.env.reloads, 0);
  }
});
test("unsaved hearts, stamps and blocked reads warn without disabling an in-memory backup", () => {
  const r = room(), core = r.arrive(now);
  assert.equal(r.saved(), true);
  r.live.n++;
  assert.equal(r.saved(), false);
  r.live.n--;
  r.storage.setItem = () => {
    throw Error("quota");
  };
  core.land(now);
  assert.equal(r.saved(), false);
  r.storage.getItem = () => {
    throw Error("blocked");
  };
  assert.equal(r.saved(), false);
  assert.deepEqual(r.snapshot().calendar.months["2026-12"].seen, [now]);
});
test("recognize older cards, and refuse to overwrite a room when storage becomes unreadable", () => {
  const r = room(), data = backup();
  r.arrive(now);
  const legacy = JSON.parse(r.records.get(book));
  delete legacy.months["2026-12"].kept;
  r.records.set(book, JSON.stringify(legacy));
  r.arrive(now);
  assert.equal(r.saved(), true);
  const before = new Map(r.records), preview = JSON.stringify(r.plan(data).local);
  r.storage.getItem = () => {
    throw Error("blocked");
  };
  assert.throws(() => r.commit(data, preview), /storage/);
  assert.deepEqual(r.records, before);
  assert.equal(r.env.reloads, 0);
});
