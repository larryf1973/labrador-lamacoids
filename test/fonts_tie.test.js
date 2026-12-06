'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const engine = require('../src/engine');
const fonts = require('../src/fonts');
const { buildLightBurn } = require('../src/lightburn');

test('font menu: no stencil or bold fonts offered, and it matches the page', () => {
  assert.ok(!fonts.MENU.some((k) => /stencil|bold/i.test(k)));
  fonts.MENU.forEach((k) => { assert.ok(fonts.FONTS[k], k); assert.strictEqual(fonts.FONTS[k].w, 400); });
  const page = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  assert.match(page, new RegExp(`const FONT_MENU = ${JSON.stringify(fonts.MENU).replace(/[[\]()]/g, '\\$&').replace(/","/g, "', '").replace(/^\\\["/, "\\['").replace(/"\\\]$/, "'\\]")}`));
  // every menu font has a bold weight for the per-line Bold button
  fonts.MENU.forEach((k) => assert.ok(fonts.boldKey(k), `${k} has bold`));
});

test('valve / ring "Bold text" switch uses the bold weight', () => {
  const v = { type: 'valve', font: 'Arimo', combo: 'Yellow / Black', shape: 'round', dia: 1.5, vNum: 'V-1', thick: 0.0625, mount: 'holes', qty: 1 };
  const [bold, plain] = engine.evaluate([{ ...v, boldAll: true }, { ...v, boldAll: false }]).items;
  assert.strictEqual(bold.L.font.w, 700); assert.strictEqual(plain.L.font.w, 400);
  assert.match(engine.plateSVG(bold.design, bold.L), /font-weight="700"/);
});

test('tie-wrap slot distances from the edges', () => {
  const p = { type: 'pipe', arrow: 'none', lines: [{ text: 'AIR', scale: 1 }], font: 'Arimo', sizeBy: 'plate', w: 8, h: 2, combo: 'Blue / White', thick: 0.0625, mount: 'tie', tieW: 0.19, tieT: 0.05, qty: 1 };
  const it = engine.evaluate([{ ...p, tieX: 0.5, tieY: 0.4 }]).items[0];
  assert.ok(it.ok, it.error);
  const sl = engine.geo.tieSlots(it.design, it.L.W, it.L.H);
  const centres = sl.map((r) => [+(r.x + r.w / 2).toFixed(4), +(r.y + r.h / 2).toFixed(4)]);
  assert.deepStrictEqual(centres, [[0.5, 0.4], [0.5, 1.6], [7.5, 0.4], [7.5, 1.6]]);
  // automatic placement when blank/0 is unchanged
  const auto = engine.evaluate([p]).items[0];
  assert.ok(auto.ok); assert.strictEqual(engine.geo.tiePos(auto.design, 8, 2).autoX, true);
  // problems are reported
  const bad = (o) => engine.evaluate([{ ...p, ...o }]).items[0];
  assert.match(bad({ tieY: 0.95 }).error, /run together/);
  assert.match(bad({ tieY: 0.02 }).error, /too close to the top/);
  assert.match(bad({ tieX: 0.05 }).error, /too close to the left/);
  // valve tag: top distance only
  const vt = engine.evaluate([{ type: 'valve', font: 'Arimo', combo: 'Yellow / Black', shape: 'round', dia: 2, vNum: 'V-9', thick: 0.0625, mount: 'tie', tieW: 0.19, tieT: 0.05, tieY: 0.3, qty: 1 }]).items[0];
  const vs = engine.geo.tieSlots(vt.design, vt.L.W, vt.L.H)[0];
  assert.strictEqual(+(vs.y + vs.h / 2).toFixed(4), 0.3); assert.strictEqual(+(vs.x + vs.w / 2).toFixed(4), 1);
  // the LightBurn file uses the same positions (mm): slot centre 12.7 mm from the left edge
  const svg = buildLightBurn({ evaluated: { items: [it] }, sheet: { w: 19, h: 12 }, quoteNumber: 'Q' }).sheets[0].svg;
  const slotLeft = (12.7 - (0.19 + 1 / 32) * 25.4 / 2).toFixed(3).replace(/0+$/, '');
  assert.ok(svg.includes(`M${slotLeft.replace(/^0/, '0')}`) || svg.includes(slotLeft), 'slot position in LightBurn file');
});
