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
console.log('Alle Tests ok');
