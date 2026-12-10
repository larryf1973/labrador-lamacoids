'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const baseConfig = require('./config');
const engine = require('./engine');
const { openDb } = require('./db');
const { buildProofPDF } = require('./proof');
const { createMailer } = require('./mailer');
const { createAuth, hashPassword } = require('./auth');
const { createAccountRouter } = require('./accounts');
const { createAdminRouter } = require('./admin');
const { createUploads } = require('./uploads');
const { orderTotals, isLocked } = require('./status');
const Markup = require('../public/markup');
const REV_KIND = { request: 'Changes requested', revision: 'Revised proof issued', approved: 'Approved and locked', copied: 'Copied' };
const { esc } = engine;

const NUMBER_RE = /^Q\d{8}-\d{4,}$/;
const TOKEN_RE = /^[0-9a-f]{64}$/;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
const POSTAL_RE = /^[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d$/;
const PROVINCES = ['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT'];
const line = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

function parseCustomer(b) {
  const c = b && b.customer, dl = b && b.delivery;
  if (!c || typeof c !== 'object') return { error: 'Customer details are required.' };
  const customer = {
    company: line(c.company, 120), name: line(c.name, 120), email: line(c.email, 160).toLowerCase(),
    phone: line(c.phone, 40), po: line(c.po, 60), notes: String(c.notes ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, 2000)
  };
  if (!customer.name) return { error: 'Enter your name.' };
  if (!EMAIL_RE.test(customer.email)) return { error: 'Enter a valid email address.' };
  let delivery = { method: 'pickup' };
  if (dl && dl.method === 'ship') {
    delivery = { method: 'ship', name: line(dl.name, 120), street: line(dl.street, 160), city: line(dl.city, 80), province: line(dl.province, 2).toUpperCase(), postal: line(dl.postal, 7).toUpperCase() };
    if (!delivery.street || !delivery.city || !PROVINCES.includes(delivery.province)) return { error: 'Complete the shipping address.' };
    if (!POSTAL_RE.test(delivery.postal)) return { error: 'Enter a valid Canadian postal code.' };
  }
  return { customer, delivery };
}

/* Application & environment questions. Keys and allowed values must match public/index.html. */
const APP_CHOICES = {
  location: ['indoor', 'outdoor', 'both'],
  sunlight: ['no', 'some', 'full'],
  temperature: ['normal', 'cold', 'hot', 'wide', 'unsure'],
  surface: ['painted-metal', 'stainless', 'plastic', 'powder-coat', 'curved', 'not-adhesive', 'other'],
  hazardous: ['no', 'yes', 'unsure']
};
const EXPOSURES = ['water', 'washdown', 'oil', 'solvent', 'salt', 'abrasion', 'chemical'];
const APP_LABELS = {
  location: { indoor: 'Indoor', outdoor: 'Outdoor', both: 'Indoor and outdoor' },
  sunlight: { no: 'No direct sunlight', some: 'Partial sunlight', full: 'Full sun / UV' },
  temperature: { normal: 'Normal (0 to 40 °C)', cold: 'Cold (down to -40 °C)', hot: 'Hot (above 60 °C)', wide: 'Wide swings (-40 to 60+ °C)', unsure: 'Not sure' },
  surface: { 'painted-metal': 'Painted metal', stainless: 'Stainless / bare metal', plastic: 'Plastic enclosure', 'powder-coat': 'Textured / powder coat', curved: 'Curved surface or pipe', 'not-adhesive': 'Not adhesive mounted', other: 'Other' },
  hazardous: { no: 'No', yes: 'Yes', unsure: 'Not sure' },
  exposure: { water: 'Rain / water', washdown: 'Washdown / pressure wash', oil: 'Oils / fuels', solvent: 'Solvents / cleaners', salt: 'Salt / marine', abrasion: 'Abrasion / handling', chemical: 'Corrosive chemicals' }
};
function parseApplication(a) {
  if (!a || typeof a !== 'object') return { error: 'Please answer the application questions.' };
  const out = {
    purpose: String(a.purpose ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, 500),
    industry: line(a.industry, 80),
    standard: line(a.standard, 120),
    neededBy: /^\d{4}-\d{2}-\d{2}$/.test(String(a.neededBy || '')) ? a.neededBy : ''
  };
  if (!out.purpose) return { error: 'Tell us what the tags will be used for.' };
  for (const [k, list] of Object.entries(APP_CHOICES)) {
    if (!list.includes(a[k])) return { error: 'Please answer every application question.' };
    out[k] = a[k];
  }
  out.exposure = Array.isArray(a.exposure) ? [...new Set(a.exposure.filter((x) => EXPOSURES.includes(x)))] : [];
  return { application: out };
}
/** Human-readable [label, value] pairs for emails, admin and the proof PDF. */
function describeApplication(a) {
  if (!a || !a.purpose) return [];
  const L = APP_LABELS;
  return [
    ['Used for', a.purpose], ['Industry / site', a.industry || '-'],
    ['Location', L.location[a.location] || '-'], ['Sunlight', L.sunlight[a.sunlight] || '-'],
    ['Temperature', L.temperature[a.temperature] || '-'],
    ['Exposure', a.exposure && a.exposure.length ? a.exposure.map((x) => L.exposure[x]).join(', ') : 'None stated'],
    ['Mounting surface', L.surface[a.surface] || '-'], ['Hazardous location', L.hazardous[a.hazardous] || '-'],
    ['Standard / spec', a.standard || '-'], ['Needed by', a.neededBy || '-']
  ];
}

function page(title, body, wide) {
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font:16px/1.5 system-ui,Arial,sans-serif;max-width:${wide ? 900 : 640}px;margin:40px auto;padding:0 16px;color:#1b2430}button{font:inherit;padding:10px 18px;border-radius:6px;border:0;background:#0b5cab;color:#fff;cursor:pointer}button.alt{background:#fff;color:#b3261e;border:2px solid #b3261e}button:disabled{opacity:.6;cursor:default}table{border-collapse:collapse;width:100%}td,th{padding:6px;border-bottom:1px solid #ddd;text-align:left;font-size:14px}
.mut{color:#5b6675;font-size:14px}.rev{display:inline-block;background:#0b5cab;color:#fff;border-radius:5px;padding:1px 8px;font-size:15px;vertical-align:middle}
.note{background:#fff4e5;border-left:4px solid #e08a00;padding:8px 12px;border-radius:4px}.ok{background:#e6f4ea;border-left:4px solid #1b5e20;padding:8px 12px;border-radius:4px}
#mk,.approve{border:1px solid #d8dde5;border-radius:8px;padding:4px 16px 8px;margin:18px 0}h3{margin:12px 0 6px;font-size:17px}
.mk-fig{margin:12px 0}.mk-fig figcaption{font-size:13px;color:#5b6675;margin-bottom:4px}
.mk-draw{position:relative;cursor:crosshair;touch-action:none;user-select:none;-webkit-user-select:none}.mk-draw>svg:first-child{display:block;width:100%;height:auto}
.mk-notes{padding-left:0}.mk-notes li{display:flex;gap:8px;align-items:flex-start;margin:6px 0}.mk-notes .n{flex:none;width:26px;height:26px;border-radius:50%;background:#d0021b;color:#fff;font-weight:700;display:grid;place-items:center;font-size:13px;margin-top:4px}
.mk-notes textarea,.mk-lb textarea{flex:1;font:inherit;font-size:14px;padding:6px 8px;border:1px solid #c5ccd6;border-radius:5px;width:100%;box-sizing:border-box}.mk-notes .x{background:#eee;color:#333;padding:4px 10px}
.mk-lb{display:block;font-size:14px;color:#5b6675;margin:8px 0}.invalid{border-color:#d0021b!important;background:#fff5f5}</style>${body}`;
}

function createApp(cfg = baseConfig) {
  const app = express();
  const db = openDb(cfg.dataDir);
  const mailer = createMailer(cfg);
  const proofDir = path.join(cfg.dataDir, 'proofs');
  fs.mkdirSync(proofDir, { recursive: true });

  if (cfg.trustProxy) app.set('trust proxy', cfg.trustProxy);
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'script-src': ["'self'"],
        'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        'font-src': ["'self'", 'https://fonts.gstatic.com'],
        'img-src': ["'self'", 'data:', 'blob:'],
        'connect-src': ["'self'"],
        'form-action': ["'self'", 'mailto:']
      }
    }
  }));
  if (cfg.corsOrigin) {
    app.use('/api', (req, res, next) => {
      res.set({ 'Access-Control-Allow-Origin': cfg.corsOrigin, 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' });
      if (req.method === 'OPTIONS') return res.sendStatus(204);
      next();
    });
  }
  app.use(express.json({ limit: '1mb' }));
  const auth = createAuth(db, cfg);
  app.use(auth.loadUser);
  db.purgeSessions();
  const uploads = createUploads({ db, cfg });
  app.use('/api', uploads.router);

  const estimateLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false });
  const quoteLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: cfg.quoteRateLimitPerHour, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many quote requests. Please try again later.' } });

  app.get('/healthz', (req, res) => res.json({ ok: true }));
  // Public, non-secret settings for the page (brand name, pickup text) so they are set in one place (.env / Render).
  app.get('/api/config', (req, res) => res.json({ brand: cfg.brand, pickup: cfg.pickupText, rates: engine.displayRates(), minLetterIn: cfg.limits.minLetterIn, maxPlateIn: cfg.limits.maxPlateIn }));

  // ---- Server-side pricing: the browser never holds the price table -----------------------------
  app.post('/api/estimate', estimateLimiter, (req, res) => {
    const items = req.body && req.body.items;
    if (!Array.isArray(items) || items.length > cfg.limits.maxItems) return res.status(400).json({ error: 'Invalid items.' });
    const ev = engine.evaluate(items, cfg.limits);
    res.json({
      subtotal: ev.subtotal,
      items: ev.items.map((i) => i.ok ? { ok: true, unit: i.unit, line: i.line, areaSqIn: i.areaSqIn, ratePerSqIn: i.ratePerSqIn, widthIn: i.L.W, heightIn: i.L.H, letterIn: +i.L.C.toFixed(4) } : { ok: false, error: i.error })
    });
  });

  // ---- Quote submission --------------------------------------------------------------------------
  app.post('/api/quotes', quoteLimiter, async (req, res) => {
    const b = req.body || {};
    if (b.website) return res.status(201).json({ ok: true, number: 'Q00000000-0000', emailed: false });   // honeypot: look successful
    if (b.consent !== true) return res.status(400).json({ error: 'Please confirm the estimate acknowledgement.' });
    const parsed = parseCustomer(b);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const app2 = parseApplication(b.application);
    if (app2.error) return res.status(400).json({ error: app2.error });
    if (!Array.isArray(b.items) || !b.items.length) return res.status(400).json({ error: 'Add at least one item.' });
    if (b.items.length > cfg.limits.maxItems) return res.status(400).json({ error: `Maximum ${cfg.limits.maxItems} items per quote.` });

    const ev = engine.evaluate(b.items, cfg.limits, { upload: uploads.getRow });
    const bad = ev.items.findIndex((i) => !i.ok);
    if (bad >= 0) return res.status(422).json({ error: `Item ${bad + 1}: ${ev.items[bad].error}` });

    // Signed-in customers: the quote is filed under their account and saved as a job they can reopen.
    let jobId = null;
    if (req.user) {
      const items = ev.items.map((i) => i.design);
      const wanted = parseInt(b.jobId, 10);
      const existing = Number.isFinite(wanted) ? db.jobById(wanted, req.user.id) : null;
      if (existing && !existing.quote_number) { db.updateJob(existing.id, req.user.id, { ...existing, items }); jobId = existing.id; }
      else jobId = db.createJob(req.user.id, { name: line(b.jobName, 100) || `Quote request ${new Date().toISOString().slice(0, 10)}`, reference: parsed.customer.po, items }).id;
    }
    const rec = db.create({ customer: parsed.customer, delivery: parsed.delivery, application: app2.application, items: ev.items.map((i) => i.design), subtotal: ev.subtotal, ip: req.ip, userId: req.user ? req.user.id : null, jobId });
    if (jobId) db.linkJobQuote(jobId, rec.number);
    const quote = db.byNumber(rec.number);
    let emailed = false;
    try {
      const pdf = await buildProofPDF({ brand: cfg.brand, quote, evaluated: ev, appRows: describeApplication(quote.application), loadUpload: uploads.load });
      fs.writeFileSync(path.join(proofDir, `${quote.number}.pdf`), pdf);
      // Customer artwork and reference photos go to the shop with the quote (each file once).
      const seen = new Set(), files = [];
      ev.items.forEach((it, i) => [['logo', it.design.logo], ['photo', it.design.refPhoto]].forEach(([what, f]) => {
        if (!f || seen.has(f.id)) return; seen.add(f.id);
        const up = uploads.load(f.id);
        if (up) files.push({ filename: `item${i + 1}-${what}-${up.name}`.replace(/[^\w.\- ]/g, '_'), content: up.data, contentType: up.mime });
      }));
      const r = await mailer.sendQuoteEmails({ quote, token: rec.token, pdf, evaluated: ev, appRows: describeApplication(quote.application), extraAttachments: files });
      emailed = r.customer;
      db.addEvent(quote.number, `Proof sheet emailed${r.customer ? ' to customer' : ''}${r.shop ? ' and shop' : ''}`, { byAdmin: false, emailed: r.customer });
    } catch (e) {
      console.error(`[quote ${quote.number}] proof/email failed:`, e.message);   // the quote is already saved
    }
    res.status(201).json({ ok: true, number: quote.number, emailed, subtotal: ev.subtotal, jobId });
  });

  // ---- Customer proof approval and mark-up ----------------------------------------------------------
  // GET shows the proof with a mark-up layer and an approve form. POST records approval (so link
  // prefetchers cannot approve). Approval locks the design; any change after that needs a new quote.
  const fmtDate = (iso) => new Date(iso).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'America/Toronto' });
  const changeLog = (revs) => {
    const rows = revs.filter((r) => r.kind !== 'copied').map((r) => `<tr><td>Rev ${esc(r.rev)}</td><td>${esc(fmtDate(r.at))}</td><td>${esc(REV_KIND[r.kind] || r.kind)}</td><td>${esc(r.by)}</td><td>${esc(r.note || (r.marks.length ? `${r.marks.length} note${r.marks.length > 1 ? 's' : ''} on the proof` : ''))}${r.kind === 'request' && r.marks.length && r.note ? ` (+${r.marks.length} note${r.marks.length > 1 ? 's' : ''} on the proof)` : ''}</td></tr>`).join('');
    return rows ? `<h3>Change log</h3><table><tr><th>Rev</th><th>Date</th><th>What</th><th>By</th><th>Details</th></tr>${rows}</table>` : '';
  };
  const drawItem = (it, i, marks) => {
    const W = it.L.W, H = it.L.H;
    return `<figure class="mk-fig"><figcaption><b>Item ${i + 1}</b> · ${esc(engine.TYPE_NAMES[it.design.type])} · ${esc(engine.activeLines(it.design).map((l) => l.text).join(' / '))} · qty ${it.design.qty}</figcaption>
      <div class="mk-draw" data-item="${i}" data-w="${W}" data-h="${H}" style="width:min(100%,${Math.round(Math.max(260, W * 110))}px)">${engine.plateSVG(it.design, it.L)}${marks ? Markup.overlaySVG(marks, W, H) : ''}</div></figure>`;
  };
  const findByToken = (t) => (TOKEN_RE.test(t) ? db.byToken(t) : null);

  app.get('/approve/:token', (req, res) => {
    const q = findByToken(req.params.token);
    if (!q) return res.status(404).send(page('Not found', '<h2>Link not found</h2>'));
    const rev = q.revision || 'A', revs = db.revisions(q.number), ev = engine.evaluate(q.items, cfg.limits);
    if (isLocked(q.status)) {
      const ap = [...revs].reverse().find((r) => r.kind === 'approved');
      return res.send(page('Approved', `<h2>Quote ${esc(q.number)}: Rev ${esc(rev)} approved</h2>
        <p class="ok">You approved this design${ap ? ` on ${esc(fmtDate(ap.at))}` : ''}. It is now locked for production.</p>
        <p>If something needs to change, reply to our email or contact us. A change after approval needs a new quote, because the material may already be cut.</p>${changeLog(revs)}`, true));
    }
    // A priced quote from the back office: show the prices and the quote PDF before the approve button.
    const quoted = q.status === 'quoted' && q.costing && q.costing.publishedAt && fs.existsSync(path.join(proofDir, `${q.number}-quote.pdf`));
    let priced = '';
    if (quoted) {
      const money = (n) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n);
      const rows = q.costing.rows || [], t = orderTotals(q, cfg.homeProvince);
      const tr = ev.items.map((it, i) => (it.ok && rows[i] ? `<tr><td>${i + 1}. ${esc(engine.TYPE_NAMES[it.design.type])}<br><small>${esc(engine.activeLines(it.design).map((l) => l.text).join(' / '))}</small></td><td>${it.design.qty}</td><td>${money(rows[i].unit)}</td><td>${money(rows[i].line)}</td></tr>` : '')).join('');
      const tot = [['Subtotal', t.subtotal], ...(t.shipping ? [['Shipping', t.shipping]] : []), ...(t.tax ? [[t.taxLabel, t.tax]] : []), ['Total (CAD)', t.total]]
        .map(([k, v]) => `<tr><td colspan="3" style="text-align:right">${esc(k)}</td><td><b>${money(v)}</b></td></tr>`).join('');
      priced = `<table><tr><th>Item</th><th>Qty</th><th>Unit</th><th>Line</th></tr>${tr}${tot}</table>`;
    }
    const pdfLink = quoted ? `/approve/${esc(req.params.token)}/quote.pdf` : `/approve/${esc(req.params.token)}/proof.pdf`;
    const pending = q.status === 'changes_requested';
    const lastReq = [...revs].reverse().find((r) => r.kind === 'request' && r.status === 'open');
    const issued = revs.filter((r) => r.kind === 'revision').length;
    const limitNote = cfg.freeRevisions && issued >= cfg.freeRevisions
      ? `<p class="note">Your quote includes ${cfg.freeRevisions} proof revision${cfg.freeRevisions > 1 ? 's' : ''}, and ${issued > 1 ? 'they have' : 'it has'} been used. Further changes may be charged; we will confirm before going ahead.</p>` : '';
    const drawings = ev.items.map((it, i) => (it.ok ? drawItem(it, i, null) : '')).join('');
    res.send(page(quoted ? 'Approve quote' : 'Approve artwork', `<h2>${quoted ? 'Quote' : 'Proof for quote'} ${esc(q.number)} <span class="rev">Rev ${esc(rev)}</span></h2>
      ${pending ? `<p class="note"><b>We have your change request${lastReq ? ` from ${esc(fmtDate(lastReq.at))}` : ''}.</b> We are revising the proof and will send Rev ${esc(Markup.nextRev(rev))} for your approval. You can add more notes below.</p>` : ''}
      ${priced}<p><a href="${pdfLink}" target="_blank" rel="noopener">Open the ${quoted ? 'quote and ' : ''}proof sheet (PDF)</a></p>
      <section id="mk" data-token="${esc(req.params.token)}">
        <h3>Need a change? Mark up the proof</h3>
        <p class="mut"><b>Click</b> a tag to drop a numbered pin, or <b>drag</b> to draw an arrow: start where you want the note, release on the spot to change. Type what should change beside each number, then press <b>Request changes</b>.</p>
        ${drawings}
        <ol id="mkNotes" class="mk-notes"></ol>
        <label class="mk-lb">General comments (optional)<textarea id="mkComment" rows="3" maxlength="2000" placeholder="Anything that is not tied to one spot, e.g. change all tags to red / white"></textarea></label>
        ${limitNote}
        <p><button id="mkSend" class="alt" type="button">Request changes</button> <span id="mkMsg" class="mut"></span></p>
      </section>
      ${pending ? '' : `<section class="approve"><h3>Everything correct?</h3>
      <p>Please confirm you have checked the proof (spelling, sizes, colours, mounting)${quoted ? ' and the quoted price' : ''}. ${quoted ? '' : 'The final price is confirmed separately. '}<b>Approving locks the design (Rev ${esc(rev)}) for production.</b> Changes after approval need a new quote.</p>
      <form method="post"><button>${quoted ? `I approve this quote and artwork (Rev ${esc(rev)})` : `I approve this artwork (Rev ${esc(rev)})`}</button></form></section>`}
      ${changeLog(revs)}
      <script src="/markup.js"></script><script src="/approve.js"></script>`, true));
  });
  app.get('/approve/:token/quote.pdf', (req, res) => {
    const q = findByToken(req.params.token);
    const file = q && path.join(proofDir, `${q.number}-quote.pdf`);
    if (!q || !fs.existsSync(file)) return res.status(404).send(page('Not found', '<h2>Quote not found</h2>'));
    res.type('application/pdf').set('Content-Disposition', `inline; filename="Quote-${q.number}.pdf"`).send(fs.readFileSync(file));
  });
  app.get('/approve/:token/proof.pdf', (req, res) => {
    const q = findByToken(req.params.token);
    const file = q && path.join(proofDir, `${q.number}.pdf`);
    if (!q || !fs.existsSync(file)) return res.status(404).send(page('Not found', '<h2>Proof not found</h2>'));
    res.type('application/pdf').set('Content-Disposition', `inline; filename="Proof-${q.number}-Rev${q.revision || 'A'}.pdf"`).send(fs.readFileSync(file));
  });
  const changeLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many change requests. Please try again later.' } });
  app.post('/approve/:token/changes', changeLimiter, async (req, res) => {
    const q = findByToken(req.params.token);
    if (!q) return res.status(404).json({ error: 'Link not found.' });
    if (isLocked(q.status)) return res.status(409).json({ error: 'This design was approved and is locked. Contact us and we will prepare a new quote for the change.' });
    if (q.status === 'cancelled') return res.status(409).json({ error: 'This quote was cancelled.' });
    const b = req.body || {};
    let marks;
    try { marks = Markup.cleanMarks(b.marks, q.items.length); } catch (e) { return res.status(400).json({ error: e.message }); }
    const comment = String(b.comment ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, 2000);
    if (!marks.length && !comment) return res.status(400).json({ error: 'Mark the proof or write a comment first.' });
    if (marks.some((m) => !m.text)) return res.status(400).json({ error: 'Type a note for every number on the proof.' });
    const rev = q.revision || 'A', by = q.customer.name || 'Customer';
    db.addRevision(q.number, { rev, kind: 'request', by, note: comment, marks });
    db.setStatus(q.number, 'changes_requested', { note: `Customer requested changes to Rev ${rev} (${marks.length} note${marks.length === 1 ? '' : 's'} on the proof${comment ? ' + comments' : ''})` });
    try { await mailer.sendChangeRequest({ quote: q, rev, marks, comment, by }); } catch (e) { console.error(`[quote ${q.number}] change request email failed:`, e.message); }
    res.json({ ok: true, rev, next: Markup.nextRev(rev) });
  });
  app.post('/approve/:token', express.urlencoded({ extended: false }), async (req, res) => {
    const q = findByToken(req.params.token);
    if (!q) return res.status(404).send(page('Not found', '<h2>Link not found</h2>'));
    const rev = q.revision || 'A';
    if (q.status === 'changes_requested') return res.status(409).send(page('Revision in progress', `<h2>We are revising your proof</h2><p>You asked for changes to Rev ${esc(rev)}. Please approve the revised proof when it arrives. <a href="/approve/${esc(req.params.token)}">Back to the proof</a></p>`));
    if (q.status === 'cancelled') return res.status(409).send(page('Cancelled', '<h2>This quote was cancelled</h2>'));
    if (!isLocked(q.status)) {
      db.addRevision(q.number, { rev, kind: 'approved', by: q.customer.name || 'Customer', note: `Approved Rev ${rev}. Design locked for production.`, status: 'closed' });
      db.setStatus(q.number, 'approved', { note: `Customer approved Rev ${rev} of the quote and artwork. Design locked.` });
      try { await mailer.sendApprovalNotice({ quote: { ...q, revision: rev } }); } catch (e) { console.error(`[quote ${q.number}] approval notice failed:`, e.message); }
    }
    res.send(page('Approved', `<h2>Thank you</h2><p>Rev ${esc(rev)} of the artwork for quote ${esc(q.number)} is approved and locked for production. We will be in touch to confirm the final details.</p>`));
  });

  // ---- Customer accounts and jobs -----------------------------------------------------------------
  app.use('/api', createAccountRouter({ db, cfg, auth, mailer, describeApplication, uploads }));

  // ---- Password reset pages (linked from the reset email) ------------------------------------------
  app.get('/reset/:token', (req, res) => {
    const u = auth.userByResetToken(req.params.token);
    if (!u) return res.status(404).send(page('Link expired', '<h2>This reset link has expired or was already used</h2><p><a href="/">Back to the site</a> and use "Forgot password" again.</p>'));
    res.send(page('Set a new password', `<h2>Set a new password</h2><p>For ${esc(u.email)}</p>
      <form method="post"><p><input type="password" name="password" minlength="8" required placeholder="New password (8+ characters)" style="font:inherit;padding:8px;width:100%"></p><button>Save password</button></form>`));
  });
  app.post('/reset/:token', express.urlencoded({ extended: false }), (req, res) => {
    const u = auth.userByResetToken(req.params.token);
    if (!u) return res.status(404).send(page('Link expired', '<h2>This reset link has expired or was already used</h2>'));
    const pw = String((req.body && req.body.password) || '');
    if (pw.length < 8 || pw.length > 200) return res.status(400).send(page('Try again', '<h2>Use a password of at least 8 characters</h2><p><a href="">Go back</a></p>'));
    db.setPassword(u.id, hashPassword(pw));
    db.deleteUserSessions(u.id);
    res.send(page('Password saved', '<h2>Password saved</h2><p><a href="/">Back to the site</a> and sign in with your new password.</p>'));
  });

  // ---- Back office ---------------------------------------------------------------------------------
  app.use('/admin', createAdminRouter({ db, cfg, mailer, describeApplication, uploads }));

  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.use((err, req, res, next) => {                                 // JSON parse errors etc.
    if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
    if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'Request too large.' });
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  });

  return { app, db, close: () => db.close() };
}

module.exports = { createApp, parseApplication, describeApplication };
