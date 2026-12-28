const assert = require('assert');
const C = require('./core.js');
for (const ts of [0, 1, 123456, 0x7fffffff, 0xfedcba98]) {
  const m = C.parse(C.encodeTimer(3, ts));
  assert.deepStrictEqual(m, { type: 'timer', address: 3, ts, sector: 1 });
}
assert.strictEqual(C.parse(C.encodeStatus(4)).start, 4);
assert.strictEqual(C.parse('garbage'), null);
const r = new C.Race({ mode: 'laps', target: 2 }, [{ address: 0 }, { address: 1 }], (a) => ({ address: a }));
r.crossing(0, 100); r.crossing(1, 200);
assert.strictEqual(r.crossing(0, 600), null);                 // Doppelauslösung
assert.ok(r.crossing(0, 5100).fastest);
r.crossing(1, 6200);
assert.strictEqual(r.gap(r.driver(1), r.driver(0)), '+1.100');
assert.ok(r.crossing(0, 10100).finished);
assert.ok(!r.done());
assert.ok(r.crossing(1, 11000).finished);
assert.ok(r.done());
assert.strictEqual(r.standings()[0].address, 0);
assert.strictEqual(r.crossing(7, 100), null);
// Sektoren
const q = new C.Race({ mode: 'free', target: 0 }, [{ address: 0 }, { address: 1 }], (a) => ({ address: a }));
assert.strictEqual(q.sector(0, 50, 2), null);                 // vor der ersten Überfahrt zählt nichts
q.crossing(0, 1000); assert.strictEqual(q.sectors, 0);
q.sector(0, 3000, 3); q.sector(0, 4500, 2); q.crossing(0, 6000); // Lanes "verkehrt" herum eingebaut
assert.deepStrictEqual(q.driver(0).sec, [2000, 1500, 1500]);
assert.strictEqual(q.sectors, 3);
q.sector(0, 7900, 3); assert.deepStrictEqual(q.driver(0).sec, [1900]);
q.crossing(0, 11000);                                         // eine Lane verpasst
assert.strictEqual(q.driver(0).sec[2], null);
q.crossing(1, 1000); q.crossing(1, 5000);
assert.strictEqual(q.standings()[0].address, 1);              // Training: nach bester Runde
assert.strictEqual(q.done(), false);
const w = new C.Race({ mode: 'free', target: 0 }, [{ address: 0 }], () => 0); // erste Lane anfangs verpasst
w.crossing(0, 0); w.sector(0, 3000, 3); w.crossing(0, 5000);
w.sector(0, 6000, 2); w.sector(0, 8000, 3); w.crossing(0, 10000);
w.sector(0, 11000, 2); w.sector(0, 13000, 3); w.crossing(0, 15000);
assert.deepStrictEqual(w.driver(0).sec, [1000, 2000, 2000]);
let b = C.addToBoard([], { name: 'A', car: 'X', track: '', best: 5000 });
b = C.addToBoard(b, { name: 'A', car: 'X', track: '', best: 6000 });
b = C.addToBoard(b, { name: 'A', car: 'Y', track: '', best: 4000 });
assert.deepStrictEqual(b.map((x) => x.best), [4000, 5000]);
// Turniere: jedes Feld von 2 bis 17 Fahrern komplett durchspielen
const T = require('./cup.js');
for (const mode of ['ko', 'league', 'final']) for (const double of [false, true]) for (let n = 2; n <= 17; n++) {
  const cup = { mode, double, players: Array.from({ length: n }, (_, i) => 'P' + i), results: [] };
  let d = T.derive(cup), left = d.left, seen = new Set();
  while (d.next) {
    const m = d.next, [first, second] = T.lineup(cup, m);
    assert.ok(first && second && first !== second && !seen.has(m.key)); seen.add(m.key);
    if (m.back) assert.strictEqual(first, cup.results.find((r) => r.key === m.back).second);
    cup.results.push({ key: m.key, winner: Math.random() < 0.5 ? first : second, first, second, best: { [first]: 5000, [second]: 5100 } });
    d = T.derive(cup);
    assert.strictEqual(d.left, --left);
  }
  assert.strictEqual(left, 0); assert.ok(d.ranking && new Set(d.ranking).size === d.ranking.length && !d.ranking.includes(undefined));
  const pairs = n * (n - 1) / 2 * (double ? 2 : 1);
  assert.strictEqual(seen.size, mode === 'ko' ? n - 1 + (n >= 4 ? 1 : 0) : pairs + (mode === 'final' ? (n >= 5 ? 4 : 1) : 0));
}
console.log('Alle Tests ok');
