'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const cfg = { ...require('../src/config'), dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'lqu-')), shopEmail: 'shop@example.com', admin: { user: 'a', pass: 'b' }, quoteRateLimitPerHour: 100, baseUrl: 'http://x' };
const { createApp } = require('../src/app');
const engine = require('../src/engine');
const { sniff } = require('../src/uploads');

// Tiny valid 4x2 PNG (black pixels) built in code, so the test has no binary fixtures.
function png(w, h) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  const raw = Buffer.alloc((w + 1) * h);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

test('file type detection uses content, not the file name', () => {
  assert.strictEqual(sniff(png(4, 2)), 'png');
  assert.strictEqual(sniff(Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>')), 'svg');
  assert.strictEqual(sniff(Buffer.from('%PDF-1.7 rest of file')), 'pdf');
  assert.strictEqual(sniff(Buffer.from('<html><script>alert(1)</script></html>')), null);
  assert.strictEqual(sniff(Buffer.from('MZ\x90\x00 not an image at all')), null);
});

test('logo layout: above/below text, text shrinks to make room', () => {
  const fonts = require('../src/fonts');
  const base = { type: 'nameplate', lines: [{ text: 'MAIN PANEL', scale: 1 }], font: 'Arimo Bold', caps: true, align: 'center', sizeBy: 'plate', w: 6, h: 1, combo: 'White / Black', thick: 0.0625, mount: 'none', qty: 1 };
  const [plain, above, below] = engine.evaluate([base, { ...base, logo: { id: 'a'.repeat(32), name: 'x.png', kind: 'image', aspect: 2 }, logoPos: 'above' }, { ...base, logo: { id: 'a'.repeat(32), name: 'x.png', kind: 'image', aspect: 2 }, logoPos: 'below' }]).items;
  assert.ok(above.ok && below.ok, above.error || below.error); void fonts;
  assert.ok(above.L.C < plain.L.C, 'letters get smaller to fit the logo');
  assert.ok(above.L.logo.y < above.L.lines[0].y - above.L.C, 'logo sits above the text');
  assert.ok(below.L.logo.y > below.L.lines[0].y, 'logo sits below the text');
  near(above.unit, plain.unit);                      // logo doesn't change the price
  assert.match(engine.plateSVG(above.design, above.L), /<image href="\/api\/uploads\/a{32}"/);
  assert.strictEqual(engine.evaluate([{ ...base, logo: { id: '../etc/passwd' } }]).items[0].ok, false);
  assert.strictEqual(engine.evaluate([{ ...base, type: 'valve', vNum: '1', logo: { id: 'a'.repeat(32) } }]).items[0].design.logo, null);
});

test('upload, serve safely, use in a quote, attach to shop email; password confirmation', async () => {
  const { app, close } = createApp(cfg);
  const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
  const up = (body, purpose, type = 'application/octet-stream', name = 'logo.png') => fetch(`${base}/api/uploads?purpose=${purpose}`, { method: 'POST', headers: { 'Content-Type': type, 'X-File-Name': encodeURIComponent(name) }, body });
  try {
    let r = await up(png(4, 2), 'logo', 'image/png', 'Acme Logo.png'); assert.strictEqual(r.status, 201);
    const logo = await r.json(); assert.match(logo.id, /^[0-9a-f]{32}$/); assert.strictEqual(logo.kind, 'image');
    r = await up(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 10"><script>alert(1)</script><rect width="40" height="10"/></svg>'), 'logo', 'image/svg+xml', 'mark.svg');
    const svg = await r.json(); assert.strictEqual(svg.kind, 'vector');
    r = await fetch(`${base}/api/uploads/${svg.id}`);
    assert.match(r.headers.get('content-security-policy'), /sandbox/); assert.strictEqual(r.headers.get('x-content-type-options'), 'nosniff');
    r = await up(Buffer.from('<html><script>x</script></html>'), 'logo', 'image/png', 'evil.png'); assert.strictEqual(r.status, 415);
    r = await up(Buffer.from('%PDF-1.4 x'), 'ref', 'application/pdf', 'x.pdf'); assert.strictEqual(r.status, 415);   // photos only for reference
    r = await up(png(3, 3), 'ref', 'image/png', 'old-tag.png'); const photo = await r.json(); assert.strictEqual(r.status, 201);
    r = await fetch(`${base}/api/uploads/${'0'.repeat(32)}`); assert.strictEqual(r.status, 404);

    const item = { type: 'nameplate', lines: [{ text: 'PUMP 1', scale: 1 }], font: 'Arimo Bold', caps: true, align: 'center', sizeBy: 'plate', w: 4, h: 2, combo: 'White / Black', thick: 0.0625, mount: 'none', qty: 1,
      logo: { id: logo.id, name: 'x', kind: 'image', aspect: 2 }, logoPos: 'above', refPhoto: { id: photo.id, name: 'y' } };
    const quote = (items) => fetch(`${base}/api/quotes`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer: { name: 'T', email: 't@example.com' }, delivery: { method: 'pickup' }, application: { purpose: 'x', location: 'indoor', sunlight: 'no', temperature: 'normal', surface: 'other', hazardous: 'no' }, items, consent: true, website: '' }) });
    r = await quote([{ ...item, logo: { ...item.logo, id: 'f'.repeat(32) } }]); assert.strictEqual(r.status, 422);   // unknown upload rejected
    r = await quote([{ ...item, logo: { ...item.logo, id: photo.id } }]); assert.strictEqual(r.status, 422);         // photo can't be used as a logo
    r = await quote([item]); assert.strictEqual(r.status, 201);
    const out = await r.json();
    const shopMail = fs.readdirSync(path.join(cfg.dataDir, 'outbox')).map((f) => fs.readFileSync(path.join(cfg.dataDir, 'outbox', f), 'utf8')).find((m) => /^To: shop@example\.com/m.test(m));
    assert.match(shopMail, /item1-logo-Acme Logo\.png/); assert.match(shopMail, /item1-photo-old-tag\.png/);
    const pdf = fs.readFileSync(path.join(cfg.dataDir, 'proofs', `${out.number}.pdf`));
    assert.ok(pdf.includes('/Subtype /Image'), 'logo and photo are embedded in the proof PDF');

    r = await fetch(`${base}/api/account/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'p@example.com', password: 'password123', password2: 'password124' }) });
    assert.strictEqual(r.status, 400); assert.match((await r.json()).error, /do not match/);
  } finally { srv.close(); close(); }
});

function near(a, b) { assert.ok(Math.abs(a - b) < 0.006, `${a} != ${b}`); }
