'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Markup = require('../public/markup');

test('revision letters: A -> B ... Z -> AA', () => {
  assert.strictEqual(Markup.nextRev('A'), 'B');
  assert.strictEqual(Markup.nextRev('C'), 'D');
  assert.strictEqual(Markup.nextRev('Z'), 'AA');
  assert.strictEqual(Markup.nextRev('AZ'), 'BA');
});

test('markup: positions are clamped, bad items refused, notes trimmed', () => {
  const m = Markup.cleanMarks([{ item: 0, x: 1.4, y: -0.2, text: '  Wrong spelling ' }, { item: 1, x: 0.5, y: 0.5, ax: 0.1, ay: 0.1, text: 'x' }], 2);
  assert.deepStrictEqual(m[0], { item: 0, x: 1, y: 0, text: 'Wrong spelling' });
  assert.strictEqual(m[1].ax, 0.1);
  assert.throws(() => Markup.cleanMarks([{ item: 5, x: 0, y: 0 }], 2));
  assert.match(Markup.overlaySVG(Markup.numbered(m)[1], 3, 1), /<polygon/);   // arrow head
});

test('customer marks up the proof, admin issues Rev B, approval locks the design', async () => {
  const cfg = { ...require('../src/config'), dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'lqr-')), shopEmail: 'shop@example.com', admin: { user: 'a', pass: 'b' }, quoteRateLimitPerHour: 100, baseUrl: 'http://x' };
  const { createApp } = require('../src/app');
  const { app, close } = createApp(cfg);
  const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
  const auth = { Authorization: 'Basic ' + Buffer.from('a:b').toString('base64') };
  const item = { type: 'nameplate', lines: [{ text: 'MAIN PANNEL', scale: 1 }], font: 'Arimo', caps: true, align: 'center', sizeBy: 'plate', w: 3, h: 1.5, combo: 'Red / White', mount: 'none', qty: 2 };
  const body = { customer: { name: 'Pat Tester', email: 't@example.com' }, delivery: { method: 'pickup' }, application: { purpose: 'test', location: 'indoor', sunlight: 'no', temperature: 'normal', surface: 'plastic', hazardous: 'no' }, items: [item], consent: true };
  const json = (url, data, headers = {}) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(data) });
  const outbox = () => fs.readdirSync(path.join(cfg.dataDir, 'outbox')).map((f) => fs.readFileSync(path.join(cfg.dataDir, 'outbox', f), 'utf8').replace(/=\r?\n/g, '').replace(/=3D/g, '='));
  const getQ = async (n) => (await fetch(`${base}/admin/quotes/${n}.json`, { headers: auth })).json();
  try {
    const { number } = await (await json('/api/quotes', body)).json();
    const token = /approve\/([0-9a-f]{64})/.exec(outbox().join('\n'))[1];

    let html = await (await fetch(`${base}/approve/${token}`)).text();
    assert.match(html, /Rev A/); assert.match(html, /Request changes/); assert.match(html, /src="\/approve\.js"/);
    assert.match(html, /class="mk-draw" data-item="0"/);

    // Every pin needs a note; then the request is saved, emailed and shown in the back office.
    let r = await json(`/approve/${token}/changes`, { marks: [{ item: 0, x: 0.5, y: 0.5, text: '' }] });
    assert.strictEqual(r.status, 400);
    r = await json(`/approve/${token}/changes`, { marks: [{ item: 0, x: 0.6, y: 0.55, ax: 0.2, ay: 0.2, text: 'Spelling: PANEL' }], comment: 'Make it blue' });
    assert.strictEqual(r.status, 200); assert.deepStrictEqual(await r.json(), { ok: true, rev: 'A', next: 'B' });
    assert.strictEqual((await getQ(number)).status, 'changes_requested');
    assert.ok(outbox().some((m) => /Changes requested: quote/.test(m) && /Spelling: PANEL/.test(m)), 'shop emailed');
    html = await (await fetch(`${base}/admin/quotes/${number}`, { headers: auth })).text();
    assert.match(html, /Proof revisions/); assert.match(html, /Spelling: PANEL/); assert.match(html, /class="mk-over"/);
    assert.match(html, /Edit design and issue Rev B/);
    // The customer can't approve Rev A while it is being revised.
    assert.strictEqual((await fetch(`${base}/approve/${token}`, { method: 'POST' })).status, 409);

    // Admin edits the design in the designer and saves it as Rev B.
    const items = (await (await fetch(`${base}/admin/quotes/${number}/items.json`, { headers: auth })).json());
    assert.strictEqual(items.nextRev, 'B'); assert.strictEqual(items.requests[0].notes[0].text, 'Spelling: PANEL');
    const fixed = { ...items.items[0], lines: [{ text: 'MAIN PANEL', scale: 1 }] };
    r = await json(`/admin/quotes/${number}/items`, { items: [fixed], note: 'Corrected spelling' }, { ...auth, Origin: base });
    assert.strictEqual((await json(`/admin/quotes/${number}/items`, { items: [fixed] }, { ...auth, Origin: base })).status, 400);   // a change note is required
    assert.strictEqual(r.status, 200); assert.strictEqual((await r.json()).revision, 'B');
    let q = await getQ(number);
    assert.strictEqual(q.revision, 'B'); assert.strictEqual(q.status, 'reviewing'); assert.strictEqual(q.items[0].lines[0].text, 'MAIN PANEL');
    const pdf = fs.readFileSync(path.join(cfg.dataDir, 'proofs', `${number}.pdf`));
    assert.ok(pdf.includes('Rev B'), 'proof PDF rebuilt as Rev B');
    html = await (await fetch(`${base}/approve/${token}`)).text();
    assert.match(html, /Rev B/); assert.match(html, /Revised proof issued/); assert.match(html, /Corrected spelling \(requested by customer\)/);
    assert.doesNotMatch(html, /revision limit|may be charged/);           // no free-revision limit by default

    // Approval locks the design: no more change requests or edits, only a new quote.
    r = await fetch(`${base}/approve/${token}`, { method: 'POST' }); assert.strictEqual(r.status, 200);
    q = await getQ(number); assert.strictEqual(q.status, 'approved');
    assert.strictEqual((await json(`/approve/${token}/changes`, { comment: 'one more thing' })).status, 409);
    assert.strictEqual((await json(`/admin/quotes/${number}/items`, { items: [fixed], note: 'late change' }, { ...auth, Origin: base })).status, 409);
    html = await (await fetch(`${base}/approve/${token}`)).text();
    assert.match(html, /locked for production/); assert.doesNotMatch(html, /Request changes/);
    html = await (await fetch(`${base}/admin/quotes/${number}`, { headers: auth })).text();
    assert.match(html, /Start a new quote from this design/); assert.doesNotMatch(html, /Edit design and issue/);
    r = await fetch(`${base}/admin/quotes/${number}/copy`, { method: 'POST', redirect: 'manual', headers: { ...auth, Origin: base } });
    assert.strictEqual(r.status, 303);
    const copy = /\/admin\/quotes\/(Q\d{8}-\d+)/.exec(r.headers.get('location'))[1];
    const c = await getQ(copy);
    assert.notStrictEqual(copy, number); assert.strictEqual(c.revision, 'A'); assert.strictEqual(c.status, 'reviewing'); assert.strictEqual(c.items[0].lines[0].text, 'MAIN PANEL');
  } finally { srv.close(); close(); }
});
