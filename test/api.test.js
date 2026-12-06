'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cfg = { ...require('../src/config'), dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'lq-')), shopEmail: 'shop@example.com', admin: { user: 'a', pass: 'b' }, quoteRateLimitPerHour: 100, baseUrl: 'http://x' };
const { createApp } = require('../src/app');

const item = { type: 'nameplate', lines: [{ text: 'MAIN PANEL', scale: 1 }, { text: '480V', scale: 1 }], font: 'Arimo Bold', caps: true, align: 'center', sizeBy: 'plate', w: 3, h: 1.5, combo: 'Red / White', thick: 0.0625, holes: 2, holeDia: 0.1875, inset: 0.25, qty: 4, ref: 'MCC-1' };
const body = { customer: { name: 'Test User', email: 'T@Example.com', company: 'Acme' }, delivery: { method: 'pickup' }, application: { purpose: 'MCC labelling for a new pump house', industry: 'Hydro', location: 'indoor', sunlight: 'no', temperature: 'wide', exposure: ['oil', 'washdown', 'bogus'], surface: 'painted-metal', hazardous: 'no', standard: 'CSA C22.1', neededBy: '2027-01-15' }, items: [item, { type: 'pipe', arrow: 'right', lines: [{ text: 'HOT WATER', scale: 1 }], font: 'Arimo Bold', caps: true, align: 'center', sizeBy: 'plate', w: 8, h: 1.5, combo: 'Green / White', thick: 0.0625, holes: 0, qty: 1 }], consent: true, website: '' };

test('estimate, quote, email, approve, admin', async () => {
  const { app, close } = createApp(cfg);
  const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
  const post = (p, b) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  try {
    let r = await post('/api/estimate', { items: body.items });
    const est = await r.json(); assert.ok(est.items[0].ok && est.subtotal > 0);

    r = await post('/api/quotes', { ...body, consent: false }); assert.strictEqual(r.status, 400);
    r = await post('/api/quotes', { ...body, customer: { name: 'x', email: 'bad' } }); assert.strictEqual(r.status, 400);
    r = await post('/api/quotes', { ...body, items: [{ ...item, font: 'nope' }] }); assert.strictEqual(r.status, 422);
    r = await post('/api/quotes', { ...body, application: { ...body.application, location: 'moon' } }); assert.strictEqual(r.status, 400);
    r = await post('/api/quotes', { ...body, application: { ...body.application, purpose: '' } }); assert.strictEqual(r.status, 400);
    r = await fetch(base + '/api/config'); assert.strictEqual((await r.json()).brand.length > 0, true);

    r = await post('/api/quotes', body);
    assert.strictEqual(r.status, 201);
    const out = await r.json();
    assert.match(out.number, /^Q\d{8}-\d{4}$/); assert.strictEqual(out.emailed, true);
    assert.ok(Math.abs(out.subtotal - est.subtotal) < 0.01);

    const pdf = fs.readFileSync(path.join(cfg.dataDir, 'proofs', out.number + '.pdf'));
    assert.strictEqual(pdf.slice(0, 5).toString(), '%PDF-');
    const mails = fs.readdirSync(path.join(cfg.dataDir, 'outbox'));
    assert.strictEqual(mails.length, 2);
    const eml = fs.readFileSync(path.join(cfg.dataDir, 'outbox', mails.find((m) => m.includes('t@example.com'))), 'utf8');
    const flat = eml.replace(/=\r?\n/g, '').replace(/=3D/g, '=');
    const token = /approve\/([0-9a-f]{64})/.exec(flat)[1];

    r = await fetch(`${base}/approve/${token}`); assert.strictEqual(r.status, 200);
    r = await fetch(`${base}/approve/${token}`, { method: 'POST' }); assert.strictEqual(r.status, 200);
    r = await fetch(`${base}/admin`); assert.strictEqual(r.status, 401);
    const auth = { Authorization: 'Basic ' + Buffer.from('a:b').toString('base64') };
    r = await fetch(`${base}/admin/quotes/${out.number}.json`, { headers: auth });
    const q = await r.json(); assert.strictEqual(q.status, 'approved'); assert.strictEqual(q.token, undefined);
    assert.deepStrictEqual(q.application.exposure, ['oil', 'washdown']);   // unknown values dropped
    const shop = fs.readFileSync(path.join(cfg.dataDir, 'outbox', mails.find((m) => m.includes('shop@example.com'))), 'utf8');
    assert.match(shop, /MCC labelling/); assert.match(shop, /Proof-Q/);
    r = await fetch(`${base}/admin/quotes/${out.number}/proof.pdf`, { headers: auth }); assert.strictEqual(r.headers.get('content-type'), 'application/pdf');

    r = await post('/api/quotes', { ...body, website: 'spam.example' }); assert.strictEqual(r.status, 201);   // honeypot
    r = await fetch(`${base}/index.html`); assert.strictEqual(r.status, 200);
  } finally { srv.close(); close(); }
});
