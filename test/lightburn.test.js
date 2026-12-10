'use strict';
const test = require('node:test');
const assert = require('node:assert');
const engine = require('../src/engine');
const { buildLightBurn, cleanSvg } = require('../src/lightburn');

const tag = { type: 'nameplate', lines: [{ text: 'MAIN PANEL', scale: 1 }], font: 'Arimo Bold', caps: true, align: 'center', sizeBy: 'plate', w: 3, h: 1, combo: 'White / Black', thick: 0.0625, mount: 'holes', holes: 2, holeDia: 0.1875, inset: 0.25, qty: 5 };

test('LightBurn SVG: mm units, text as outlines, engrave black / cut red, qty repeated', () => {
  const ev = engine.evaluate([tag, { type: 'ring', font: 'Arimo Bold', combo: 'Black / White', ringShape: 'round', ringMM: 60, button: 22, keyed: true, rTop: 'START', thick: 0.0625, qty: 1 }]);
  const lb = buildLightBurn({ evaluated: ev, sheet: { w: 19, h: 12 }, quoteNumber: 'Q1' });
  // Two stock colours -> two sheets, each one colour.
  assert.strictEqual(lb.sheets.length, 2); assert.strictEqual(lb.placed, 6);
  assert.deepStrictEqual(lb.sheets.map((s) => [s.combo, s.count]), [['Black / White', 1], ['White / Black', 5]]);
  const svg = lb.sheets.find((s) => s.combo === 'White / Black').svg;
  assert.match(svg, /width="482\.6mm" height="304\.8mm" viewBox="0 0 482\.6 304\.8"/);
  assert.ok(!/<text/.test(svg), 'no live text, only outlines');
  assert.strictEqual((svg.match(/<g id="item1-/g) || []).length, 5);
  assert.match(svg, /fill="#000000"/); assert.match(svg, /stroke="#FF0000"/);
  assert.match(svg, /M0 0H76\.2V25\.4H0Z/);                    // 3" x 1" outline, exactly 76.2 x 25.4 mm
});

test('spills onto more sheets; oversize tags reported', () => {
  const ev = engine.evaluate([{ ...tag, qty: 120 }, { ...tag, w: 24, h: 20, qty: 1 }]);
  const lb = buildLightBurn({ evaluated: ev, sheet: { w: 19, h: 12 }, quoteNumber: 'Q2' });
  assert.ok(lb.sheets.length >= 2); assert.strictEqual(lb.sheets.reduce((s, x) => s + x.count, 0), 120);
  assert.deepStrictEqual(lb.oversize, [2]);
});

test('customer SVG artwork is stripped of scripts before embedding', () => {
  const s = cleanSvg('<svg viewBox="0 0 10 5" onload="x()"><script>alert(1)</script><a href="javascript:x()"><rect width="10" height="5"/></a></svg>');
  assert.deepStrictEqual(s.vb, [0, 0, 10, 5]);
  assert.ok(!/script|onload|javascript/i.test(s.inner));
});
