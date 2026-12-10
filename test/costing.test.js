'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const costing = require('../src/costing');
const { drawingScale, ratioText } = require('../src/proof');

const inputs = { mat16: 0.10, mat18: 0.18, adhesive: 0.04, waste: 10, labourRate: 60, labourPerTag: 2, labourPerSqIn: 0.5, markup: 100, discount: 10, setupFee: 25 };

test('cost, suggested and discounted price per tag (worked by hand)', () => {
  // 3 x 1.5 in = 4.5 sq in, 1/16", no adhesive, qty 4
  //   material = 4.5 x 1.10 x 0.10 = 0.495;  labour = (2 + 0.5 x 4.5) min / 60 x $60 = 4.25
  //   cost = 4.745;  suggested = 4.745 x 2 = 9.49;  final = 9.49 x 0.90 = 8.541 -> 8.54;  line = 34.16
  // 2 x 1 in = 2 sq in, 1/8", adhesive, qty 1, item discount 0 %
  //   material = 2 x 1.1 x (0.18 + 0.04) = 0.484;  labour = 3 min = 3.00;  cost = 3.484 -> suggested 6.97 (6.968)
  const r = costing.compute(inputs, [
    { areaSqIn: 4.5, thick: 0.0625, adhesive: false, qty: 4 },
    { areaSqIn: 2, thick: 0.125, adhesive: true, qty: 1 }
  ], { 1: 0 });
  const [a, b] = r.rows;
  assert.strictEqual(a.cost, 4.75); assert.strictEqual(a.suggested, 9.49); assert.strictEqual(a.unit, 8.54); assert.strictEqual(a.line, 34.16);
  assert.ok(Math.abs(a.perSqIn - 8.54 / 4.5) < 1e-9);
  assert.strictEqual(b.suggested, 6.97); assert.strictEqual(b.unit, 6.97); assert.strictEqual(b.discountPct, 0);
  assert.strictEqual(r.totals.items, 41.13); assert.strictEqual(r.totals.subtotal, 66.13);
  assert.strictEqual(r.totals.list, 44.93); assert.strictEqual(r.totals.discount, 3.8);
});

test('inputs are bounded and fall back to previous values', () => {
  const c = costing.cleanInputs({ mat16: '-1', markup: 'abc', discount: '150', labourRate: '$75' }, { mat16: 0.2, markup: 40 });
  assert.strictEqual(c.mat16, 0.2); assert.strictEqual(c.markup, 40); assert.strictEqual(c.discount, 100); assert.strictEqual(c.labourRate, 75);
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
    let r = await form(`/admin/quotes/${n1}/costing`, { ...fields, d_1: '0', showDiscount: '1', action: 'save' });
    assert.strictEqual(r.status, 303);
    // Next job opens with the same inputs.
    const n2 = await newQuote();
    html = await (await fetch(`${base}/admin/quotes/${n2}`, { headers: auth })).text();
    assert.match(html, /name="c_labourRate"[^>]*value="60"/); assert.match(html, /name="c_setupFee"[^>]*value="25"/);
    assert.doesNotMatch(html, /First use/);

    r = await form(`/admin/quotes/${n1}/costing`, { ...fields, d_1: '0', showDiscount: '1', action: 'publish' });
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
    assert.doesNotMatch(html, /Cost|mark-up|Mark-up|labour/i);                                  // no costing on the customer page
    r = await fetch(`${base}/approve/${token}/quote.pdf`); assert.strictEqual(r.headers.get('content-type'), 'application/pdf');
    r = await fetch(`${base}/approve/${token}`, { method: 'POST' }); assert.strictEqual(r.status, 200);
    assert.strictEqual((await (await fetch(`${base}/admin/quotes/${n1}.json`, { headers: auth })).json()).status, 'approved');
  } finally { srv.close(); close(); }
});
