'use strict';
const test = require('node:test');
const assert = require('node:assert');
const engine = require('../src/engine');
const { buildLightBurn } = require('../src/lightburn');
const geo = engine.geo;

const base = { type: 'nameplate', font: 'Arimo', caps: false, align: 'center', sizeBy: 'plate', w: 4, h: 2, combo: 'White / Black', thick: 0.0625, mount: 'none', qty: 1 };

test('per-line bold / italic / underline / invert in layout, preview and LightBurn', () => {
  const it = engine.evaluate([{ ...base, lines: [{ text: 'MAIN', scale: 1, b: true }, { text: 'DANGER', scale: 1, inv: true }, { text: 'Keep clear', scale: 1, i: true, u: true }] }]).items[0];
  assert.ok(it.ok, it.error);
  const [b, inv, iu] = it.L.lines;
  assert.strictEqual(b.font.w, 700); assert.strictEqual(inv.font.w, 400);
  assert.ok(inv.box && inv.box.w > inv.tw, 'invert box is wider than the text');
  assert.ok(iu.ul && iu.i);
  const svg = engine.plateSVG(it.design, it.L);
  assert.match(svg, /font-weight="700"[^>]*>MAIN</);
  assert.match(svg, /<rect [^>]*fill="#111111"\/><text [^>]*fill="#f5f5f2"[^>]*>DANGER</);   // box in letter colour, text in face colour
  assert.match(svg, /transform="matrix\(1 0 -0\.2126/);                                        // italic slant
  const lb = buildLightBurn({ evaluated: { items: [it] }, sheet: { w: 19, h: 12 }, quoteNumber: 'Q' }).sheets[0].svg;
  assert.match(lb, /fill-rule="evenodd"/);                                                     // inverted line knocks letters out of the box
  assert.ok(!/<text/.test(lb));
});

test('bold is ignored for fonts without a bold weight; styles survive sanitising', () => {
  const it = engine.evaluate([{ ...base, font: 'Allerta Stencil', lines: [{ text: 'X', scale: 1, b: true, u: 'yes' }] }]).items[0];
  assert.ok(it.ok); assert.strictEqual(it.L.lines[0].b, false); assert.strictEqual(it.design.lines[0].u, true);
});

test('ASME A13.1 pipe label suggestions from nominal pipe size', () => {
  const s = (nps, ins) => { const r = geo.pipeSuggestion(nps, ins); return [r.letter, r.length]; };
  assert.deepStrictEqual(s('1/2'), [0.5, 8]);       // OD 0.840
  assert.deepStrictEqual(s('1'), [0.5, 8]);         // OD 1.315
  assert.deepStrictEqual(s('2'), [0.75, 8]);        // OD 2.375
  assert.deepStrictEqual(s('2-1/2'), [1.25, 12]);   // OD 2.875
  assert.deepStrictEqual(s('6'), [1.25, 12]);       // OD 6.625
  assert.deepStrictEqual(s('8'), [2.5, 24]);        // OD 8.625
  assert.deepStrictEqual(s('10'), [3.5, 32]);       // OD 10.75 (over 10)
  assert.deepStrictEqual(s('16'), [3.5, 32]);
  assert.deepStrictEqual(s('1', 1), [1.25, 12]);    // 1" pipe + 1" insulation -> OD 3.315
  assert.strictEqual(geo.pipeSuggestion('3/8'), null);
});

test('pipe label grows to the ASME minimum length and height', () => {
  const it = engine.evaluate([{ ...base, type: 'pipe', arrow: 'right', font: 'Arimo Bold', lines: [{ text: 'AIR', scale: 1 }], sizeBy: 'letter', letterH: 0.75, minW: 8, minH: 1.5, pipeNPS: '2', mount: 'tie', tieW: 0.19, tieT: 0.05 }]).items[0];
  assert.ok(it.ok, it.error);
  assert.ok(it.L.W >= 8 && it.L.H >= 1.5, `${it.L.W} x ${it.L.H}`);
  assert.strictEqual(it.L.C, 0.75);
  assert.strictEqual(it.design.pipeNPS, '2');
});
