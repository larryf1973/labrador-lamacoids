'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const costing = require('../src/costing');
const { drawingScale, ratioText } = require('../src/proof');

const inputs = { sheetCost: 48, sheetL: 24, sheetW: 12, fullSheet: 0, gap: 0.125, margin: 0.25, adhesive: 0.04, laserRate: 60, labourRate: 50, setupHours: 1, markup: 100, discount: 10 };
const items = [
  { w: 3, h: 1.5, areaSqIn: 4.5, combo: 'Red / White', adhesive: false, qty: 4 },
  { w: 2, h: 1, areaSqIn: 2, combo: 'White / Black', adhesive: true, qty: 1 }
];

test('cost, suggested and net price per tag (worked by hand)', () => {
  // Sheet: $48 / (24 x 12 = 288 sq in) = $0.1667/sq in.  Order area = 4 x 4.5 + 2 = 20 sq in.
  // Design + setup = 1 h x $50 = $50, shared by area.
  // A: 4.5 sq in, qty 4, laser 3 min:  material = 4.5 x 48/288 = 0.75;  laser = 3.00;  setup = 50 x 4.5/20 = 11.25
  //    cost = 15.00;  suggested = 30.00;  net = 30.00 x 0.90 = 27.00;  line = 108.00
  // B: 2 sq in, adhesive, laser 5 min, discount 0 %:  material = 2/6 + 2 x 0.04 = 0.4133;  laser 5.00;  setup 5.00
  //    cost = 10.4133;  suggested = 20.8267 -> 20.83 = net
  const r = costing.compute(inputs, items, { discount: { 1: 0 }, laserMin: { 0: 3, 1: 5 } });   // laser minutes entered per item
  const [a, b] = r.rows;
  assert.strictEqual(a.material, 0.75); assert.strictEqual(a.setup, 11.25); assert.strictEqual(a.laser, 3);
  assert.strictEqual(a.suggested, 30); assert.strictEqual(a.unit, 27); assert.strictEqual(a.line, 108);
  assert.ok(Math.abs(a.perSqIn - 27 / 4.5) < 1e-9);
  assert.strictEqual(b.material, 0.41); assert.strictEqual(b.suggested, 20.83); assert.strictEqual(b.unit, 20.83);
  assert.strictEqual(r.rows.reduce((s, x) => s + x.setup * x.qty, 0), 50);   // all setup labour recovered
  assert.strictEqual(r.totals.subtotal, 128.83); assert.strictEqual(r.totals.list, 140.83); assert.strictEqual(r.totals.discount, 12);
  assert.strictEqual(r.totals.laserMin, 17); assert.strictEqual(r.totals.sheets, 2);   // one sheet per colour
});

test('laser minutes from engrave and cut settings (worked by hand)', () => {
  // Defaults: engrave 300 mm/s, 0.1 mm interval, 3 mm overscan; cut 15 mm/s, 1 pass; 5 s per tag; factor 1.
  // Text block 2 x 0.25 in = 50.8 x 6.35 mm -> ceil(6.35 / 0.1) = 64 lines x (50.8 + 6) / 300 = 12.117 s
  // Cut 9 in = 228.6 mm / 15 = 15.24 s.   Total 12.117 + 15.24 + 5 = 32.357 s = 0.54 min
  const p = costing.cleanInputs({});
  const geom = { engrave: [{ w: 2, h: 0.25 }], cutIn: 9 };
  assert.strictEqual(costing.laserMinutes(geom, p), 0.54);
  assert.strictEqual(costing.laserMinutes(geom, { ...p, cutPasses: 2 }), 0.79);          // + 15.24 s
  assert.strictEqual(costing.laserMinutes(geom, { ...p, laserCal: 1.5 }), 0.81);
  assert.strictEqual(costing.laserMinutes(geom, { ...p, engPower: 80, cutPower: 90 }), 0.54);   // power does not change time
  const r = costing.compute({ ...inputs, laserRate: 60 }, [{ ...items[0], qty: 1, laser: geom }], {});
  assert.strictEqual(r.rows[0].laserMin, 0.54); assert.strictEqual(r.rows[0].laser, 0.54);
});

test('order admin time is added to design + setup and spread by area', () => {
  // (1 h setup + 1 h admin) x $50 = $100 over 20 sq in -> 4.5 sq in tag carries $22.50, 2 sq in tag $10.00
  const r = costing.compute({ ...inputs, adminHours: 1 }, items, {});
  assert.strictEqual(r.rows[0].setup, 22.5); assert.strictEqual(r.rows[1].setup, 10);
  assert.strictEqual(r.totals.setup, 100); assert.strictEqual(r.totals.admin, 50);
});

test('full-sheet pricing: each colour pays for its whole sheets, shared by area', () => {
  // Red: 1 sheet ($48) over 18 sq in -> 4.5 sq in tag carries 48 x 4.5/18 = $12.00.  White: 1 sheet on one 2 sq in tag -> $48 (+ $0.08 adhesive).
  const r = costing.compute({ ...inputs, fullSheet: 1 }, items, {});
  assert.strictEqual(r.rows[0].material, 12); assert.strictEqual(r.rows[1].material, 48.08);
  assert.deepStrictEqual(r.nest.groups.map((g) => [g.combo, g.count, g.cost]), [['Red / White', 1, 48], ['White / Black', 1, 48]]);
});

test('nesting: shelves per colour, rotation, new sheet when full, oversize flagged', () => {
  const sheet = { L: 24, W: 12, gap: 0.125, margin: 0.25 };
  // Usable 23.5 x 11.5 in: 4 across (4 x 5 + 3 x 0.125 = 20.375) and 3 rows of 3 in -> 12 per sheet.
  const many = (n, extra = {}) => Array.from({ length: n }, () => ({ item: 0, w: 5, h: 3, combo: 'Red / White', ...extra }));
  assert.strictEqual(costing.nest(many(12), sheet).groups[0].sheets.length, 1);
  assert.strictEqual(costing.nest(many(13), sheet).groups[0].sheets.length, 2);
  const turned = costing.nest([{ item: 0, w: 2, h: 10, combo: 'Red / White' }], sheet).groups[0].sheets[0].placed[0];
  assert.deepStrictEqual([turned.w, turned.h, turned.turned], [10, 2, true]);   // long side along the sheet length
  const n = costing.nest([...many(2), { item: 1, w: 30, h: 2, combo: 'Red / White' }, { item: 2, w: 3, h: 1, combo: 'Blue / White' }], sheet);
  assert.deepStrictEqual(n.oversize, [1]); assert.deepStrictEqual(n.groups.map((g) => g.combo), ['Red / White', 'Blue / White']);
  // No two tags on a sheet overlap.
  const placed = costing.nest(many(12).concat(many(5, { w: 2, h: 1 })), sheet).groups[0].sheets.flatMap((s, si) => s.placed.map((p) => ({ ...p, si })));
  placed.forEach((a, i) => placed.slice(i + 1).forEach((b) => assert.ok(a.si !== b.si || a.x + a.w <= b.x + 1e-9 || b.x + b.w <= a.x + 1e-9 || a.y + a.h <= b.y + 1e-9 || b.y + b.h <= a.y + 1e-9)));
  assert.match(costing.nestSVG(costing.compute(inputs, items, {}), { 'Red / White': ['#c8102e', '#fff'] }), /<svg[\s\S]*Sheet 1: \d+% used/);
});

test('inputs are bounded and fall back to previous values', () => {
  const c = costing.cleanInputs({ sheetCost: '-1', markup: 'abc', discount: '150', labourRate: '$75' }, { sheetCost: 40, markup: 40 });
  assert.strictEqual(c.sheetCost, 40); assert.strictEqual(c.sheetL, 24); assert.strictEqual(c.gap, 0.125); assert.strictEqual(c.markup, 40); assert.strictEqual(c.discount, 100); assert.strictEqual(c.labourRate, 75);
  assert.deepStrictEqual(costing.cleanOverrides({ 0: '5', 1: '', 7: '3', x: '2' }, 2), { 0: 5 });
});

test('proof drawing scale: 1:1 when it fits letter, standard reduction otherwise', () => {
  const W = 512 / 72, H = 7.94;           // printable drawing area on the letter page
  assert.deepStrictEqual(drawingScale(6, 2, W, H), { scale: 1, ratio: 1 });
  assert.strictEqual(drawingScale(8, 2, W, H).ratio, 1.25);   // 8 / 7.11 = 1.125 -> next standard 1:1.25
  assert.strictEqual(drawingScale(24, 2, W, H).ratio, 4);     // 24 / 7.11 = 3.38 -> 1:4
  assert.strictEqual(drawingScale(12, 12, W, H).ratio, 2);    // 12 / 7.11 = 1.69 -> 1:2
  assert.strictEqual(ratioText(2.5), '1:2.5'); assert.strictEqual(ratioText(1.25), '1:1.25'); assert.strictEqual(ratioText(4), '1:4');
});

test('back office: save pricing, defaults carry over, create customer quote, approve', async () => {
  const cfg = { ...require('../src/config'), dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'lqc-')), shopEmail: 'shop@example.com', admin: { user: 'a', pass: 'b' }, quoteRateLimitPerHour: 100, baseUrl: 'http://x' };
  const { createApp } = require('../src/app');
  const { app, close } = createApp(cfg);
  const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
  const auth = { Authorization: 'Basic ' + Buffer.from('a:b').toString('base64') };
  const item = { type: 'nameplate', lines: [{ text: 'MAIN PANEL', scale: 1 }], font: 'Arimo', caps: true, align: 'center', sizeBy: 'plate', w: 3, h: 1.5, combo: 'Red / White', thick: 0.0625, mount: 'none', qty: 4 };
  const big = { ...item, type: 'pipe', arrow: 'right', w: 20, h: 3, qty: 1 };
  const body = { customer: { name: 'Test', email: 't@example.com' }, delivery: { method: 'pickup' }, application: { purpose: 'test', location: 'indoor', sunlight: 'no', temperature: 'normal', surface: 'plastic', hazardous: 'no' }, items: [item, big], consent: true };
  const newQuote = async () => (await (await fetch(base + '/api/quotes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json()).number;
  const form = (url, fields) => fetch(base + url, { method: 'POST', redirect: 'manual', headers: { ...auth, Origin: base, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) });
  try {
    const n1 = await newQuote();
    let html = await (await fetch(`${base}/admin/quotes/${n1}`, { headers: auth })).text();
    assert.match(html, /Cost calculator/); assert.match(html, /First use/);
    assert.strictEqual((await fetch(`${base}/admin/assets/costing.js`)).status, 401);          // behind the login
    assert.strictEqual((await fetch(`${base}/admin/assets/costing.js`, { headers: auth })).status, 200);
    assert.notStrictEqual((await fetch(`${base}/costing.js`)).status, 200);                    // not on the public site

    const fields = Object.fromEntries(Object.entries(inputs).map(([k, v]) => [`c_${k}`, String(v)]));
    let r = await form(`/admin/quotes/${n1}/costing`, { ...fields, d_1: '0', l_1: '5', action: 'save' });
    assert.strictEqual(r.status, 303);
    // Next job opens with the same inputs.
    const n2 = await newQuote();
    html = await (await fetch(`${base}/admin/quotes/${n2}`, { headers: auth })).text();
    assert.match(html, /name="c_labourRate"[^>]*value="50"/); assert.match(html, /name="c_sheetCost"[^>]*value="48"/);
    assert.match(html, /Material use by sheet colour/); assert.match(html, /Sheet 1: \d+% used/);
    assert.doesNotMatch(html, /First use/);

    r = await form(`/admin/quotes/${n1}/costing`, { ...fields, d_1: '0', l_1: '5', action: 'publish' });
    assert.strictEqual(r.status, 303); assert.match(decodeURIComponent(r.headers.get('location')), /Customer quote created and emailed/);
    const q = await (await fetch(`${base}/admin/quotes/${n1}.json`, { headers: auth })).json();
    assert.strictEqual(q.status, 'quoted'); assert.ok(q.costing.publishedAt);
    assert.strictEqual(q.final.subtotal, q.costing.totals.subtotal);
    const pdf = fs.readFileSync(path.join(cfg.dataDir, 'proofs', `${n1}-quote.pdf`));
    assert.strictEqual(pdf.slice(0, 5).toString(), '%PDF-');

    const mail = fs.readdirSync(path.join(cfg.dataDir, 'outbox')).map((f) => fs.readFileSync(path.join(cfg.dataDir, 'outbox', f), 'utf8')).find((m) => /your quote/.test(m));
    assert.ok(mail, 'quote email sent');
    const flat = mail.replace(/=\r?\n/g, '').replace(/=3D/g, '=');
    const token = /approve\/([0-9a-f]{64})/.exec(flat)[1];
    html = await (await fetch(`${base}/approve/${token}`)).text();
    assert.match(html, /I approve this quote and artwork/); assert.match(html, /Total \(CAD\)/);
    assert.doesNotMatch(html, /Cost|mark-up|labour|discount|list/i);                              // net prices only on the customer page
    r = await fetch(`${base}/approve/${token}/quote.pdf`); assert.strictEqual(r.headers.get('content-type'), 'application/pdf');
    r = await fetch(`${base}/approve/${token}`, { method: 'POST' }); assert.strictEqual(r.status, 200);
    assert.strictEqual((await (await fetch(`${base}/admin/quotes/${n1}.json`, { headers: auth })).json()).status, 'approved');
  } finally { srv.close(); close(); }
});

test('tax defaults to 0% unless CHARGE_TAX is set (small supplier)', () => {
  const { orderTotals } = require('../src/status');
  const t = orderTotals({ subtotal: 100, delivery: { method: 'ship', province: 'ON' }, final: {} }, 'NL');
  assert.strictEqual(t.taxRate, 0); assert.strictEqual(t.tax, 0); assert.strictEqual(t.total, 100);
  const set = orderTotals({ subtotal: 100, delivery: { method: 'pickup' }, final: { taxRate: 0.15, taxLabel: 'HST (NL)' } }, 'NL');
  assert.strictEqual(set.total, 115);   // a rate set on the order still applies
});

test('browser draft proof scales oversize tags to letter paper', () => {
  const G = require('../public/geometry.js');
  const engine = require('../src/engine');
  const it = engine.evaluate([{ type: 'pipe', arrow: 'right', lines: [{ text: 'HOT WATER', scale: 1 }], font: 'Arimo', sizeBy: 'plate', w: 20, h: 3, combo: 'Green / White', mount: 'none', qty: 1 }]).items[0];
  const sc = G.drawingScale(it.L.W, it.L.H, 7.5, 8.5);
  assert.strictEqual(sc.ratio, 3);
  assert.match(G.scaleNote(sc), /^Scale 1:3 \(33\.3% of actual size\)/);
  const svg = G.plateSVG(it.design, it.L, { faint: true }).replace(/width="[^"]*in" height="[^"]*in"/, `width="${(it.L.W * sc.scale).toFixed(4)}in" height="${(it.L.H * sc.scale).toFixed(4)}in"`);
  assert.match(svg, /width="6\.6667in" height="1\.0000in"/);
  assert.match(G.scaleNote(G.drawingScale(3, 1, 7.5, 8.5)), /^Scale 1:1/);
});
