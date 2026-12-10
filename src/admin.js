'use strict';
/*
 * Back office at /admin (HTTP basic auth: ADMIN_USER / ADMIN_PASS).
 * Quotes and orders: status workflow, final pricing, tracking, notes, history.
 * Invoices: create from an order, PDF, email to customer, mark paid, void. Customer list.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const engine = require('./engine');
const { STATUSES, KEYS, adminLabel, customerLabel, orderTotals, taxFor, isLocked } = require('./status');
const Markup = require('../public/markup');
const { buildProofPDF } = require('./proof');
const { buildInvoicePDF } = require('./invoice');
const { buildLightBurn } = require('./lightburn');
const costing = require('./costing');
const { laserGeom } = require('./laser');

const { esc } = engine;
const NUMBER_RE = /^Q\d{8}-\d{4,}$/;
const INV_RE = /^INV-\d{4}-\d{4,}$/;
const money = (n) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n);
const line = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const text = (s, max) => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max);
const numOrNull = (v) => { const n = parseFloat(String(v ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(n) && n >= 0 && n < 1e7 ? Math.round(n * 100) / 100 : null; };
const pill = (k) => `<span class="pill s-${esc(k)}">${esc(adminLabel(k))}</span>`;

const CSS = `
:root{--blue:#0067a5;--green:#00843d;--ink:#1b2430;--mut:#5b6675;--line:#d8dde5}
*{box-sizing:border-box}body{margin:0;font:14px/1.45 system-ui,Segoe UI,Roboto,Arial,sans-serif;color:var(--ink);background:#f3f6f8}
header{background:#fff;border-bottom:5px solid var(--blue);box-shadow:inset 0 -2px 0 var(--green);padding:10px 20px;display:flex;gap:18px;align-items:center;flex-wrap:wrap}
header b{color:var(--green);font-size:17px}header a{color:var(--blue);text-decoration:none;font-weight:600}header a.on{text-decoration:underline}
main{max-width:1200px;margin:0 auto;padding:16px}
.card{background:#fff;border:1px solid var(--line);border-radius:8px;padding:14px 16px;margin-bottom:14px}
h1{font-size:20px;margin:0 0 10px}h2{font-size:14px;text-transform:uppercase;letter-spacing:.05em;color:var(--blue);margin:0 0 10px}
table{border-collapse:collapse;width:100%}th,td{padding:6px 8px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{font-size:12px;color:var(--mut);text-transform:uppercase}td.r,th.r{text-align:right}
a{color:var(--blue)}.mut{color:var(--mut)}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px}
.kv td:first-child{color:var(--mut);width:40%}
.pill{display:inline-block;padding:2px 8px;border-radius:10px;font-size:12px;background:#e8edf2;white-space:nowrap}
.s-new,.s-proof_sent{background:#fff1c2}.s-reviewing{background:#e3ecff}.s-quoted{background:#efe3ff}.s-changes_requested{background:#ffe0cc}.s-approved{background:#d8f2e0}
.s-in_production{background:#d3ecf7}.s-shipped{background:#cfeee0}.s-completed{background:#e2e6ea}.s-cancelled{background:#f6d9d6}
.s-paid{background:#d8f2e0}.s-unpaid{background:#fff1c2}.s-void{background:#eee}
.tabs a{display:inline-block;margin:0 6px 6px 0;padding:5px 10px;border:1px solid var(--line);border-radius:6px;text-decoration:none;background:#fff}
.tabs a.on{background:var(--green);border-color:var(--green);color:#fff}
form.inline{display:inline}input,select,textarea{font:inherit;padding:6px 8px;border:1px solid var(--line);border-radius:5px;width:100%}
label{display:block;font-size:12.5px;color:var(--mut);margin-bottom:8px}.row{display:flex;gap:10px 14px;flex-wrap:wrap;align-items:flex-end}
.row>label{flex:1 1 0;min-width:max(140px,min-content);white-space:nowrap}.row>label>input,.row>label>select{display:block;margin-top:3px}
button{font:inherit;padding:7px 14px;border-radius:6px;border:1px solid var(--line);background:#fff;cursor:pointer}
button.pri{background:var(--blue);border-color:var(--blue);color:#fff;font-weight:600}button.ok{background:var(--green);border-color:var(--green);color:#fff}
.thumb svg{max-width:130px;height:auto;display:block}.flash{background:#e6f4ea;color:#1b5e20;padding:8px 12px;border-radius:6px;margin-bottom:12px}
.err{background:#fdecea;color:#b3261e}.chk{display:flex;gap:6px;align-items:center;color:var(--ink);font-size:14px}.chk input{width:auto}
.stat{font-size:22px;font-weight:700}
.mk-row{display:flex;flex-wrap:wrap;gap:14px}.mk-fig{margin:6px 0}.mk-fig figcaption{font-size:12px;color:var(--mut);margin-bottom:3px}.mk-draw{position:relative}.mk-draw>svg:first-child{display:block;width:100%;height:auto}
.req{border-left:4px solid #d0021b;padding:2px 12px;margin:8px 0;background:#fffafa}.mk-notes{margin:6px 0 8px;padding-left:18px}.mk-notes li{list-style:none}
.cost-in{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px 22px;border:1px solid var(--line);border-radius:8px;padding:8px 12px 10px;margin:0 0 12px;align-items:end}
.cost-in legend{font-weight:600;color:var(--blue);padding:0 6px}
.cost-in label{display:flex;flex-direction:column;justify-content:flex-end;margin:0;height:100%}
.cost-in label .lb{white-space:nowrap;line-height:1.3}
.cost-in label.chk{flex-direction:row;align-items:center;justify-content:flex-start;align-self:end;min-height:34px;height:auto;white-space:nowrap}
.cost-in .u{display:grid;grid-template-columns:1fr 62px;align-items:center;gap:6px;margin-top:3px}.cost-in .u input{text-align:right;height:34px}
.cost-in .u em{font-style:normal;color:var(--mut);white-space:nowrap;font-size:12px}
table.cost td,table.cost th{white-space:nowrap}table.cost input{width:70px;padding:3px 5px;text-align:right}
table.cost .k{background:#f6f9fb}table.cost tfoot td{font-weight:700;border-top:2px solid var(--line)}
.sum{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin:10px 0}.sum div{background:#f6f9fb;border-radius:6px;padding:6px 10px}.sum b{display:block;font-size:16px}`;
const COST_KEY = 'costInputs';   // settings row: the last cost inputs used, offered as defaults on the next job
const r2 = costing.r2;
const now = () => new Date().toISOString();
/** What the cost calculator needs about each tag. Area is the bounding rectangle, as in the website pricing. */
const costItems = (ev) => ev.items.map((it) => (it.ok
  ? { w: it.L.W, h: it.L.H, combo: it.design.combo, areaSqIn: it.L.W * it.L.H, laser: laserGeom(it.design, it.L), adhesive: it.design.adhesive, qty: it.design.qty, webUnit: it.unit }
  : { w: 0, h: 0, combo: '', areaSqIn: 0, adhesive: false, qty: 0, webUnit: 0 }));

function createAdminRouter({ db, cfg, mailer, describeApplication, uploads }) {
  const r = express.Router();
  /** Saved costing for a quote, or the last-used inputs when this quote has none yet. */
  function costingFor(q, ev) {
    const saved = q.costing || {};
    const inputs = costing.cleanInputs(saved.inputs || db.getSetting(COST_KEY, costing.DEFAULTS));
    const ov = saved.overrides || {};
    const overrides = { discount: costing.cleanOverrides(ov.discount, ev.items.length), laserMin: costing.cleanOverrides(ov.laserMin, ev.items.length, 600) };
    return { inputs, overrides, saved, result: costing.compute(inputs, costItems(ev), overrides) };
  }
  const proofDir = path.join(cfg.dataDir, 'proofs');
  const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();

  // ---- basic auth ----
  r.use((req, res, next) => {
    if (!cfg.admin.user || !cfg.admin.pass) return res.status(503).send('Admin disabled: set ADMIN_USER and ADMIN_PASS.');
    const [u, p] = Buffer.from((req.headers.authorization || '').replace(/^Basic /, ''), 'base64').toString().split(/:(.*)/s);
    const ok = crypto.timingSafeEqual(sha(u || ''), sha(cfg.admin.user)) & crypto.timingSafeEqual(sha(p || ''), sha(cfg.admin.pass));
    if (!ok) { res.set('WWW-Authenticate', 'Basic realm="admin"'); return res.status(401).send('Authentication required'); }
    // 'same-origin' so the browser includes an Origin header on the back office's own form posts (checked below).
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'same-origin' });
    next();
  });
  // ---- browsers re-send basic-auth credentials automatically, so block cross-site form posts ----
  r.use((req, res, next) => {
    if (req.method !== 'POST') return next();
    const site = req.get('sec-fetch-site');
    if (site) return site === 'same-origin' ? next() : res.status(403).send('Blocked: request did not come from this site.');
    const src = req.get('origin') || req.get('referer') || '';
    let host = '';
    try { host = new URL(src).host; } catch (e) { /* missing or bad header */ }
    if (host !== req.get('host')) return res.status(403).send('Blocked: request did not come from this site.');
    next();
  });
  r.use(express.urlencoded({ extended: false, limit: '100kb' }));

  // Cost calculator scripts: served only behind the admin login, never from the public folder.
  r.get('/assets/costing.js', (req, res) => res.type('application/javascript').sendFile(path.join(__dirname, 'costing.js')));
  r.get('/assets/costing-ui.js', (req, res) => res.type('application/javascript').sendFile(path.join(__dirname, 'admin-costing-ui.js')));

  const page = (title, active, body, flash) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} - ${esc(cfg.brand)} admin</title><style>${CSS}</style>
<header><b>${esc(cfg.brand)} · Back office</b>
<a href="/admin" class="${active === 'quotes' ? 'on' : ''}">Quotes &amp; orders</a>
<a href="/admin/invoices" class="${active === 'invoices' ? 'on' : ''}">Invoices</a>
<a href="/admin/customers" class="${active === 'customers' ? 'on' : ''}">Customers</a>
<span style="flex:1"></span><a href="/" target="_blank" rel="noopener">Open website ↗</a></header>
<main>${flash ? `<div class="flash${flash.startsWith('!') ? ' err' : ''}">${esc(flash.replace(/^!/, ''))}</div>` : ''}${body}</main></html>`;
  const back = (res, url, msg) => res.redirect(303, `${url}${url.includes('?') ? '&' : '?'}msg=${encodeURIComponent(msg)}`);

  // ---------------- quotes list ----------------
  r.get('/', (req, res) => {
    const status = KEYS.includes(req.query.status) ? req.query.status : '';
    const q = line(req.query.q, 80);
    const counts = db.statusCounts();
    const open = ['new', 'proof_sent', 'reviewing', 'quoted', 'changes_requested', 'approved', 'in_production'].reduce((s, k) => s + (counts[k] || 0), 0);
    const unpaid = db.listInvoices().filter((i) => i.status === 'unpaid');
    const rows = db.listQuotes({ status, q }).map((x) => {
      const t = orderTotals({ ...x, delivery: {} }, cfg.homeProvince);
      return `<tr><td><a href="/admin/quotes/${esc(x.number)}">${esc(x.number)}</a></td><td>${esc(x.created_at.slice(0, 10))}</td>
      <td>${esc(x.customer.name)}${x.customer.company ? `<br><span class="mut">${esc(x.customer.company)}</span>` : ''}${x.user_id ? ' <span class="pill">account</span>' : ''}</td>
      <td>${pill(x.status)}</td><td class="r">${money(x.subtotal)}</td><td class="r">${t.priced ? money(t.subtotal) : '<span class="mut">-</span>'}</td></tr>`;
    }).join('');
    const tabs = [['', 'All']].concat(STATUSES.filter(([k]) => k !== 'proof_sent' || counts[k]).map(([k, l]) => [k, l]))
      .map(([k, l]) => `<a class="${k === status ? 'on' : ''}" href="/admin${k ? '?status=' + k : ''}">${esc(l)}${k && counts[k] ? ` (${counts[k]})` : ''}</a>`).join('');
    res.send(page('Quotes', 'quotes', `
      <div class="grid">
        <div class="card"><div class="mut">Open quotes &amp; orders</div><div class="stat">${open}</div></div>
        <div class="card"><div class="mut">New requests to review</div><div class="stat">${(counts.new || 0) + (counts.proof_sent || 0)}</div></div>
        <div class="card"><div class="mut">Unpaid invoices</div><div class="stat">${unpaid.length} · ${money(unpaid.reduce((s, i) => s + i.total, 0))}</div></div>
      </div>
      <div class="card"><div class="tabs">${tabs}</div>
      <form method="get" action="/admin" class="row" style="margin:6px 0 10px">${status ? `<input type="hidden" name="status" value="${esc(status)}">` : ''}
        <label style="flex:3">Search by quote number, name, company or email<input name="q" value="${esc(q)}"></label><label style="flex:0;align-self:end"><button>Search</button></label></form>
      <table><tr><th>Quote</th><th>Date</th><th>Customer</th><th>Status</th><th class="r">Website estimate</th><th class="r">Your price</th></tr>${rows || '<tr><td colspan="6" class="mut">No quotes.</td></tr>'}</table></div>`, req.query.msg));
  });

  // ---------------- one quote ----------------
  const getQuote = (req, res) => {
    const q = NUMBER_RE.test(req.params.number) ? db.quoteByNumber(req.params.number) : null;
    if (!q) { res.status(404).send(page('Not found', 'quotes', '<h1>Quote not found</h1>')); return null; }
    return q;
  };

  r.get('/quotes/:number.json', (req, res) => {
    const q = getQuote(req, res); if (!q) return;
    const { token, ...safe } = q;
    res.json({ ...safe, events: db.events(q.number), invoices: db.invoicesForQuote(q.number) });
  });
  r.get('/quotes/:number/proof.pdf', async (req, res) => {
    const q = getQuote(req, res); if (!q) return;
    const file = path.join(proofDir, `${q.number}.pdf`);
    const pdf = fs.existsSync(file) ? fs.readFileSync(file) : await buildProofPDF(proofArgs(q, engine.evaluate(q.items, cfg.limits)));
    res.type('application/pdf').send(pdf);
  });

  r.get('/quotes/:number/quote.pdf', (req, res) => {
    const q = getQuote(req, res); if (!q) return;
    const file = path.join(proofDir, `${q.number}-quote.pdf`);
    if (!fs.existsSync(file)) return res.status(404).send(page('No quote', 'quotes', '<h1>No customer quote has been created yet</h1>'));
    res.type('application/pdf').set('Content-Disposition', `inline; filename="Quote-${q.number}.pdf"`).send(fs.readFileSync(file));
  });

  // ---------------- proof revisions, customer mark-up and the approval lock ----------------
  const fmtAt = (iso) => new Date(iso).toLocaleString('en-CA', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/Toronto' });
  const REV_KIND = { request: 'Changes requested', revision: 'Revised proof issued', approved: 'Approved and locked', copied: 'Copied from another quote' };
  const proofArgs = (q, ev, extra = {}) => ({ brand: cfg.brand, quote: q, evaluated: ev, appRows: describeApplication(q.application), loadUpload: uploads.load, revisions: db.revisions(q.number), ...extra });

  function markedUp(ev, marks) {
    const by = Markup.numbered(marks);
    return Object.keys(by).map((k) => {
      const it = ev.items[k];
      if (!it || !it.ok) return '';
      const px = Math.round(Math.min(560, Math.max(220, it.L.W * 90)));   // drawing width on screen
      return `<figure class="mk-fig"><figcaption>Item ${+k + 1}: ${esc(engine.activeLines(it.design).map((l) => l.text).join(' / '))}</figcaption><div class="mk-draw" style="width:min(100%,${px}px)">${engine.plateSVG(it.design, it.L)}${Markup.overlaySVG(by[k], it.L.W, it.L.H, { r: 11 * it.L.W / px })}</div></figure>`;
    }).join('');
  }
  function revisionsCard(q, ev) {
    const revs = db.revisions(q.number), rev = q.revision || 'A', locked = isLocked(q.status);
    const open = revs.filter((x) => x.kind === 'request' && x.status === 'open');
    const reqs = open.map((x) => {
      const notes = x.marks.map((m, i) => `<li><b>${i + 1}.</b> Item ${m.item + 1}${m.ax != null ? ' (arrow)' : ''}: ${esc(m.text)}</li>`).join('');
      return `<div class="req"><p><b>${esc(x.by)}</b> asked for changes to <b>Rev ${esc(x.rev)}</b> on ${esc(fmtAt(x.at))}</p>
        <div class="mk-row">${markedUp(ev, x.marks)}</div>${notes ? `<ol class="mk-notes">${notes}</ol>` : ''}${x.note ? `<p><b>General comments:</b> ${esc(x.note)}</p>` : ''}</div>`;
    }).join('');
    const log = revs.map((x) => `<tr><td>Rev ${esc(x.rev)}</td><td>${esc(fmtAt(x.at))}</td><td>${esc(REV_KIND[x.kind] || x.kind)}${x.kind === 'request' ? ` <span class="pill">${esc(x.status)}</span>` : ''}</td><td>${esc(x.by)}</td><td>${esc(x.note)}${x.marks.length ? ` <span class="mut">(${x.marks.length} note${x.marks.length > 1 ? 's' : ''} on the proof)</span>` : ''}</td></tr>`).join('');
    const issued = revs.filter((x) => x.kind === 'revision').length;
    const action = locked
      ? `<p class="err" style="padding:6px 10px;border-radius:6px">Rev ${esc(rev)} was approved by the customer. The design is locked; a change needs a new quote.</p>
         <form method="post" action="/admin/quotes/${esc(q.number)}/copy"><button class="pri">Start a new quote from this design</button> <span class="mut">Copies the customer, application and tags into a new quote (Rev A) for you to edit and price.</span></form>`
      : `<p><a href="/?editQuote=${esc(q.number)}" target="_blank" rel="noopener"><button type="button" class="pri">Edit design and issue Rev ${esc(Markup.nextRev(rev))}</button></a>
         <span class="mut">Opens the designer with this quote's tags. Save there to issue Rev ${esc(Markup.nextRev(rev))} and rebuild the proof, then use Create customer quote below to send it.</span></p>`;
    return `<div class="card"><h2>Proof revisions &amp; change requests</h2>
      <p>Current proof: <b>Rev ${esc(rev)}</b> · ${issued} revision${issued === 1 ? '' : 's'} issued${cfg.freeRevisions ? ` · ${cfg.freeRevisions} included in the price` : ' · no revision limit'}</p>
      ${reqs || '<p class="mut">No open change requests.</p>'}
      ${action}
      ${log ? `<h3 style="font-size:13px;margin:14px 0 6px">Change log</h3><table><tr><th>Rev</th><th>When (Toronto)</th><th>What</th><th>By</th><th>Notes</th></tr>${log}</table>` : ''}</div>`;
  }

  /** The quote's tags for the designer's back-office edit mode. */
  r.get('/quotes/:number/items.json', (req, res) => {
    const q = getQuote(req, res); if (!q) return;
    const rev = q.revision || 'A';
    const requests = db.revisions(q.number).filter((x) => x.kind === 'request' && x.status === 'open')
      .map((x) => ({ rev: x.rev, at: x.at, by: x.by, comment: x.note, notes: x.marks.map((m, i) => ({ n: i + 1, item: m.item + 1, text: m.text })) }));
    res.json({ number: q.number, revision: rev, nextRev: Markup.nextRev(rev), locked: isLocked(q.status), status: q.status, items: q.items, requests });
  });
  /** Save edited tags as the next proof revision (Rev B, C ...). Refused once the customer has approved. */
  r.post('/quotes/:number/items', async (req, res) => {
    const q = getQuote(req, res); if (!q) return;
    if (isLocked(q.status)) return res.status(409).json({ error: `Rev ${q.revision || 'A'} is approved and locked. Start a new quote from this design instead.` });
    const b = req.body || {};
    if (!Array.isArray(b.items) || !b.items.length) return res.status(400).json({ error: 'Add at least one tag.' });
    if (b.items.length > cfg.limits.maxItems) return res.status(400).json({ error: `Maximum ${cfg.limits.maxItems} items per quote.` });
    const note = text(b.note, 1000);
    if (!note) return res.status(400).json({ error: 'Describe what changed (it goes in the change log the customer sees).' });
    const ev = engine.evaluate(b.items, cfg.limits, { upload: uploads.getRow });
    const bad = ev.items.findIndex((i) => !i.ok);
    if (bad >= 0) return res.status(422).json({ error: `Item ${bad + 1}: ${ev.items[bad].error}` });
    const from = q.revision || 'A', rev = Markup.nextRev(from);
    const asked = db.revisions(q.number).some((x) => x.kind === 'request' && x.status === 'open');
    db.setRevisionItems(q.number, rev, ev.items.map((i) => i.design), ev.subtotal);
    db.closeRequests(q.number, 'addressed');
    db.addRevision(q.number, { rev, kind: 'revision', by: cfg.brand, note: asked ? `${note} (requested by customer)` : note, items: ev.items.map((i) => i.design), status: 'closed' });
    // The old customer quote no longer matches the tags: re-price and send it again with Create customer quote.
    if (q.costing && q.costing.publishedAt) db.setCosting(q.number, { ...q.costing, publishedAt: null, published: null });
    try { fs.rmSync(path.join(proofDir, `${q.number}-quote.pdf`), { force: true }); } catch (e) { /* ignore */ }
    const updated = db.quoteByNumber(q.number);
    try { fs.writeFileSync(path.join(proofDir, `${q.number}.pdf`), await buildProofPDF(proofArgs(updated, ev))); } catch (e) { console.error(`[admin ${q.number}] proof PDF failed:`, e.message); }
    db.setStatus(q.number, 'reviewing', { note: `Rev ${rev} prepared from Rev ${from}: ${note}`, byAdmin: true });
    res.json({ ok: true, revision: rev, url: `/admin/quotes/${q.number}?msg=${encodeURIComponent(`Rev ${rev} saved and the proof rebuilt. Check the pricing, then use Create customer quote to send Rev ${rev} to the customer.`)}` });
  });
  /** After approval the design is locked: copy it into a new quote for the change. */
  r.post('/quotes/:number/copy', (req, res) => {
    const q = getQuote(req, res); if (!q) return;
    const rec = db.createQuote({ customer: q.customer, delivery: q.delivery, application: q.application, items: q.items, subtotal: q.subtotal, ip: 'admin', userId: q.user_id, jobId: null });
    db.addRevision(rec.number, { rev: 'A', kind: 'copied', by: cfg.brand, note: `Copied from ${q.number} Rev ${q.revision || 'A'} (approved and locked)`, status: 'closed' });
    db.setStatus(rec.number, 'reviewing', { note: `Created from ${q.number} Rev ${q.revision || 'A'} for a change after approval`, byAdmin: true });
    db.addEvent(q.number, `Change after approval: new quote ${rec.number} started from this design`);
    back(res, `/admin/quotes/${rec.number}`, `New quote ${rec.number} created from ${q.number}. Edit the design, price it and send it to the customer.`);
  });

  // ---- LightBurn production file(s) ----
  const lightburnFor = (q) => buildLightBurn({ evaluated: engine.evaluate(q.items, cfg.limits), sheet: cfg.laserSheet, quoteNumber: q.number, loadUpload: uploads.load });
  r.get('/quotes/:number/lightburn.svg', (req, res) => {
    const q = getQuote(req, res); if (!q) return;
    const lb = lightburnFor(q);
    const i = Math.max(1, parseInt(req.query.sheet, 10) || 1) - 1;
    if (!lb.sheets[i]) return res.status(404).send(page('No sheet', 'quotes', '<h1>No tags to export</h1>'));
    const suffix = lb.sheets.length > 1 ? `-sheet${i + 1}of${lb.sheets.length}` : '';
    db.addEvent(q.number, `LightBurn file downloaded${suffix ? ` (sheet ${i + 1} of ${lb.sheets.length})` : ''}`);
    res.type('image/svg+xml').set('Content-Disposition', `attachment; filename="${q.number}${suffix}.svg"`).send(lb.sheets[i].svg);
  });

  r.get('/quotes/:number', (req, res) => {
    const q = getQuote(req, res); if (!q) return;
    const ev = engine.evaluate(q.items, cfg.limits);
    const t = orderTotals(q, cfg.homeProvince);
    const c = q.customer, d = q.delivery, f = q.final || {}, tr = q.tracking || {};
    const user = q.user_id ? db.userById(q.user_id) : null;
    const items = ev.items.map((it, i) => it.ok ? `<tr><td class="thumb">${engine.plateSVG(it.design, it.L)}</td>
      <td><b>${i + 1}. ${esc(engine.TYPE_NAMES[it.design.type])}</b><br>${esc(engine.activeLines(it.design).map((l) => l.text).join(' / '))}
      <br><span class="mut">${it.L.W.toFixed(3)}" x ${it.L.H.toFixed(3)}" · ${engine.STOCK.label} · ${esc(engine.geo.comboLabel(it.design.combo))}${it.design.ref ? ' · ref ' + esc(it.design.ref) : ''}</span>${it.design.logo ? `<br>Logo: <a href="/api/uploads/${esc(it.design.logo.id)}" target="_blank" rel="noopener">${esc(it.design.logo.name)}</a> (${esc(it.design.logoPos)} text)` : ''}${it.design.refPhoto ? `<br>Reference photo: <a href="/api/uploads/${esc(it.design.refPhoto.id)}" target="_blank" rel="noopener">${esc(it.design.refPhoto.name)}</a>` : ''}</td>
      <td class="r">${it.design.qty}</td><td class="r">${money(it.unit)}</td><td class="r">${money(it.line)}</td></tr>` : `<tr><td colspan="5" class="err">Item ${i + 1}: ${esc(it.error)}</td></tr>`).join('');
    const invoices = db.invoicesForQuote(q.number).map((inv) => `<tr><td><a href="/admin/invoices/${esc(inv.number)}.pdf" target="_blank">${esc(inv.number)}</a></td><td>${esc(inv.created_at.slice(0, 10))}</td>
      <td class="r">${money(inv.total)}</td><td>${pill(inv.status)}${inv.emailed_at ? ` <span class="mut">emailed ${esc(inv.emailed_at.slice(0, 10))}</span>` : ''}</td><td>
      ${inv.status !== 'void' ? `<form class="inline" method="post" action="/admin/invoices/${esc(inv.number)}/email"><button>Email to customer</button></form>
      <form class="inline" method="post" action="/admin/invoices/${esc(inv.number)}/paid"><input type="hidden" name="paid" value="${inv.status === 'paid' ? '0' : '1'}"><button class="${inv.status === 'paid' ? '' : 'ok'}">${inv.status === 'paid' ? 'Mark unpaid' : 'Mark paid'}</button></form>
      <form class="inline" method="post" action="/admin/invoices/${esc(inv.number)}/void"><button>Void</button></form>` : ''}</td></tr>`).join('');
    const history = db.events(q.number).map((e) => `<tr><td>${esc(e.at.slice(0, 16).replace('T', ' '))}</td><td>${e.status ? pill(e.status) : ''}</td><td>${esc(e.note)}${e.emailed ? ' <span class="pill">customer emailed</span>' : ''}</td></tr>`).join('');
    const statusOpts = STATUSES.filter(([k]) => k !== 'proof_sent' || q.status === 'proof_sent').map(([k, l]) => `<option value="${k}" ${k === q.status ? 'selected' : ''}>${esc(l)}</option>`).join('');
    const kv = (rows) => `<table class="kv">${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>`;
    res.send(page(q.number, 'quotes', `
      <h1>${esc(q.number)} ${pill(q.status)}</h1>
      <p class="mut">Received ${esc(q.created_at.slice(0, 16).replace('T', ' '))} UTC · <a href="/admin/quotes/${esc(q.number)}/proof.pdf" target="_blank">Proof sheet PDF</a>${fs.existsSync(path.join(proofDir, `${q.number}-quote.pdf`)) ? ` · <a href="/admin/quotes/${esc(q.number)}/quote.pdf" target="_blank">Customer quote PDF</a>` : ''} · <a href="/admin/quotes/${esc(q.number)}.json" target="_blank">Raw data</a></p>
      <div class="grid">
        <div class="card"><h2>Customer</h2>${kv([['Name', c.name], ['Company', c.company || '-'], ['Email', c.email], ['Phone', c.phone || '-'], ['PO / reference', c.po || '-'],
          ['Account', user ? `Registered (${user.email})` : 'Guest (no account)'],
          ['Delivery', d.method === 'ship' ? `Ship: ${d.name || c.name}, ${d.street}, ${d.city} ${d.province} ${d.postal}` : 'Pickup'], ['Customer notes', c.notes || '-']])}</div>
        <div class="card"><h2>Application</h2>${kv(describeApplication(q.application))}</div>
      </div>
      <div class="card"><h2>Items</h2><table><tr><th></th><th>Item</th><th class="r">Qty</th><th class="r">Unit</th><th class="r">Line</th></tr>${items}
        <tr><td colspan="4" class="r"><b>Website estimate</b></td><td class="r"><b>${money(q.subtotal)}</b></td></tr></table></div>
      <form class="card" method="post" action="/admin/quotes/${esc(q.number)}">
        <h2>Update order</h2>
        <div class="row">
          <label>Status<select name="status">${statusOpts}</select></label>
          <label>Your price (blank = estimate ${money(q.subtotal)})<input name="subtotal" inputmode="decimal" value="${Number.isFinite(f.subtotal) ? f.subtotal.toFixed(2) : ''}"></label>
          <label>Shipping<input name="shipping" inputmode="decimal" value="${Number.isFinite(f.shipping) ? f.shipping.toFixed(2) : ''}" placeholder="0.00"></label>
          <label>Tax name<input name="taxLabel" value="${esc(t.taxLabel)}"></label>
          <label>Tax rate %<input name="taxRate" inputmode="decimal" value="${(t.taxRate * 100).toFixed(2).replace(/\.?0+$/, '')}"></label>
        </div>
        <p class="mut" style="margin-top:0">Current totals: subtotal ${money(t.subtotal)}${t.shipping ? ` + shipping ${money(t.shipping)}` : ''} + ${esc(t.taxLabel)} ${money(t.tax)} = <b>${money(t.total)}</b>. Tax defaults to 0% because you are a small supplier and not GST/HST registered. Once registered, set CHARGE_TAX=true in Render and the default follows the ship-to province (pickup uses ${esc(cfg.homeProvince)}); confirm rates with the CRA.</p>
        <div class="row">
          <label>Carrier<input name="carrier" value="${esc(tr.carrier || '')}" placeholder="e.g. Canada Post"></label>
          <label>Tracking number<input name="trackingNumber" value="${esc(tr.number || '')}"></label>
        </div>
        <label>Internal notes (never shown to the customer)<textarea name="adminNotes" rows="3">${esc(q.admin_notes || '')}</textarea></label>
        <label>Message to the customer (included in the email)<textarea name="message" rows="2"></textarea></label>
        <label class="chk"><input type="checkbox" name="notify" value="1"> Email the customer about this update (status, price and tracking)</label>
        <div style="margin-top:10px"><button class="pri">Save</button></div>
      </form>
      ${revisionsCard(q, ev)}
      ${costingCard(q, ev)}
      ${(() => {
        const lb = lightburnFor(q);
        const approved = ['approved', 'in_production', 'shipped', 'completed'].includes(q.status);
        const links = lb.sheets.map((s, i) => `<a href="/admin/quotes/${esc(q.number)}/lightburn.svg?sheet=${i + 1}"><button class="${approved ? 'ok' : ''}" type="button">Download ${lb.sheets.length > 1 ? `sheet ${i + 1} of ${lb.sheets.length}` : 'SVG'}: ${esc(s.combo)} (${s.count} tags)</button></a>`).join(' ');
        return `<div class="card"><h2>Production file for LightBurn</h2>
          ${approved ? '' : '<p class="err" style="padding:6px 10px;border-radius:6px">The customer has not approved this proof yet.</p>'}
          <p>${links || 'No tags to export.'}</p>
          <p class="mut">${lb.placed} tags nested on ${cfg.laserSheet.w} x ${cfg.laserSheet.h} in laser sheets, one file per stock colour, each tag repeated by its quantity. Sizes are in millimetres and text is converted to outlines.
          Layers: <b>black fill = engrave</b>, <b style="color:#d00">red line = cut</b> (outline, holes, slots)${lb.notes.some((x) => /placeholder|by hand|missing|could not/.test(x)) ? ', <b style="color:#00f">blue dashed = logo placeholder (set to no output)</b>' : ''}.
          Run the cut layer last so tags don't move while engraving.</p>
          ${lb.oversize.length ? `<p class="err" style="padding:6px 10px;border-radius:6px">Too big for the sheet and left out: item ${lb.oversize.join(', ')}.</p>` : ''}
          ${lb.notes.length ? `<ul class="mut">${lb.notes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>`;
      })()}
      <div class="card"><h2>Invoices</h2>
        <table><tr><th>Invoice</th><th>Date</th><th class="r">Total</th><th>Status</th><th></th></tr>${invoices || '<tr><td colspan="5" class="mut">No invoices yet.</td></tr>'}</table>
        <form method="post" action="/admin/quotes/${esc(q.number)}/invoice" style="margin-top:10px"><button class="ok">Create invoice from current totals (${money(t.total)})</button></form>
      </div>
      <div class="card"><h2>History</h2><table>${history}</table></div>`, req.query.msg));
  });

  // ---------------- cost calculator ----------------
  function costingCard(q, ev) {
    const c = costingFor(q, ev), res = c.result, t = res.totals;
    const fmt = (n, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : '');
    const first = !c.saved.inputs && !db.getSetting(COST_KEY);
    const locked = ['approved', 'in_production', 'shipped', 'completed'].includes(q.status);
    const HINTS = {
      sheetCost: 'Price of one 1.3 mm 2-ply ABS sheet', fullSheet: 'Charge every sheet used to this order, offcut included',
      gap: 'Spacing between tags on the sheet', laserRate: 'Machine rate for the Omtech Polar',
      engPower: 'Recorded for reference; power does not change the time', cutPower: 'Recorded for reference; power does not change the time',
      overscan: 'Extra travel at each end of an engrave line', tagOverhead: 'Travel and pierce time per tag',
      laserCal: 'Actual time / calculated time; set from a few timed jobs', setupHours: 'Design and setup hours for the order, spread over the tags by area',
      adminHours: 'Order admin hours, spread over the tags by area', discount: 'Applies to all items unless set per item below'
    };
    const field = ([k, label, unit, max, dflt, kind]) => (kind === 'bool'
      ? `<label class="chk" title="${esc(HINTS[k] || '')}"><input type="checkbox" name="c_${k}" data-in="${k}" value="1" ${c.inputs[k] ? 'checked' : ''}> ${esc(label)}</label>`
      : `<label title="${esc(HINTS[k] || '')}"><span class="lb">${esc(label)}</span><span class="u"><input name="c_${k}" data-in="${k}" inputmode="decimal" value="${fmt(c.inputs[k], 4).replace(/\.?0+$/, '') || '0'}" data-max="${max}"><em>${esc(unit)}</em></span></label>`);
    const GROUPS = [
      ['Material: 1.3 mm 2-ply ABS sheets', ['sheetCost', 'sheetL', 'sheetW', 'gap', 'margin', 'adhesive', 'fullSheet']],
      ['Laser: Omtech Polar, engrave and cut 1.3 mm 2-ply ABS', ['laserRate', 'engSpeed', 'engPower', 'engInterval', 'overscan', 'cutSpeed', 'cutPower', 'cutPasses', 'tagOverhead', 'laserCal']],
      ['Labour and pricing', ['labourRate', 'setupHours', 'adminHours', 'markup', 'discount']]
    ];
    const NOTES = {
      'Laser: Omtech Polar, engrave and cut 1.3 mm 2-ply ABS': 'Power is recorded for reference and does not change the time. Calibration factor = actual time / calculated time.',
      'Labour and pricing': 'Design, setup and admin hours are for the whole order and are spread over the tags by area. Discount applies to every item unless set per item below.'
    };
    const inputs = GROUPS.map(([title, keys]) => `<fieldset class="cost-in"><legend>${esc(title)}</legend>${keys.map((k) => field(costing.FIELDS.find((f) => f[0] === k))).join('')}${NOTES[title] ? `<p class="mut" style="grid-column:1/-1;margin:0;font-size:12.5px">${esc(NOTES[title])}</p>` : ''}</fieldset>`).join('');
    const rows = ev.items.map((it, i) => {
      const x = res.rows[i];
      if (!it.ok) return `<tr><td>${i + 1}</td><td colspan="13" class="err">${esc(it.error)}</td></tr>`;
      return `<tr><td>${i + 1}</td><td>${esc(engine.TYPE_NAMES[it.design.type].replace(' (push-button / light)', ''))}<br><span class="mut">${it.L.W.toFixed(3)} x ${it.L.H.toFixed(3)} in, ${engine.STOCK.label}${it.design.adhesive ? ', adhesive' : ''}</span></td>
        <td class="r">${x.areaSqIn.toFixed(2)}</td><td class="r">${x.qty}</td>
        <td class="r" data-o="material-${i}">${money(x.material)}</td>
        <td class="r"><input name="l_${i}" data-ovl="${i}" inputmode="decimal" placeholder="${fmt(x.laserCalcMin)}" data-calc="${i}" value="${c.overrides.laserMin[i] != null ? c.overrides.laserMin[i] : ''}" title="Calculated from the laser settings. Type a number to override for this item."></td>
        <td class="r" data-o="laser-${i}">${money(x.laser)}</td><td class="r" data-o="setup-${i}">${money(x.setup)}</td>
        <td class="r k" data-o="cost-${i}">${money(x.cost)}</td><td class="r" data-o="suggested-${i}">${money(x.suggested)}</td>
        <td class="r"><input name="d_${i}" data-ov="${i}" inputmode="decimal" placeholder="${fmt(c.inputs.discount).replace(/\.?0+$/, '') || '0'}" value="${c.overrides.discount[i] != null ? c.overrides.discount[i] : ''}" title="Blank = job discount"></td>
        <td class="r k" data-o="unit-${i}"><b>${money(x.unit)}</b></td><td class="r" data-o="perSqIn-${i}">${money(x.perSqIn)}</td>
        <td class="r" data-o="line-${i}">${money(x.line)}</td><td class="r mut">${money(x.webUnit)}</td></tr>`;
    }).join('');
    const sum = [['designSetup', 'Design + setup labour'], ['admin', 'Order admin labour'], ['cost', 'Total cost'], ['list', 'Suggested (list)'], ['discount', 'Discount'], ['subtotal', 'Quote subtotal (net)'], ['profit', 'Gross profit']]
      .map(([k, l]) => `<div>${esc(l)}<b data-t="${k}">${money(t[k])}</b></div>`).join('')
      + `<div>Gross margin<b data-t="marginPct">${t.marginPct.toFixed(1)}%</b></div><div>Average net price<b data-t="avgPerSqIn">${money(t.avgPerSqIn)}/sq in</b></div><div>Laser time, whole order<b data-t="laserMin">${(t.laserMin / 60).toFixed(2)} h</b></div>`;
    return `<form class="card" id="costing" method="post" action="/admin/quotes/${esc(q.number)}/costing">
      <h2>Cost calculator (back office only)</h2>
      ${first ? '<p class="flash">First use: enter your costs, labour and mark-up. They are remembered and filled in on the next job.</p>' : `<p class="mut" style="margin-top:0">${c.saved.inputs ? `Saved for this quote${c.saved.savedAt ? ' ' + esc(c.saved.savedAt.slice(0, 16).replace('T', ' ')) + ' UTC' : ''}.` : 'Filled in with the values used on your last job.'}${c.saved.publishedAt ? ` Customer quote sent ${esc(c.saved.publishedAt.slice(0, 16).replace('T', ' '))} UTC.` : ''}</p>`}
      <div>${inputs}</div>
      <div style="overflow-x:auto"><table class="cost"><thead><tr><th>#</th><th>Item</th><th class="r">Area sq in</th><th class="r">Qty</th><th class="r">Material /tag</th><th class="r">Laser min /tag</th><th class="r">Laser /tag</th><th class="r">Setup + admin /tag</th><th class="r">Cost /tag</th><th class="r">Suggested /tag</th><th class="r">Discount %</th><th class="r">Final /tag</th><th class="r">Final $/sq in</th><th class="r">Line</th><th class="r">Website est. /tag</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
      <div class="sum">${sum}</div>
      <h2 style="margin-top:14px">Material use by sheet colour</h2>
      <p class="mut" style="margin-top:0">Tags are nested one sheet colour at a time, using each tag's overall size; numbers are item numbers. Material cost is the sheet price per sq in (<span data-t="materialPerSqIn">${money(t.materialPerSqIn)}</span>) times each tag's area, or, with <i>Charge for full sheets</i> ticked, every sheet used, shared over that colour's tags by area.</p>
      <div data-o="nest">${costing.nestSVG(res, engine.COMBOS)}</div>
      <p class="mut">Mark-up is on cost: a ${fmt(c.inputs.markup, 0)}% mark-up is a ${(c.inputs.markup / (100 + c.inputs.markup) * 100).toFixed(1)}% margin before discount. Material comes from the sheet price and nesting below. Design, setup and admin labour is shared across the tags in proportion to each tag's area (overall width x height, as on the website). Laser minutes are calculated from the settings above: engrave lines = letter height / line interval, each line (text width + 2 x overscan) / speed; cut = cut length x passes / cut speed; plus the per-tag allowance. Compare a few jobs with LightBurn's estimate or a stopwatch and set the calibration factor to match. Type a number in an item's laser box to override it. Shipping and tax come from <i>Update order</i> above; set shipping there first.</p>
      <label>Message to the customer with the quote (optional)<textarea name="message" rows="2"></textarea></label>
      <div class="row" style="margin-top:8px"><button name="action" value="save">Save pricing</button>
        <button class="ok" name="action" value="publish" ${locked ? 'disabled title="Already approved"' : ''}>Create customer quote</button></div>
      <p class="mut">Create customer quote: saves this pricing as your price, builds the quote and proof PDF (net prices only; never costs, mark-up or discount), sets the status to Quoted and emails the customer the PDF and an approval link.</p>
      <script type="application/json" id="costing-colours">${JSON.stringify(engine.COMBOS).replace(/</g, '\\u003c')}</script>
      <script type="application/json" id="costing-items">${JSON.stringify(costItems(ev)).replace(/</g, '\\u003c')}</script>
      <script src="/admin/assets/costing.js"></script><script src="/admin/assets/costing-ui.js"></script>
    </form>`;
  }

  r.post('/quotes/:number/costing', async (req, res) => {
    const q = getQuote(req, res); if (!q) return;
    const b = req.body || {};
    const ev = engine.evaluate(q.items, cfg.limits);
    const raw = {}; costing.KEYS.forEach((k) => { raw[k] = b[`c_${k}`]; });
    raw.fullSheet = b.c_fullSheet === '1' ? 1 : 0;   // an unticked box is not sent
    const inputs = costing.cleanInputs(raw, db.getSetting(COST_KEY, costing.DEFAULTS));
    const dRaw = {}, lRaw = {};
    ev.items.forEach((_, i) => { if (b[`d_${i}`] != null) dRaw[i] = b[`d_${i}`]; if (b[`l_${i}`] != null) lRaw[i] = b[`l_${i}`]; });
    const overrides = { discount: costing.cleanOverrides(dRaw, ev.items.length), laserMin: costing.cleanOverrides(lRaw, ev.items.length, 600) };
    const result = costing.compute(inputs, costItems(ev), overrides);
    db.setSetting(COST_KEY, inputs);   // defaults for the next job
    const rec = { ...(q.costing || {}), inputs, overrides, rows: result.rows, totals: result.totals, savedAt: now() };
    const url = `/admin/quotes/${q.number}`;
    if (b.action !== 'publish') {
      db.setCosting(q.number, rec);
      db.addEvent(q.number, `Pricing saved in cost calculator (subtotal ${money(result.totals.subtotal)})`);
      return back(res, url, 'Pricing saved. These values are now the defaults for the next job.');
    }
    if (isLocked(q.status)) { db.setCosting(q.number, rec); return back(res, url, '!Pricing saved, but the customer has already approved this order and the design is locked. Use Start a new quote from this design for a change.'); }
    if (ev.items.some((i) => !i.ok)) { db.setCosting(q.number, rec); return back(res, url, '!Pricing saved, but some items have errors, so no quote was sent.'); }
    if (!(result.totals.subtotal > 0)) { db.setCosting(q.number, rec); return back(res, url, '!Pricing saved, but the quote total is $0.00. Enter your costs and mark-up first.'); }

    db.setFinal(q.number, { ...(q.final || {}), subtotal: result.totals.subtotal });
    const updated = db.quoteByNumber(q.number);
    const totals = orderTotals(updated, cfg.homeProvince);
    const pricing = { rows: result.rows, totals, date: now() };
    let pdf;
    try {
      pdf = await buildProofPDF(proofArgs(updated, ev, { pricing }));
    } catch (e) {
      console.error(`[admin ${q.number}] quote PDF failed:`, e);
      db.setCosting(q.number, rec);
      return back(res, url, `!Pricing saved, but the quote PDF could not be built: ${e.message}`);
    }
    fs.writeFileSync(path.join(proofDir, `${q.number}-quote.pdf`), pdf);
    db.setCosting(q.number, { ...rec, publishedAt: now(), published: { subtotal: totals.subtotal, total: totals.total } });
    let emailed = false, warn = '';
    try { await mailer.sendQuote({ quote: updated, pdf, totals, message: text(b.message, 2000) }); emailed = true; } catch (e) { warn = ` Email failed: ${e.message}`; console.error(`[admin ${q.number}] quote email failed:`, e.message); }
    db.setStatus(q.number, 'quoted', { note: `Customer quote created: ${money(totals.subtotal)} + ${totals.shipping ? 'shipping ' + money(totals.shipping) + ' + ' : ''}${totals.taxLabel} = ${money(totals.total)}${emailed ? ', emailed with approval link' : ''}`, byAdmin: true, emailed });
    back(res, url, warn ? `!Quote created (${money(totals.total)}) but not emailed.${warn}` : `Customer quote created and emailed: ${money(totals.total)} total.`);
  });

  r.post('/quotes/:number', async (req, res) => {
    const q = getQuote(req, res); if (!q) return;
    const b = req.body || {};
    const status = KEYS.includes(b.status) ? b.status : q.status;
    const rate = numOrNull(b.taxRate);
    const final = { subtotal: numOrNull(b.subtotal), shipping: numOrNull(b.shipping), taxLabel: line(b.taxLabel, 40) || undefined, taxRate: rate == null ? undefined : Math.min(rate, 30) / 100 };
    Object.keys(final).forEach((k) => (final[k] == null) && delete final[k]);
    const tracking = { carrier: line(b.carrier, 60), number: line(b.trackingNumber, 80) };
    db.updateQuoteAdmin(q.number, { final, tracking, adminNotes: text(b.adminNotes, 5000) });
    const message = text(b.message, 2000);
    let emailed = false, warn = '';
    if (b.notify === '1') {
      const updated = db.quoteByNumber(q.number);
      updated.status = status;
      try {
        await mailer.sendStatusUpdate({ quote: updated, statusLabel: customerLabel(status), message, totals: orderTotals(updated, cfg.homeProvince), tracking });
        emailed = true;
      } catch (e) { warn = ` Email failed: ${e.message}`; console.error(`[admin ${q.number}] email failed:`, e.message); }
    }
    if (status !== q.status) db.setStatus(q.number, status, { note: message || `Status changed by admin`, byAdmin: true, emailed });
    else if (emailed || message) db.addEvent(q.number, message || 'Update emailed to customer', { emailed });
    back(res, `/admin/quotes/${q.number}`, warn ? `!Saved.${warn}` : `Saved.${emailed ? ' Customer emailed.' : ''}`);
  });

  // ---------------- invoices ----------------
  r.post('/quotes/:number/invoice', (req, res) => {
    const q = getQuote(req, res); if (!q) return;
    const ev = engine.evaluate(q.items, cfg.limits);
    const t = orderTotals(q, cfg.homeProvince);
    // Quoted prices from the cost calculator when a customer quote was created, otherwise website prices.
    const quoted = q.costing && q.costing.publishedAt && Array.isArray(q.costing.rows) && q.costing.rows.length === ev.items.length ? q.costing.rows : null;
    const lines = ev.items.map((it, i) => ({ it, i })).filter(({ it }) => it.ok).map(({ it, i }) => ({
      description: `${engine.TYPE_NAMES[it.design.type]} ${it.L.W.toFixed(3)}" x ${it.L.H.toFixed(3)}", ${engine.STOCK.label}, ${engine.geo.comboLabel(it.design.combo)}: ${engine.activeLines(it.design).map((l) => l.text).join(' / ')}${it.design.ref ? ` (ref ${it.design.ref})` : ''}`,
      qty: it.design.qty, unit: quoted ? quoted[i].unit : it.unit, amount: quoted ? quoted[i].line : it.line
    }));
    const itemsTotal = Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
    const adj = Math.round((t.subtotal - itemsTotal) * 100) / 100;
    if (Math.abs(adj) >= 0.005) lines.push({ description: adj < 0 ? 'Discount / price adjustment' : 'Price adjustment', qty: 1, unit: null, amount: adj });
    const due = new Date(Date.now() + cfg.invoiceDueDays * 864e5).toISOString().slice(0, 10);
    const number = db.createInvoice({ quoteNumber: q.number, lines, subtotal: t.subtotal, shipping: t.shipping, taxLabel: t.taxLabel, taxRate: t.taxRate, tax: t.tax, total: t.total, dueDate: due });
    db.addEvent(q.number, `Invoice ${number} created (${money(t.total)})`);
    back(res, `/admin/quotes/${q.number}`, `Invoice ${number} created. Check it, then email it to the customer.`);
  });

  const getInv = (req, res) => {
    const inv = INV_RE.test(req.params.inv) ? db.invoiceByNumber(req.params.inv) : null;
    if (!inv) { res.status(404).send(page('Not found', 'invoices', '<h1>Invoice not found</h1>')); return null; }
    return inv;
  };
  r.get('/invoices/:inv.pdf', async (req, res) => {
    const inv = getInv(req, res); if (!inv) return;
    res.type('application/pdf').set('Content-Disposition', `inline; filename="${inv.number}.pdf"`).send(await buildInvoicePDF({ cfg, invoice: inv, quote: db.quoteByNumber(inv.quote_number) }));
  });
  r.post('/invoices/:inv/email', async (req, res) => {
    const inv = getInv(req, res); if (!inv) return;
    const q = db.quoteByNumber(inv.quote_number);
    try {
      await mailer.sendInvoice({ quote: q, invoice: inv, pdf: await buildInvoicePDF({ cfg, invoice: inv, quote: q }) });
      db.markInvoiceEmailed(inv.number);
      db.addEvent(q.number, `Invoice ${inv.number} emailed to ${q.customer.email}`, { emailed: true });
      back(res, `/admin/quotes/${q.number}`, `Invoice ${inv.number} emailed to ${q.customer.email}.`);
    } catch (e) {
      back(res, `/admin/quotes/${q.number}`, `!Email failed: ${e.message}`);
    }
  });
  r.post('/invoices/:inv/paid', (req, res) => {
    const inv = getInv(req, res); if (!inv) return;
    const paid = req.body.paid === '1';
    db.setInvoicePaid(inv.number, paid);
    db.addEvent(inv.quote_number, `Invoice ${inv.number} marked ${paid ? 'paid' : 'unpaid'}`);
    back(res, req.get('referer') && req.get('referer').includes('/admin/invoices') ? '/admin/invoices' : `/admin/quotes/${inv.quote_number}`, `Invoice ${inv.number} marked ${paid ? 'paid' : 'unpaid'}.`);
  });
  r.post('/invoices/:inv/void', (req, res) => {
    const inv = getInv(req, res); if (!inv) return;
    db.setInvoiceVoid(inv.number);
    db.addEvent(inv.quote_number, `Invoice ${inv.number} voided`);
    back(res, `/admin/quotes/${inv.quote_number}`, `Invoice ${inv.number} voided.`);
  });
  r.get('/invoices', (req, res) => {
    const all = db.listInvoices();
    const rows = all.map((i) => `<tr><td><a href="/admin/invoices/${esc(i.number)}.pdf" target="_blank">${esc(i.number)}</a></td><td>${esc(i.created_at.slice(0, 10))}</td>
      <td><a href="/admin/quotes/${esc(i.quote_number)}">${esc(i.quote_number)}</a></td><td>${esc(i.customer.name)}${i.customer.company ? ' (' + esc(i.customer.company) + ')' : ''}</td>
      <td>${esc(i.due_date || '-')}</td><td class="r">${money(i.total)}</td><td>${pill(i.status)}</td>
      <td>${i.status !== 'void' ? `<form class="inline" method="post" action="/admin/invoices/${esc(i.number)}/paid"><input type="hidden" name="paid" value="${i.status === 'paid' ? '0' : '1'}"><button>${i.status === 'paid' ? 'Mark unpaid' : 'Mark paid'}</button></form>` : ''}</td></tr>`).join('');
    const owing = all.filter((i) => i.status === 'unpaid').reduce((s, i) => s + i.total, 0);
    res.send(page('Invoices', 'invoices', `<div class="card"><h2>Invoices</h2><p>Outstanding: <b>${money(owing)}</b></p>
      <table><tr><th>Invoice</th><th>Date</th><th>Order</th><th>Customer</th><th>Due</th><th class="r">Total</th><th>Status</th><th></th></tr>${rows || '<tr><td colspan="8" class="mut">No invoices yet. Create one from an order page.</td></tr>'}</table></div>`, req.query.msg));
  });

  r.get('/customers', (req, res) => {
    const rows = db.listUsers().map((u) => `<tr><td>${esc(u.name || '-')}</td><td>${esc(u.company || '-')}</td><td><a href="/admin?q=${encodeURIComponent(u.email)}">${esc(u.email)}</a></td><td>${esc(u.created_at.slice(0, 10))}</td><td class="r">${u.quotes}</td></tr>`).join('');
    res.send(page('Customers', 'customers', `<div class="card"><h2>Customer accounts</h2><table><tr><th>Name</th><th>Company</th><th>Email</th><th>Joined</th><th class="r">Quotes</th></tr>${rows || '<tr><td colspan="5" class="mut">No accounts yet.</td></tr>'}</table></div>`));
  });

  return r;
}

module.exports = { createAdminRouter, taxFor };
