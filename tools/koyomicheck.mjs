process.env.TZ = "Asia/Bangkok";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
const require = createRequire(import.meta.url);
const K = require(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "koyomi.js"));
let fails = 0, n = 0;
const ok = (c, what) => {
  n++;
  if (c) console.log("  ok   " + what);
  else {
    fails++;
    console.log("  FAIL " + what);
  }
};
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const at = (s) => new Date(s).getTime();
function rig(o = {}) {
  const R = { t: at(o.t || "2026-12-10T09:00:00+07:00"), eligible: o.eligible !== void 0 ? o.eligible : true, paid: [], events: [], writes: 0, mem: o.mem || (o.fresh ? {} : { [K.KEY]: JSON.stringify({ v: 1, months: {}, welcome: "had" }) }), took: o.took || false, door: o.door !== void 0 ? o.door : true };
  const store = { getItem: (k) => k in R.mem ? R.mem[k] : null, setItem: (k, v) => {
    R.writes++;
    R.mem[k] = v;
  } };
  R.C = K.make({
    store,
    bench: !!o.bench,
    seed: o.seed || null,
    at: o.at || null,
    kept: !!o.kept,
    now: () => R.t,
    eligible: () => R.eligible,
    give: (n2) => {
      if (!R.door) return false;
      R.paid.push(n2);
      return true;
    },
    emit: (name, d) => {
      R.events.push([name, Object.assign({}, d)]);
      if (R.took) d.took = true;
      return d;
    }
  });
  R.sum = () => R.paid.reduce((a, b) => a + b, 0);
  return R;
}
console.log("THE DAY turns at 05:00 local");
ok(K.dayKey(at("2026-12-10T04:59:59+07:00")) === "2026-12-09", "04:59 on 10 Dec is still the 9th");
ok(K.dayKey(at("2026-12-10T05:00:00+07:00")) === "2026-12-10", "05:00 on 10 Dec is the 10th");
ok(K.dayKey(at("2027-01-01T03:00:00+07:00")) === "2026-12-31", "03:00 on New Year's morning is still the 31st");
ok(K.daysIn("2026-12") === 31 && K.daysIn("2027-02") === 28 && K.daysIn("2028-02") === 29, "months know their length (and a leap February)");
console.log("THE PRESENTS: 1 · 1 · 2 · 2 · 3 · 3, then a bundle on the 7th, 14th, 21st and 28th");
ok(eq([1, 2, 3, 4, 5, 6].map((i) => K.presentOf(i).n), [1, 1, 2, 2, 3, 3]) && eq([8, 9, 10, 11, 12, 13].map((i) => K.presentOf(i).n), [1, 1, 2, 2, 3, 3]), "the week rises, and rises again");
ok(eq([7, 14, 21, 28].map((i) => K.presentOf(i)), [{ k: "gift", g: 1, n: 5 }, { k: "gift", g: 2, n: 8 }, { k: "gift", g: 3, n: 13 }, { k: "gift", g: 4, n: 21 }]), "bundles 1 · 2 · 3 · 4 (5 · 8 · 13 · 21 points until the room answers)");
console.log("A NEW CARD comes with its first stamp already in");
{
  const R = rig();
  ok(R.C.state() === null && R.C.badge() === false, "before the first arrival there is no card yet");
  ok(R.C.arrive() === true, "the first visit of the month begins a card");
  const s = R.C.state();
  ok(s.first === "2026-12-10" && eq(s.stamped, ["2026-12-10"]) && s.count === 1 && s.of === 22, "first 10 Dec, today stamped: 1 OF 22");
  ok(R.sum() === 0 && R.C.badge() === true && eq(R.C.unseen(), ["2026-12-10"]), "its present waits to be SEEN landing (the dot is on)");
  const L = R.C.land("2026-12-10");
  ok(L && L.present.n === 1 && R.sum() === 1, "seen landing, it pays its present: 1");
  ok(R.C.land("2026-12-10") === null && R.sum() === 1, "and never twice");
  ok(R.C.badge() === false, "the dot goes out: today is stamped and seen");
  ok(R.C.arrive() === false, "a second arrival the same month begins nothing");
  ok(R.C.stamp("2026-12-10") === null, "today cannot be stamped twice");
}
console.log("CATCH-UP: every finished day of the month from your first on stays stampable");
{
  const R = rig({ t: "2026-12-03T10:00:00+07:00" });
  R.C.arrive();
  R.C.land("2026-12-03");
  R.t = at("2026-12-09T08:00:00+07:00");
  const s = R.C.state();
  ok(eq(s.stampable, ["2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09"]), "away six days: all six still there (nothing reset, nothing lost)");
  ok(R.C.badge() === true, "the dot is on while today is not stamped");
  ok(R.C.stamp("2026-12-02") === null, "a day before your first visit is not yours");
  ok(R.C.stamp("2026-12-10") === null, "a day to come cannot be stamped");
  ok(R.C.stamp("2026-11-30") === null, "last month cannot be stamped");
  const before = R.sum();
  const a = R.C.stamp("2026-12-09");
  ok(a && a.present.k === "gift" && a.present.g === 1 && R.sum() - before === 5, "today stamped FIRST pays what its own well shows (the 7th day: the first bundle, 5)");
  ok(R.events.some(([e, d]) => e === "folio:gift" && d.n === 1 && d.month === "2026-12"), "and tells the room: folio:gift { n: 1, month }");
  const b = R.C.stamp("2026-12-05");
  ok(b && b.present.n === 2, "a catch-up day pays its own well's present (the 3rd day: 2)");
  ok(R.C.stamp("2026-12-05") === null, "a stamped day cannot be stamped again");
  ok(R.C.badge() && R.C.state().stampable.length === 4, "the dot stays while four earlier days are still waiting");
  const got = R.C.catchUp();
  ok(got.hearts === 9 && got.stamps.length === 4 && !R.C.badge(), "four earlier days pay once and the dot goes out");
  ok(eq(R.C.gifts(), [{ month: "2026-12", n: 1, d: "2026-12-09", kept: false }]), "KOYOMI.gifts() says which bundles were opened (and that the room did not take this one)");
  ok(R.C.card().wells.find((w) => w.d === "2026-12-09").kept === false, "a bundle paid as points: its well keeps the opened bundle, not a present");
}
console.log("A WEEK AWAY");
{
  const R = rig({ fresh: true, took: true, t: "2026-12-02T10:00:00+07:00" });
  R.C.arrive();
  R.C.land("2026-12-02");
  const other = rig({ mem: R.mem, t: "2026-12-09T10:00:00+07:00", took: true });
  R.t = other.t;
  R.C.stamp("2026-12-09");
  const writes = R.writes, got = R.C.catchUp();
  ok(got.stamps.length === 6 && got.hearts === 11 && eq(R.paid, [1, 11]), "six earlier dates give their eleven hearts in a single flight");
  ok(R.writes === writes + 1 && R.C.state().count === 8 && !R.C.badge(), "one save, all eight dates on the card and a quiet door");
  ok(R.events.length === 2 && got.stamps[5].took && got.stamps[5].present.g === 2, "the bell on the seventh day arrives once");
  ok(!R.C.catchUp() && R.sum() === 12, "a second press has nothing to collect");
  ok(other.C.refresh() && !other.C.catchUp() && !other.C.stamp("2026-12-09") && !other.sum() && !other.events.length, "the other window cannot claim any day a second time");
}
{
  const R = rig({ fresh: true, took: true, t: "2026-12-31T10:00:00+07:00" });
  R.C.arrive();
  R.t = at("2027-01-01T10:00:00+07:00");
  R.C.arrive();
  const L = R.C.land("2027-01-01");
  ok(L && L.present.welcome && L.took && R.events.length === 1, "an unopened first Koi crosses New Year");
  R.t = at("2027-02-01T10:00:00+07:00");
  R.C.arrive();
  ok(R.C.land("2027-02-01").present.k === "pts", "the welcome belongs to a single card");
}
console.log("THE ROOM may answer a bundle");
{
  const R = rig({ t: "2026-12-01T10:00:00+07:00", took: true });
  R.C.arrive();
  R.C.land("2026-12-01");
  R.t = at("2026-12-07T10:00:00+07:00");
  for (const d of ["2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]) R.C.stamp(d);
  const s0 = R.sum(), g = R.C.stamp("2026-12-07");
  ok(g.took === true && R.sum() === s0, "a bundle the room took pays no points: it is the room's thing");
  ok(R.C.card().wells.find((w) => w.d === "2026-12-07").kept === true && R.C.book.months["2026-12"].kept.includes(1), "a bundle the room took is KEPT: its well holds the present itself, for good");
  ok(eq(R.C.gifts(), [{ month: "2026-12", n: 1, d: "2026-12-07", kept: true }]), "KOYOMI.gifts() says the room has it");
  const R2 = rig({ mem: { [K.KEY]: R.mem[K.KEY] }, t: "2026-12-08T10:00:00+07:00" });
  ok(R2.C.card().wells.find((w) => w.d === "2026-12-07").kept === true, "kept across a visit (the book remembers what each week gave)");
}
{
  const R = rig({ t: "2026-12-31T10:00:00+07:00", took: true });
  R.C.arrive();
  const s0 = R.sum();
  const L = R.C.land("2026-12-31");
  ok(L.prize && L.prize.took === true && R.sum() - s0 === 1 && R.C.card().cup === true, "a full card whose prize the room took: no 34 points, the cup is on the card");
}
console.log("A FULL CARD earns the month's prize, once");
{
  const R = rig({ t: "2026-12-25T10:00:00+07:00" });
  R.C.arrive();
  R.C.land("2026-12-25");
  R.t = at("2026-12-31T20:00:00+07:00");
  for (const d of ["2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30"]) R.C.stamp(d);
  ok(!R.C.state().full && !R.events.some(([e]) => e === "folio:prize"), "six of seven: no prize yet");
  const before = R.sum(), last = R.C.stamp("2026-12-31");
  ok(last.present.k === "gift" && R.C.state().full && R.C.state().count === 7 && R.C.state().of === 7, "the 31st stamped (its 7th day: a bundle): 7 OF 7, full");
  ok(R.events.filter(([e, d]) => e === "folio:prize" && d.month === "2026-12").length === 1 && R.sum() - before === 5 + 34, "folio:prize { month } once, and 34 points until the room answers");
  ok(R.C.book.months["2026-12"].prize === 1, "the prize is written down: the card is kept for good");
}
{
  const R = rig({ fresh: true, t: "2026-12-30T10:00:00+07:00", took: true });
  R.C.arrive();
  const other = rig({ mem: R.mem, t: "2026-12-30T10:00:00+07:00", took: true });
  R.t = other.t = at("2026-12-31T19:00:00+07:00");
  const second = R.C.stamp("2026-12-31");
  ok(second && !second.prize && !R.C.card().cup && R.C.badge(), "the cup waits for the last press, even when the first day is saved for last");
  const first = R.C.land("2026-12-30");
  ok(first && first.took && first.prize && first.prize.took && R.C.card().cup && !R.C.badge(), "the last press delivers fish and cup together");
  ok(other.C.refresh() && !other.C.land("2026-12-30") && !other.events.length && !other.sum(), "a second open card cannot pay the same fish or cup");
}
console.log("THE MONTH TURNS: a new card, the old one on the shelf");
{
  const R = rig({ t: "2026-12-20T10:00:00+07:00" });
  R.C.arrive();
  R.C.land("2026-12-20");
  R.t = at("2027-01-01T04:30:00+07:00");
  ok(R.C.state().month === "2026-12", "at 04:30 on New Year's morning it is still December");
  R.t = at("2027-01-01T05:00:00+07:00");
  ok(R.C.arrive() === true && R.C.state().month === "2027-01" && R.C.state().count === 1, "at 05:00 a new card, with its first stamp in");
  ok(R.C.stamp("2026-12-21") === null, "December's missed days went with December");
  const sh = R.C.shelf();
  ok(sh.length === 1 && sh[0].month === "2026-12" && sh[0].count === 1 && sh[0].of === 12 && !sh[0].full, "December is on the shelf as it was left (1 of 12)");
}
console.log("A WATCHED WALLET (or an empty list) has no card");
{
  const R = rig({ eligible: false });
  ok(R.C.arrive() === false && R.C.state() === null && R.C.badge() === false && R.C.card() === null, "no card, no state, no dot");
  ok(R.C.stamp("2026-12-10") === null && R.writes === 0, "nothing stamped, nothing written");
  R.eligible = true;
  ok(R.C.arrive() === true, "your own list back: the card begins");
  R.eligible = false;
  ok(R.C.state() === null && R.C.stamp("2026-12-10") === null, "watching again: the card is put away (kept, not shown)");
}
console.log("THE BENCH writes nothing, and its stamps are seeded");
{
  const R = rig({ bench: true, seed: "2026-11-10..2026-11-30,2026-12-03..2026-12-06", at: "2026-12-09" });
  const s = R.C.state();
  ok(s.first === "2026-12-03" && eq(s.stampable, ["2026-12-07", "2026-12-08", "2026-12-09"]) && s.count === 4, "seeded: 3 to 6 Dec stamped, 7 and 8 to catch up, today the 9th");
  R.C.stamp("2026-12-07");
  R.C.arrive();
  ok(R.C.shelf()[0].full === true && R.C.shelf()[0].count === 21, "November seeded whole (from the 10th): full, on the shelf");
  ok(R.writes === 0, "not one write");
}
{
  const R = rig({ bench: true, kept: true, seed: "2026-11-10..2026-11-30", at: "2026-12-09" });
  const c = R.C.shelf()[0];
  ok(c.cup === true && c.wells.filter((w) => w.kept).length === 3, "the bench's room (?koyomikept=1) took every seeded bundle and the cup: three presents in their wells");
}
{
  const R = rig({ bench: true, at: "2026-12-09" });
  R.C.arrive();
  ok(eq(R.C.state().stamped, ["2026-12-09"]) && R.writes === 0, "an unseeded bench card begins as a new one does, unwritten");
}
ok(eq(K.seeds("2026-12-30..2027-01-02,2026-12-01,junk"), ["2026-12-01", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]), "seeds read ranges across a year's end, and ignore junk");
console.log("THE WELCOME: a newcomer gets a present in the first minute");
{
  const R = rig({ fresh: true, t: "2026-12-10T09:00:00+07:00" });
  R.C.arrive();
  const c = R.C.card(), w0 = c.wells.find((w) => w.d === "2026-12-10");
  ok(c.welcome === "2026-12-10" && w0.present.k === "gift" && w0.present.g === 1, "a very first card: the arrival's own well carries bundle 1");
  ok(R.C.unseen()[0] === "2026-12-10" && R.C.badge() === true, "it waits to be seen landing (the dot is on)");
  const s0 = R.sum(), L = R.C.land("2026-12-10");
  ok(L && L.present.g === 1 && R.sum() - s0 === 5 && R.events.some(([e, d]) => e === "folio:gift" && d.n === 1), "seen landing, the first bundle opens: gift 1 for the room (5 points where the room does not take it)");
  ok(R.C.land("2026-12-10") === null && R.sum() - s0 === 5, "and never twice");
  const G = c.wells.filter((w) => w.present && w.present.k === "gift").map((w) => [w.idx, w.present.g, w.present.n]);
  ok(JSON.stringify(G) === JSON.stringify([[1, 1, 5], [7, 2, 8], [14, 3, 13], [21, 4, 21]]), "its other bundles: the 7th, 14th and 21st wells hold gifts 2, 3, 4 (a 22-day card has no 28th)");
  ok(R.C.welcome === "given", "the book has had its welcome");
}
{
  const R = rig({ fresh: true, t: "2026-12-01T09:00:00+07:00" });
  R.C.arrive();
  const c = R.C.card(), w28 = c.wells.find((w) => w.idx === 28);
  ok(w28.present.k === "gift" && w28.present.g === 0 && w28.present.n === 21, "a first card begun on the 1st: its 28th well is a bundle of 21 points");
  R.C.land("2026-12-01");
  R.t = at("2026-12-28T09:00:00+07:00");
  const s0 = R.sum(), e0 = R.events.length;
  R.C.stamp("2026-12-28");
  ok(R.sum() - s0 === 21 && R.events.length === e0, "stamped, it pays its 21 points and asks the room for nothing");
}
{
  const R = rig({ fresh: true, t: "2026-12-20T09:00:00+07:00" });
  R.C.arrive();
  R.C.land("2026-12-20");
  R.t = at("2027-01-01T09:00:00+07:00");
  R.C.arrive();
  const c = R.C.card(), w = c.wells.find((q) => q.d === "2027-01-01");
  ok(!c.welcome && w.present.k === "pts" && w.present.n === 1 && c.wells.find((q) => q.idx === 7).present.g === 1, "a later card's arrival is a point; its 7th well holds bundle 1, as before");
  const s0 = R.sum();
  R.C.land("2027-01-01");
  ok(R.sum() - s0 === 1, "and it pays 1");
}
console.log("AN OLDER BOOK (begun before the welcome) is owed one, once");
{
  const old = { v: 1, months: { "2026-12": { first: "2026-12-10", stamped: ["2026-12-10"], seen: ["2026-12-10"], gifts: [], prize: 0 } } };
  const R = rig({ mem: { [K.KEY]: JSON.stringify(old) }, t: "2026-12-11T09:00:00+07:00" });
  const c = R.C.card(), w10 = c.wells.find((w) => w.d === "2026-12-10"), w11 = c.wells.find((w) => w.d === "2026-12-11");
  ok(c.welcome === "2026-12-11" && w11.present.g === 1 && w11.st === "today", "its welcome goes on today's well (unstamped): bundle 1");
  ok(w10.st === "stamped" && w10.present.k === "pts" && R.sum() === 0, "the arrival already paid as a point stays a point: nothing taken back, nothing paid again");
  ok(c.wells.find((w) => w.idx === 7).present.g === 2, "the card's 7th well now holds bundle 2 (bundle 1 is never offered twice)");
  const r = R.C.stamp("2026-12-11");
  ok(r.present.g === 1 && R.sum() === 5, "stamped: the welcome opens once (5 points where the room does not take it)");
  ok(R.C.stamp("2026-12-11") === null && R.sum() === 5, "never twice");
  const R2 = rig({ mem: { [K.KEY]: R.mem[K.KEY] }, t: "2026-12-12T09:00:00+07:00" });
  const c2 = R2.C.card();
  ok(R2.C.welcome === "given" && c2.welcome === "2026-12-11" && c2.wells.find((w) => w.d === "2026-12-12").present.k === "pts", "a later visit: owed nothing more; the welcome stays where it was");
}
{
  const old = { v: 1, months: { "2026-12": { first: "2026-12-08", stamped: ["2026-12-08", "2026-12-11"], seen: ["2026-12-08", "2026-12-11"], gifts: [], prize: 0 } } };
  const R = rig({ mem: { [K.KEY]: JSON.stringify(old) }, t: "2026-12-11T20:00:00+07:00" });
  const c = R.C.card();
  ok(c.welcome === "2026-12-09", "today stamped already: the welcome goes on the earliest missed day (the 9th)");
}
{
  const old = { v: 1, months: { "2026-12": { first: "2026-12-10", stamped: ["2026-12-10", "2026-12-11"], seen: ["2026-12-10", "2026-12-11"], gifts: [], prize: 0 } } };
  const R = rig({ mem: { [K.KEY]: JSON.stringify(old) }, t: "2026-12-11T20:00:00+07:00" });
  ok(R.C.card().welcome === "2026-12-12", "nothing missed and today stamped: tomorrow's well carries it");
}
{
  const old = { v: 1, months: { "2026-11": { first: "2026-11-20", stamped: ["2026-11-20"], seen: ["2026-11-20"], gifts: [], prize: 0 } } };
  const R = rig({ mem: { [K.KEY]: JSON.stringify(old) }, t: "2026-12-02T09:00:00+07:00" });
  R.C.arrive();
  const c = R.C.card();
  ok(c.welcome === "2026-12-02" && R.C.unseen()[0] === "2026-12-02", "back in a new month: the arrival, not yet seen landing, is the welcome (paid as it lands)");
  const s0 = R.sum();
  R.C.land("2026-12-02");
  ok(R.sum() - s0 === 5 && R.C.shelf()[0].wells.find((w) => w.d === "2026-11-20").present.k === "pts", "it lands as bundle 1; November's paid point is untouched");
}
{
  const old = { v: 1, months: { "2026-12": { first: "2026-12-01", stamped: ["2026-12-01", "2026-12-07"], seen: ["2026-12-01", "2026-12-07"], gifts: [1], prize: 0 } } };
  const R = rig({ mem: { [K.KEY]: JSON.stringify(old) }, t: "2026-12-11T09:00:00+07:00" });
  const c = R.C.card();
  ok(R.C.welcome === "had" && !c.welcome && c.wells.find((w) => w.d === "2026-12-11").present.k === "pts", "a book that has opened a bundle is owed nothing");
}
{
  const R = rig({ fresh: true, eligible: false });
  ok(R.C.arrive() === false && R.C.card() === null && R.writes === 0, "a watched wallet: no card, no welcome, nothing written");
  R.eligible = true;
  R.C.arrive();
  ok(R.C.card().welcome === R.C.today(), "its own list back: the first card, with its welcome");
}
console.log("KEPT ON THIS DEVICE: what was kept comes back; junk does not");
{
  const R = rig();
  R.C.arrive();
  R.C.land("2026-12-10");
  const raw = R.mem[K.KEY];
  const R2 = rig({ mem: { [K.KEY]: raw } });
  ok(eq(R2.C.state().stamped, ["2026-12-10"]) && R2.C.unseen().length === 0, "a second visit finds the stamp, seen");
  const bad = rig({ mem: { [K.KEY]: '{"v":1,"months":{"2026-12":{"first":"2026-12-05","stamped":["2026-12-01","2026-12-07","x"],"seen":[]},"nope":{}}}' }, t: "2026-12-08T10:00:00+07:00" });
  ok(eq(bad.C.state().stamped, ["2026-12-07"]), "a stamp before its first, or not a date, is let go");
  const worse = rig({ mem: { [K.KEY]: "not json" } });
  ok(worse.C.arrive() === true, "a book that cannot be read starts clean");
}
console.log("NO DOOR YET: the points are owed, never lost");
{
  const R = rig({ door: false });
  R.C.arrive();
  R.C.land("2026-12-10");
  ok(R.C.owe === 1 && R.sum() === 0, "paid while nothing could take it: owed 1");
  R.door = true;
  ok(R.C.settle() === true && R.C.owe === 0 && R.sum() === 1, "the door opens: handed over");
}
console.log("YOUR DAY: the move of your total, from what you hold today");
{
  const H = [{ v: 110, moves: [["2026-12-07", 0], ["2026-12-08", 10]] }, { v: 50, moves: [["2026-12-07", 0], ["2026-12-08", 0]] }];
  const m = K.moveOf("2026-12-08", H);
  ok(Math.abs(m - 100 * 10 / 150) < 1e-9, "worth at the day's open walked back from today: (100×10% + 50×0%) ÷ 150 = +6.67%");
  ok(K.moveOf("2026-12-09", H) === null, "a day with no close yet has no move (its place stays empty)");
  ok(K.moveOf("2026-12-08", []) === null, "no holdings, no move");
  const H2 = [{ v: 100, moves: [["2026-12-08", -20]] }, { v: 0, moves: [["2026-12-08", 50]] }, { v: 100, moves: [["2026-12-08", null]] }];
  ok(Math.abs(K.moveOf("2026-12-08", H2) - -20) < 1e-9, "a coin you hold none of, or with no close that day, is left out");
}
console.log(fails ? "KOYOMICHECK FAILED " + fails + " of " + n : "KOYOMICHECK ALL PASS (" + n + " checks)");
process.exit(fails ? 1 : 0);
