'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const costing = require('../src/costing');
const { drawingScale, ratioText } = require('../src/proof');

const inputs = { matThin: 0.10, matThick: 0.18, adhesive: 0.04, waste: 10, laserRate: 60, laserMin: 3, labourRate: 50, setupHours: 1, markup: 100, discount: 10 };

test('cost, suggested and net price per tag (worked by hand)', () => {
  // Order area = 4 x 4.5 + 1 x 2 = 20 sq in; design + setup = 1 h x $50 = $50, shared by area.
  // A: 3 x 1.5 in = 4.5 sq in, thin, no adhesive, qty 4, laser 3 min (job default)
  //   material = 4.5 x 1.10 x 0.10 = 0.495;  laser = 3/60 x 60 = 3.00;  setup = 50 x 4.5/20 = 11.25
  //   cost = 14.745;  suggested = 29.49;  net = 29.49 x 0.90 = 26.541 -> 26.54;  line = 106.16
  // B: 2 sq in, thick, adhesive, qty 1, laser 5 min, discount 0 %
  //   material = 2 x 1.1 x (0.18 + 0.04) = 0.484;  laser = 5.00;  setup = 50 x 2/20 = 5.00
  //   cost = 10.484;  suggested = 20.968 -> 20.97 = net
  const r = costing.compute(inputs, [
    { areaSqIn: 4.5, thick: 0.0625, adhesive: false, qty: 4 },
    { areaSqIn: 2, thick: 0.125, adhesive: true, qty: 1 }
  ], { discount: { 1: 0 }, laserMin: { 1: 5 } });
  const [a, b] = r.rows;
  assert.strictEqual(a.setup, 11.25); assert.strictEqual(a.laser, 3); assert.strictEqual(a.suggested, 29.49);
  assert.strictEqual(a.unit, 26.54); assert.strictEqual(a.line, 106.16);
  assert.ok(Math.abs(a.perSqIn - 26.54 / 4.5) < 1e-9);
  assert.strictEqual(b.setup, 5); assert.strictEqual(b.laser, 5); assert.strictEqual(b.suggested, 20.97); assert.strictEqual(b.unit, 20.97);
  assert.strictEqual(r.rows.reduce((s, x) => s + x.setup * x.qty, 0), 50);   // all setup labour recovered
  assert.strictEqual(r.totals.subtotal, 127.13); assert.strictEqual(r.totals.list, 138.93); assert.strictEqual(r.totals.discount, 11.8);
  assert.strictEqual(r.totals.laserMin, 17);
});

test('inputs are bounded and fall back to previous values', () => {
  const c = costing.cleanInputs({ matThin: '-1', markup: 'abc', discount: '150', labourRate: '$75' }, { matThin: 0.2, markup: 40 });
  assert.strictEqual(c.matThin, 0.2); assert.strictEqual(c.markup, 40); assert.strictEqual(c.discount, 100); assert.strictEqual(c.labourRate, 75);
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
    assert.match(html, /name="c_labourRate"[^>]*value="50"/); assert.match(html, /name="c_setupHours"[^>]*value="1"/);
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
