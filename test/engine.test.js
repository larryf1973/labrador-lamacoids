'use strict';
const test = require('node:test');
const assert = require('node:assert');
const engine = require('../src/engine');

const base = { type: 'nameplate', lines: [{ text: 'MAIN PANEL', scale: 1 }], font: 'Arimo Bold', caps: true, align: 'center', sizeBy: 'plate', letterH: 0.25, w: 3, h: 1, combo: 'White / Black', thick: 0.0625, holes: 2, holeDia: 0.1875, inset: 0.25, qty: 1 };
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.005, `${a} != ${b}`);

test('panel tag: 3 x 1 = 3 sq in x $1.40 = $4.20, holes and radius free', () => {
  const [a, b] = engine.evaluate([base, { ...base, holes: 4, radius: 0.25, bevel: true }]).items;
  assert.ok(a.ok, a.error); near(a.unit, 4.20); near(b.unit, 4.20);
});
test('1/8" at $1.90/sq in: 3 sq in -> $5.70; with adhesive $2.40 -> $7.20', () => {
  near(engine.evaluate([{ ...base, thick: 0.125 }]).items[0].unit, 5.70);
  near(engine.evaluate([{ ...base, thick: 0.125, adhesive: true }]).items[0].unit, 7.20);
});
test('adhesive adds $0.50/sq in: 3 sq in x $1.90 = $5.70', () => {
  near(engine.evaluate([{ ...base, adhesive: true }]).items[0].unit, 5.70);
});
test('quantity multiplies with no breaks: 10 x $4.20 = $42.00', () => {
  const r = engine.evaluate([{ ...base, qty: 10 }]);
  near(r.items[0].line, 42); near(r.subtotal, 42);
});
test('round valve tag priced on bounding square: 1.5" -> 2.25 sq in -> $3.15', () => {
  const r = engine.evaluate([{ type: 'valve', font: 'Arimo Bold', combo: 'Yellow / Black', shape: 'round', dia: 1.5, vNum: 'V-101', vTop: 'HWS', thick: 0.0625, holes: 2, qty: 3 }]);
  assert.ok(r.items[0].ok, r.items[0].error); near(r.items[0].unit, 3.15); near(r.items[0].line, 9.45);
});
test('ring tag, round 2" for 22 mm button: 4 sq in -> $5.60, hole drawn', () => {
  const r = engine.evaluate([{ type: 'ring', font: 'Arimo Bold', combo: 'Black / White', ringShape: 'round', ringDia: 2, button: 22, rTop: 'START', rBot: 'MOTOR 1', thick: 0.0625, qty: 1 }]);
  const it = r.items[0];
  assert.ok(it.ok, it.error); near(it.unit, 5.6);
  assert.ok(it.L.C >= 0.1, 'letters readable: ' + it.L.C);
  const svg = engine.plateSVG(it.design, it.L);
  assert.match(svg, /r="0\.44/);            // 22.5 mm hole radius = 0.443"
});
test('ring tag, rectangular 30 mm, and too-small ring rejected', () => {
  const ok = engine.evaluate([{ type: 'ring', font: 'Arimo Bold', combo: 'Red / White', ringShape: 'rect', w: 2, h: 2.5, button: 30, rTop: 'E-STOP', thick: 0.125, adhesive: true, qty: 2 }]).items[0];
  assert.ok(ok.ok, ok.error); near(ok.unit, 12.0);   // 2 x 2.5 = 5 sq in x ($1.90 + $0.50)
  const bad = engine.evaluate([{ type: 'ring', font: 'Arimo Bold', combo: 'Red / White', ringShape: 'round', ringDia: 1.25, button: 30, rTop: 'X', thick: 0.0625, qty: 1 }]).items[0];
  assert.strictEqual(bad.ok, false);
});
test('only stock colours; custom colours rejected', () => {
  assert.strictEqual(engine.evaluate([{ ...base, combo: 'Custom', bg: '#ff0000', fg: '#000000' }]).items[0].ok, false);
  assert.strictEqual(engine.evaluate([{ ...base, bg: '#ff0000' }]).items[0].design.bg, '#f5f5f2');
});
test('rejects bad input', () => {
  const bad = [{ ...base, font: 'Comic Sans' }, { ...base, thick: 0.25 }, { ...base, qty: 0 }, { ...base, w: 9999 }, { ...base, lines: [{ text: '', scale: 1 }] }, { ...base, type: 'sticker' }, null];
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
