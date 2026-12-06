'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cfg = { ...require('../src/config'), dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'lqa-')), shopEmail: 'shop@example.com', admin: { user: 'a', pass: 'b' }, quoteRateLimitPerHour: 100, baseUrl: 'http://x', gstNumber: '123456789 RT0001', businessAddress: 'Churchill Falls, NL' };
const { createApp } = require('../src/app');

const item = { type: 'nameplate', lines: [{ text: 'MAIN PANEL', scale: 1 }], font: 'Arimo Bold', caps: true, align: 'center', sizeBy: 'plate', w: 3, h: 1, combo: 'White / Black', thick: 0.0625, mount: 'rivets', rivet: 0.125, holes: 2, inset: 0.25, qty: 10 };
const application = { purpose: 'MCC', location: 'indoor', sunlight: 'no', temperature: 'normal', surface: 'painted-metal', hazardous: 'no', exposure: [] };

function client(base) {
  let cookie = '';
  return async (method, p, body, extra = {}) => {
    const headers = { ...(extra.headers || {}) };
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined && !extra.form) headers['Content-Type'] = 'application/json';
    const r = await fetch(base + p, { method, headers, body: extra.form ? new URLSearchParams(body) : body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0].includes('=;') ? '' : sc.split(';')[0];
    const type = r.headers.get('content-type') || '';
    return { status: r.status, body: type.includes('json') ? await r.json() : await r.text(), headers: r.headers };
  };
}

test('accounts, jobs, quote linking, back office and invoices', async () => {
  const { app, close } = createApp(cfg);
  const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
  const c = client(base), other = client(base);
  const adminAuth = { Authorization: 'Basic ' + Buffer.from('a:b').toString('base64'), Origin: base.replace('http://', 'http://') };
  try {
    // --- register / duplicate / login
    let r = await c('POST', '/api/account/register', { email: 'Larry@Example.com', password: 'short' }); assert.strictEqual(r.status, 400);
    r = await c('POST', '/api/account/register', { email: 'Larry@Example.com', password: 'longenough1', name: 'Larry' }); assert.strictEqual(r.status, 201);
    assert.strictEqual(r.body.user.email, 'larry@example.com');
    r = await other('POST', '/api/account/register', { email: 'larry@example.com', password: 'whatever12' }); assert.strictEqual(r.status, 409);   // unique email, case-insensitive
    r = await other('POST', '/api/account/login', { email: 'larry@example.com', password: 'wrongpass' }); assert.strictEqual(r.status, 401);
    r = await c('GET', '/api/account/me'); assert.strictEqual(r.body.user.name, 'Larry');
    // JSON-only: a cross-site form post can't log in
    r = await c('POST', '/api/account/login', { email: 'larry@example.com', password: 'longenough1' }, { form: true }); assert.strictEqual(r.status, 415);

    // --- jobs: create, update, list, other users can't see them
    r = await c('POST', '/api/jobs', { name: 'Pump house', items: [item] }); assert.strictEqual(r.status, 201);
    const jobId = r.body.job.id; assert.strictEqual(r.body.job.editable, true);
    r = await c('PUT', `/api/jobs/${jobId}`, { name: 'Pump house MCC', items: [item, { ...item, qty: 2 }] }); assert.strictEqual(r.body.job.items.length, 2);
    r = await c('PUT', `/api/jobs/${jobId}`, { items: [{ ...item, combo: 'Grey / Black' }] }); assert.strictEqual(r.status, 400);
    await other('POST', '/api/account/register', { email: 'someone@example.com', password: 'password123' });
    r = await other('GET', `/api/jobs/${jobId}`); assert.strictEqual(r.status, 404);
    r = await other('GET', '/api/jobs'); assert.strictEqual(r.body.jobs.length, 0);

    // --- submit a quote while signed in -> linked to the job, job locked
    r = await c('POST', '/api/quotes', { customer: { name: 'Larry', email: 'larry@example.com' }, delivery: { method: 'ship', name: 'L', street: '1 Main', city: 'Goose Bay', province: 'NL', postal: 'A0P 1E0' }, application, items: [item, { ...item, qty: 2 }], jobId, consent: true, website: '' });
    assert.strictEqual(r.status, 201); const number = r.body.number; assert.strictEqual(r.body.jobId, jobId);
    r = await c('GET', `/api/jobs/${jobId}`);
    assert.strictEqual(r.body.job.editable, false); assert.strictEqual(r.body.job.quote.number, number);
    near(r.body.job.quote.estimate, 50.4);        // 12 tags x 3 sq in x $1.40
    r = await c('PUT', `/api/jobs/${jobId}`, { name: 'Renamed', items: [] }); assert.strictEqual(r.body.job.items.length, 2);   // items locked
    r = await c('DELETE', `/api/jobs/${jobId}`); assert.strictEqual(r.status, 409);
    r = await c('POST', `/api/jobs/${jobId}/copy`, {}); assert.strictEqual(r.status, 201); assert.strictEqual(r.body.job.editable, true);
    r = await c('GET', '/api/jobs'); assert.strictEqual(r.body.jobs.length, 2);
    r = await c('GET', `/api/jobs/${jobId}/proof.pdf`); assert.match(r.headers.get('content-type'), /pdf/);

    // --- back office: list, detail, cross-site post blocked, update price + status
    r = await fetch(`${base}/admin`, { headers: adminAuth }); assert.strictEqual(r.status, 200); assert.match(await r.text(), new RegExp(number));
    r = await fetch(`${base}/admin/quotes/${number}`, { headers: adminAuth }); const html = await r.text(); assert.match(html, /Rivet|MAIN PANEL/);
    r = await fetch(`${base}/admin/quotes/${number}`, { method: 'POST', headers: { ...adminAuth, Origin: 'https://evil.example' }, body: new URLSearchParams({ status: 'cancelled' }) }); assert.strictEqual(r.status, 403);
    r = await fetch(`${base}/admin/quotes/${number}`, { method: 'POST', redirect: 'manual', headers: adminAuth, body: new URLSearchParams({ status: 'quoted', subtotal: '45.00', shipping: '12.50', taxLabel: 'HST (NL)', taxRate: '15', carrier: 'Canada Post', trackingNumber: '1234', adminNotes: 'rush', notify: '1', message: 'Thanks!' }) });
    assert.strictEqual(r.status, 303);
    r = await c('GET', `/api/jobs/${jobId}`);
    const q = r.body.job.quote;
    assert.strictEqual(q.status, 'quoted'); near(q.subtotal, 45); near(q.tax, 8.63); near(q.total, 66.13);
    assert.strictEqual(q.tracking.number, '1234');
    assert.ok(!JSON.stringify(r.body).includes('rush'), 'internal notes are never sent to the customer');
    const outbox = fs.readdirSync(path.join(cfg.dataDir, 'outbox'));
    assert.ok(outbox.some((f) => fs.readFileSync(path.join(cfg.dataDir, 'outbox', f), 'utf8').includes('Quote sent')));

    // --- invoice: create, PDF, email, paid; customer can download it, other user can't
    r = await fetch(`${base}/admin/quotes/${number}/invoice`, { method: 'POST', redirect: 'manual', headers: adminAuth }); assert.strictEqual(r.status, 303);
    r = await fetch(`${base}/admin/quotes/${number}.json`, { headers: adminAuth }); const data = await r.json();
    const inv = data.invoices[0]; assert.match(inv.number, /^INV-\d{4}-\d{4}$/); near(inv.total, 66.13);
    assert.ok(inv.lines.some((l) => /adjustment/i.test(l.description)));      // 45.00 vs 50.40 estimate
    r = await fetch(`${base}/admin/invoices/${inv.number}.pdf`, { headers: adminAuth }); assert.strictEqual((await r.arrayBuffer()).byteLength > 1000, true);
    r = await fetch(`${base}/admin/invoices/${inv.number}/email`, { method: 'POST', redirect: 'manual', headers: adminAuth }); assert.strictEqual(r.status, 303);
    r = await fetch(`${base}/admin/invoices/${inv.number}/paid`, { method: 'POST', redirect: 'manual', headers: adminAuth, body: new URLSearchParams({ paid: '1' }) }); assert.strictEqual(r.status, 303);
    r = await c('GET', `/api/jobs/${jobId}`); assert.strictEqual(r.body.job.quote.invoices[0].status, 'paid');
    r = await c('GET', `/api/jobs/${jobId}/invoices/${inv.number}.pdf`); assert.match(r.headers.get('content-type'), /pdf/);
    r = await other('GET', `/api/jobs/${jobId}/invoices/${inv.number}.pdf`); assert.strictEqual(r.status, 404);
    r = await fetch(`${base}/admin/invoices`, { headers: adminAuth }); assert.match(await r.text(), new RegExp(inv.number));
    r = await fetch(`${base}/admin/customers`, { headers: adminAuth }); assert.match(await r.text(), /larry@example.com/);

    // --- password reset
    r = await c('POST', '/api/account/forgot', { email: 'larry@example.com' }); assert.strictEqual(r.status, 200);
    const resetMail = fs.readdirSync(path.join(cfg.dataDir, 'outbox')).map((f) => fs.readFileSync(path.join(cfg.dataDir, 'outbox', f), 'utf8')).find((m) => m.includes('reset your password'));
    const token = /reset\/([0-9a-f]{64})/.exec(resetMail.replace(/=\r?\n/g, '').replace(/=3D/g, '='))[1];
    r = await c('POST', `/reset/${token}`, { password: 'brandnewpass' }, { form: true }); assert.strictEqual(r.status, 200);
    r = await c('GET', '/api/account/me'); assert.strictEqual(r.body.user, null);                 // other sessions signed out
    r = await c('POST', `/reset/${token}`, { password: 'again12345' }, { form: true }); assert.strictEqual(r.status, 404);   // single use
    r = await c('POST', '/api/account/login', { email: 'larry@example.com', password: 'brandnewpass' }); assert.strictEqual(r.status, 200);
    r = await c('POST', '/api/account/logout', {}); r = await c('GET', '/api/account/me'); assert.strictEqual(r.body.user, null);
  } finally { srv.close(); close(); }
});

function near(a, b) { assert.ok(Math.abs(a - b) < 0.006, `${a} != ${b}`); }
