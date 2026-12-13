import N from '../nikki.js';
let fails = 0, passes = 0;
function check(name, ok, detail = "") {
  if (ok) passes++;
  else fails++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  · " + detail : ""}`);
}
const H = 36e5, D = 24 * H, NOW = Date.parse("2026-12-10T09:00:00Z"), LEFT = NOW - 9 * H;
const coin = (key, sym, price, held, more) => Object.assign({ key, id: key, sym, price, held, ch24: 0 }, more || {});
const page = (coins, more) => Object.assign({ at: LEFT, coins }, more || {});
const said = (r) => r.lines.map((l) => l.kind + ":" + l.sym + (l.item ? ":" + l.item : "")).join(" · ");
const P1 = page({ sol: { s: "SOL", p: 100, h: 2 }, btc: { s: "BTC", p: 5e4, h: 0.1 }, eth: { s: "ETH", p: 2e3, h: 1 } });
const C1 = [coin("sol", "SOL", 108.2, 2), coin("btc", "BTC", 50900, 0.1), coin("eth", "ETH", 1958, 1)];
const R1 = N.news(P1, C1, [], NOW, []);
check("a coin that moved 2% or more since you last looked is a line; one that moved less is not", said(R1) === "move:SOL · move:ETH", said(R1));
check("…the biggest move first, each with the two prices that say so", R1.lines[0].mv > 8.19 && R1.lines[0].mv < 8.21 && R1.lines[0].p0 === 100 && R1.lines[0].p1 === 108.2 && R1.lines[1].mv < -2.09);
const want = 2 * 108.2 + 0.1 * 50900 + 1958 - (2 * 100 + 0.1 * 5e4 + 2e3);
check("the top line is what the prices did to what you held, in money and in %", Math.abs(R1.total.usd - want) < 1e-9 && Math.abs(R1.total.pct - want / 7200 * 100) < 1e-9, `${R1.total.usd.toFixed(2)} (${R1.total.pct.toFixed(3)}%)`);
check("…and it dates itself from the moment you left", R1.since === LEFT);
const R2 = N.news(P1, [coin("sol", "SOL", 108.2, 5), coin("btc", "BTC", 50900, 0.1)], [], NOW, []);
check("a holding that changed while you were away is left out of the money (a deposit is not a gain)", Math.abs(R2.total.usd - 0.1 * 900) < 1e-9, R2.total.usd.toFixed(2));
check("nothing held the same both times: no top line at all, never a guess", N.news(P1, [coin("sol", "SOL", 108.2, 5)], [], NOW, []).total === null);
check("a quiet stretch has no lines (and so no paper)", N.news(P1, [coin("sol", "SOL", 101, 2), coin("btc", "BTC", 50400, 0.1)], [], NOW, []).lines.length === 0);
check("no page kept: the paper would speak of the last twenty-four hours", N.news(null, C1, [], NOW, []).since === NOW - D);
const pair = page({ btc: { h: 1, p: 1e3 }, bonk: { h: 1, p: 10 } });
const actual = [coin("bonk", "BONK", 12, 1), coin("btc", "BTC", 975, 1)];
const opened = (p, list) => N.news(p, list, [], NOW, [], "amounts");
const report = opened(pair, actual);
check("the report explains the net loss of 23 with BTC −25 before BONK +2", report.total.usd === -23 && report.lines[0].usd === -25 && report.lines[1].usd === 2);
check("a small move on a large holding belongs in the report", opened(P1, C1).lines[0].sym === "BTC");
check("a different quantity offers only a price comparison", opened(pair, [coin("btc", "BTC", 975, 2)]).lines[0].usd === void 0);
check("private order is independent of position size", N.news(pair, actual, [], NOW, [], "prices").lines[0].sym === "BONK");
const basket = [
  coin("sol", "SOL", 110, 2, { ch24: 10, ch7d: -12, ch30d: -50 }),
  coin("btc", "BTC", 180, 0.5, { ch24: -10, ch7d: 20, ch30d: 0 }),
  coin("bonk", "BONK", 0.08, 100, { ch24: -20, ch7d: null, ch30d: 100 }),
  coin("watch", "WATCH", 5, 0, { ch24: 150, ch7d: 150, ch30d: 150 }),
  coin("missing", "MISSING", 50, 1e3, { ch24: -100, ch7d: NaN, ch30d: null })
];
const near = (a, b) => Math.abs(a - b) < 1e-8;
for (const [span, days, start, changes, lift, drag] of [
  ["24h", 1, 310, { SOL: 20, BTC: -10, BONK: -2 }, "SOL", "BTC"],
  ["7d", 7, 325, { SOL: -30, BTC: 15 }, "BTC", "SOL"],
  ["30d", 30, 534, { SOL: -220, BTC: 0, BONK: 4 }, "BONK", "SOL"]
]) {
  const snapshot = N.dayPage(basket, NOW, span);
  const pulse = opened(snapshot, basket);
  const held = pulse.moves.filter((m) => Number.isFinite(m.usd));
  const net = Object.values(changes).reduce((sum, x) => sum + x, 0);
  check(
    span + " compares only holdings with usable quotes at both ends",
    snapshot.at === NOW - days * D && held.length === Object.keys(changes).length && held.every((m) => near(m.usd, changes[m.sym])) && near(pulse.total.usd, net) && near(pulse.total.pct, 100 * net / start)
  );
  check(
    span + " ranks the biggest lift and drag in dollars",
    held.find((m) => m.usd > 0)?.sym === lift && held.find((m) => m.usd < 0)?.sym === drag
  );
  const prices = N.news(snapshot, basket, [], NOW, [], "prices").moves;
  check(
    span + " private ranking uses prices and contains no dollar effects",
    prices[0].sym === "WATCH" && prices.every((m) => !("usd" in m))
  );
}
const watchOnly = basket.map((c) => ({ ...c, held: 0 }));
const watchPulse = opened(N.dayPage(watchOnly, NOW), watchOnly);
check("a pure watchlist has no dollar total", !watchPulse.total && watchPulse.moves[0].sym === "WATCH");
const noHistory = basket.map((c) => ({ ...c, ch24: null }));
const emptyPulse = opened(N.dayPage(noHistory, NOW), noHistory);
check("missing history cannot become a zero-dollar move", !emptyPulse.total && !emptyPulse.moves.length);
const B1 = [{ key: "sol", above: 105, below: 90 }, { key: "eth", above: 2100, below: 1960 }];
const R3 = N.news(P1, C1, B1, NOW, []);
check("a bell whose line the price crossed while you were away: said first, with its line and its way", said(R3) === "passed:SOL · passed:ETH · move:SOL · move:ETH" && R3.lines[0].line === 105 && R3.lines[0].dir === 1 && R3.lines[1].line === 1960 && R3.lines[1].dir === -1, said(R3));
const R4 = N.news(P1, C1, [{ key: "sol", above: 105, rangA: LEFT + 2 * H }], NOW, []);
check("a bell that RANG (the app was open somewhere) is said as rung, at its time, and not a second time as passed", said(R4) === "rang:SOL · move:SOL · move:ETH" && R4.lines[0].t === LEFT + 2 * H, said(R4));
check("a ring from before you left is old news", said(N.news(P1, C1, [{ key: "sol", above: 120, rangA: LEFT - H }], NOW, [])) === "move:SOL · move:ETH");
const hat = (key, d, ch, t0) => ({ key, k: "hat", d, t0, at: NOW, f: { sym: key.toUpperCase(), ch, z: 2.3 }, from: "away" });
const G1 = [hat("sol", "2026-12-09", 9.4, Date.parse("2026-12-10T00:00:00Z"))];
const R5 = N.news(P1, C1, [], NOW, G1);
check("a thing a coin earned while you were gone is a line of its own, before the plain moves", said(R5) === "earned:SOL:hat · move:ETH", said(R5));
check("…and the hat says more than the move that earned it: that coin's move is folded into it", !R5.lines.some((l) => l.kind === "move" && l.sym === "SOL") && R5.lines[0].f.ch === 9.4 && R5.lines[0].d === "2026-12-09");
const G2 = [{ key: "eth", k: "wagasa", d: "2026-12-08", t0: Date.parse("2026-12-09T00:00:00Z"), at: NOW, f: { sym: "ETH", ch: -9.1, z: -2.3 }, from: "away" }];
const R6 = N.news(P1, [coin("eth", "ETH", 2100, 1)], [], NOW, G2);
check("an umbrella on a coin that has since climbed keeps both lines (both are true, and they differ)", said(R6) === "earned:ETH:wagasa · move:ETH" && R6.lines[1].mv > 0, said(R6));
const G3 = [hat("sol", "2026-12-07", 9.4, Date.parse("2026-12-08T00:00:00Z")), { key: "sol", k: "crown", d: "2026-12-08", t0: Date.parse("2026-12-09T00:00:00Z"), at: NOW, f: { sym: "SOL", ath: 294.3 }, from: "away" }, hat("sol", "2026-12-09", 11, Date.parse("2026-12-10T00:00:00Z"))];
const R7 = N.news(P1, C1, [], NOW, G3);
check("one line a coin: its best thing (a crown over a hat), and how many more went into its closet", R7.lines.filter((l) => l.kind === "earned").length === 1 && R7.lines[0].item === "crown" && R7.lines[0].n === 3 && R7.lines[0].f.ath === 294.3, JSON.stringify(R7.lines[0]));
check("of equals, the newest", N.news(P1, C1, [], NOW, [G3[0], G3[2]]).lines[0].d === "2026-12-09");
check("a thing earned by a coin that is not on the glass now is not on this paper", N.news(P1, C1, [], NOW, [hat("bonk", "2026-12-09", 20, NOW - H)]).lines.every((l) => l.kind !== "earned"));
check("a coin known only by its mint is found by it", N.news(page({ m1: { s: "WIF", p: 1, h: 10 } }), [{ key: "m1", mint: "So1Mint", sym: "WIF", price: 1.01, held: 10 }], [], NOW, [{ key: "So1Mint", k: "hat", d: "2026-12-09", t0: NOW - H, at: NOW, f: { sym: "WIF", ch: 30 }, from: "away" }]).lines[0].kind === "earned");
check("the paper counts what was earned", R7.earned === 3 && R1.earned === 0);
const P8 = page({ a: { s: "A", p: 1, h: 1 }, b: { s: "B", p: 1, h: 1 }, c: { s: "C", p: 1, h: 1 }, d: { s: "D", p: 1, h: 1 }, e: { s: "E", p: 1, h: 1 }, f: { s: "F", p: 1, h: 1 }, g: { s: "G", p: 1, h: 1 } }, { wallet: true });
const C8 = ["a", "b", "c", "d", "e", "f", "g"].map((k, i) => coin(k, k.toUpperCase(), 1 + (i + 2) / 50, 1)).concat([coin("new", "NEW", 3, 4)]);
const R8 = N.news(P8, C8, [{ key: "a", above: 1.01 }], NOW, [hat("b", "2026-12-09", 8, NOW - H)]);
check("told in order: the bells, then what was earned, then who came home, then what grew (the biggest first)", said(R8) === "passed:A · earned:B:hat · home:NEW · move:G · move:F", said(R8));
check("five lines at most, and the rest are counted, not dropped in silence", R8.lines.length === 5 && R8.more === 4, "more " + R8.more);
check(`a coin new to a hand-made list is not "home" (only a wallet's coins arrive by themselves)`, !N.news(page(P8.coins), C8, [], NOW, []).lines.some((l) => l.kind === "home"));
const move = (mv) => ({ kind: "move", mv });
check("a normal day stays in the report, even after a week", N.welcome([move(7.99), move(-7.99)], 7 * D) === null);
check("a brief return never calls out a price alone", N.welcome([move(9)], 3 * H - 1) === null);
check("both edges of the run and box band can leave a note after three hours", [8, -8].every((v) => N.welcome([move(v)], 3 * H)?.mv === v));
check("a quiet morning has no note", N.welcome([], D) === null);
check("a target crossing takes precedence over a bundle", N.welcome([...R5.lines, ...R3.lines], D)?.kind === "passed");
check("an alert heard in the background still comes first", N.welcome([...R5.lines, ...R4.lines], H)?.kind === "rang");
check("one real gift beats a movement or a new arrival", N.welcome([move(12), { kind: "home" }, ...R5.lines], D)?.item === "hat");
check("a new arrival has its own invitation", N.welcome([{ kind: "home" }], D)?.kind === "home");
const ago = [[61e3, "1M AGO"], [12 * 6e4, "12M AGO"], [59.4 * 6e4, "59M AGO"], [60 * 6e4, "1H AGO"], [9 * H, "9H AGO"], [47.4 * H, "47H AGO"], [48 * H, "2D AGO"], [6.6 * D, "7D AGO"]];
check("the span that is yours alone, as the card says it", ago.every(([ms, t]) => N.agoText(ms) === t), ago.map(([ms]) => N.agoText(ms)).join(" · "));
check("…and it always fits the card's pill (never longer than the app allows a lent span)", ago.every(([ms]) => N.agoText(ms).length <= 13) && N.agoText(400 * D).length <= 13);
console.log(`${passes} passed, ${fails} failed`);
if (fails) {
  console.log("NIKKICHECK FAILED");
  process.exit(1);
}
console.log("NIKKICHECK ALL PASS");
