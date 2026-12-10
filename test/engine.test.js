'use strict';
const test = require('node:test');
const assert = require('node:assert');
const engine = require('../src/engine');

const base = { type: 'nameplate', lines: [{ text: 'MAIN PANEL', scale: 1 }], font: 'Arimo Bold', caps: true, align: 'center', sizeBy: 'plate', letterH: 0.25, w: 3, h: 1, combo: 'White / Black', thick: 0.0625, holes: 2, holeDia: 0.1875, inset: 0.25, qty: 1 };
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.005, `${a} != ${b}`);

test('panel tag: 3 x 1 = 3 sq in x $1.40 = $4.20, holes and radius free', () => {
  const [a, b] = engine.evaluate([base, { ...base, holes: 4, radius: 0.25 }]).items;
  assert.ok(a.ok, a.error); near(a.unit, 4.20); near(b.unit, 4.20);
});
test('one stock (1.3 mm ABS): older 1/8" designs are priced and drawn as 1.3 mm', () => {
  const it = engine.evaluate([{ ...base, thick: 0.125 }]).items[0];
  assert.ok(it.ok, it.error); near(it.unit, 4.20); assert.ok(Math.abs(it.design.thick - 1.3 / 25.4) < 1e-9);
});
test('adhesive adds $0.07/sq in: 3 sq in x ($1.40 + $0.07) = $4.41', () => {
  near(engine.evaluate([{ ...base, adhesive: true }]).items[0].unit, 4.41);
});
test('quantity multiplies with no breaks: 10 x $4.20 = $42.00', () => {
  const r = engine.evaluate([{ ...base, qty: 10 }]);
  near(r.items[0].line, 42); near(r.subtotal, 42);
});
test('round valve tag priced on bounding square: 1.5" -> 2.25 sq in -> $3.15', () => {
  const r = engine.evaluate([{ type: 'valve', font: 'Arimo Bold', combo: 'Yellow / Black', shape: 'round', dia: 1.5, vNum: 'V-101', vTop: 'HWS', thick: 0.0625, holes: 2, qty: 3 }]);
  assert.ok(r.items[0].ok, r.items[0].error); near(r.items[0].unit, 3.15); near(r.items[0].line, 9.45);
});
test('ring tag 60 mm round, 22 mm plain hole: 2.362" square = 5.58 sq in -> $7.81; circular text', () => {
  const r = engine.evaluate([{ type: 'ring', font: 'Arimo Bold', combo: 'Black / White', ringShape: 'round', ringMM: 60, button: 22, rTop: 'START', rBot: 'MOTOR 1', thick: 0.0625, qty: 1 }]);
  const it = r.items[0];
  assert.ok(it.ok, it.error); near(it.unit, 7.81);
  assert.ok(it.L.C >= 0.1, 'letters readable: ' + it.L.C);
  const svg = engine.plateSVG(it.design, it.L);
  assert.strictEqual((svg.match(/<textPath/g) || []).length, 2);
  assert.match(svg, /A 0\.44\d+ 0\.44\d+ 0 1 0/);       // plain 22.5 mm hole (r = 0.443")
});
test('ring tag 90 mm round, 30 mm keyed: 12.56 sq in -> $17.58; notch drawn', () => {
  const it = engine.evaluate([{ type: 'ring', font: 'Arimo Bold', combo: 'Yellow / Black', ringShape: 'round', ringMM: 90, button: 30, keyed: true, rTop: 'EMERGENCY STOP', thick: 0.0625, qty: 1 }]).items[0];
  assert.ok(it.ok, it.error); near(it.unit, 17.58);
  assert.match(engine.plateSVG(it.design, it.L), /L [\d.]+ [\d.]+ L [\d.]+ [\d.]+ L/);   // keyway lines
});
test('ring sizes limited to 60 and 90 mm; rectangular ring still works', () => {
  assert.strictEqual(engine.evaluate([{ type: 'ring', font: 'Arimo Bold', combo: 'Red / White', ringShape: 'round', ringMM: 50, button: 22, rTop: 'X', thick: 0.0625, qty: 1 }]).items[0].ok, false);
  const ok = engine.evaluate([{ type: 'ring', font: 'Arimo Bold', combo: 'Red / White', ringShape: 'rect', w: 2, h: 2.5, button: 30, rTop: 'E-STOP', thick: 0.125, adhesive: true, qty: 2 }]).items[0];
  assert.ok(ok.ok, ok.error); near(ok.unit, 7.35);   // 5 sq in x ($1.40 + $0.07)
});
test('tie-wrap slots: 4 slots on a pipe tag, 1 on a valve tag, free of charge', () => {
  const [p, v] = engine.evaluate([
    { type: 'pipe', arrow: 'right', lines: [{ text: 'HOT WATER', scale: 1 }], font: 'Arimo Bold', sizeBy: 'plate', w: 8, h: 1.5, combo: 'Green / White', thick: 0.0625, mount: 'tie', tieW: 0.19, tieT: 0.05, qty: 1 },
    { type: 'valve', font: 'Arimo Bold', combo: 'Yellow / Black', shape: 'round', dia: 1.5, vNum: 'V-1', mount: 'tie', tieW: 0.19, tieT: 0.05, thick: 0.0625, qty: 1 }
  ]).items;
  assert.ok(p.ok, p.error); assert.ok(v.ok, v.error);
  near(p.unit, 16.8); near(v.unit, 3.15);
  const slots = (it) => (engine.plateSVG(it.design, it.L).match(/<rect [^>]*fill="#dfe3e8"/g) || []).length;
  assert.strictEqual(slots(p), 4); assert.strictEqual(slots(v), 1);
  near(engine.geo.tieSlot(p.design).len, 0.19 + 1 / 32);
});
test('tie-wrap slots that do not fit are rejected', () => {
  const r = engine.evaluate([{ ...base, w: 1, h: 0.5, mount: 'tie', tieW: 0.35, tieT: 0.08, lines: [{ text: 'X', scale: 1 }] }]).items[0];
  assert.strictEqual(r.ok, false);
});
test('bevel is ignored and removed colours are rejected', () => {
  const it = engine.evaluate([{ ...base, bevel: true }]).items[0];
  assert.strictEqual(it.design.bevel, undefined);
  ['Grey / Black', 'White / Red', 'Orange / Black', 'White / Blue'].forEach((c) => assert.strictEqual(engine.evaluate([{ ...base, combo: c }]).items[0].ok, false, c));
});
test('only stock colours; custom colours rejected', () => {
  assert.strictEqual(engine.evaluate([{ ...base, combo: 'Custom', bg: '#ff0000', fg: '#000000' }]).items[0].ok, false);
  assert.strictEqual(engine.evaluate([{ ...base, bg: '#ff0000' }]).items[0].design.bg, '#f5f5f2');
});
test('rejects bad input', () => {
  const bad = [{ ...base, font: 'Comic Sans' }, { ...base, qty: 0 }, { ...base, w: 9999 }, { ...base, lines: [{ text: '', scale: 1 }] }, { ...base, type: 'sticker' }, null];
  engine.evaluate(bad).items.forEach((i) => assert.strictEqual(i.ok, false));
});
test('rejects letters below minimum height', () => {
  const r = engine.evaluate([{ ...base, w: 1, h: 0.5, lines: [{ text: 'A VERY LONG LABEL TEXT THAT CANNOT FIT', scale: 1 }] }]);
  assert.strictEqual(r.items[0].ok, false);
});
test('letter-height mode grows the plate; escapes markup', () => {
  const r = engine.evaluate([{ ...base, sizeBy: 'letter', letterH: 0.5, lines: [{ text: '<b>&"x', scale: 1 }] }]);
  assert.ok(r.items[0].ok, r.items[0].error);
  assert.ok(!engine.plateSVG(r.items[0].design, r.items[0].L).includes('<b>'));
});
