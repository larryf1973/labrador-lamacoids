'use strict';
/* Customer accounts (unique email + password) and saved jobs. Mounted at /api by src/app.js. */
const fs = require('fs');
const path = require('path');
const express = require('express');
const rateLimit = require('express-rate-limit');
const engine = require('./engine');
const { hashPassword, verifyPassword, DUMMY_HASH } = require('./auth');
const { customerLabel, PAST, orderTotals } = require('./status');
const { buildProofPDF } = require('./proof');
const { buildInvoicePDF } = require('./invoice');

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
const line = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const text = (s, max) => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max);
const publicUser = (u) => u && { email: u.email, name: u.name, company: u.company, phone: u.phone };

function createAccountRouter({ db, cfg, auth, mailer, describeApplication, uploads }) {
  const r = express.Router();
  const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Please wait 15 minutes and try again.' } });
  const { requireUser, requireJson } = auth;

  // ---------------- account ----------------
  r.get('/account/me', (req, res) => {
    if (!req.user) return res.json({ user: null });
    res.json({ user: publicUser(req.user) });
  });

  r.post('/account/register', authLimiter, requireJson, (req, res) => {
    const b = req.body || {};
    const email = line(b.email, 160).toLowerCase(), password = String(b.password || '');
    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (password.length < 8 || password.length > 200) return res.status(400).json({ error: 'Use a password of at least 8 characters.' });
    if (b.password2 !== undefined && String(b.password2) !== password) return res.status(400).json({ error: 'The passwords do not match.' });
    if (db.userByEmail(email)) return res.status(409).json({ error: 'An account with this email already exists. Sign in, or use "Forgot password".' });
    const user = db.createUser({ email, name: line(b.name, 120), company: line(b.company, 120), phone: line(b.phone, 40), passHash: hashPassword(password) });
    auth.startSession(res, user.id);
    res.status(201).json({ user: publicUser(user) });
  });

  r.post('/account/login', authLimiter, requireJson, (req, res) => {
    const b = req.body || {};
    const user = db.userByEmail(line(b.email, 160).toLowerCase());
    const ok = verifyPassword(String(b.password || ''), user ? user.pass_hash : DUMMY_HASH);
    if (!user || !ok) return res.status(401).json({ error: 'Email or password is incorrect.' });
    auth.startSession(res, user.id);
    res.json({ user: publicUser(user) });
  });

  r.post('/account/logout', requireJson, (req, res) => { auth.endSession(req, res); res.json({ ok: true }); });

  r.put('/account/me', requireUser, requireJson, (req, res) => {
    const b = req.body || {};
    db.updateUser(req.user.id, { name: line(b.name, 120), company: line(b.company, 120), phone: line(b.phone, 40) });
    res.json({ user: publicUser(db.userById(req.user.id)) });
  });

  // Always answers the same way, so it can't be used to find out which emails have accounts.
  r.post('/account/forgot', authLimiter, requireJson, async (req, res) => {
    const user = db.userByEmail(line(req.body && req.body.email, 160).toLowerCase());
    if (user) {
      const token = auth.newResetToken(user.id);
      try { await mailer.sendPasswordReset({ to: user.email, url: `${cfg.baseUrl}/reset/${token}` }); }
      catch (e) { console.error('[reset] email failed:', e.message); }
    }
    res.json({ ok: true, message: 'If an account exists for that email, a reset link has been sent. It expires in 1 hour.' });
  });

  // ---------------- jobs ----------------
  function cleanItems(raw) {
    if (!Array.isArray(raw)) throw new engine.ValidationError('Items must be a list.');
    if (raw.length > cfg.limits.maxItems) throw new engine.ValidationError(`Maximum ${cfg.limits.maxItems} items per job.`);
    return raw.map((it, i) => {
      try { return engine.sanitizeDesign(it, cfg.limits, { upload: uploads.getRow }); } catch (e) { throw new engine.ValidationError(`Item ${i + 1}: ${e.message}`); }
    });
  }
  function jobFields(b) {
    const name = line(b.name, 100) || `Job ${new Date().toISOString().slice(0, 10)}`;
    return { name, reference: line(b.reference, 80), notes: text(b.notes, 2000), items: cleanItems(b.items || []) };
  }
  const summary = (j) => {
    const status = j.quote_number ? j.quote_status : 'draft';
    return {
      id: j.id, name: j.name, reference: j.reference, itemCount: j.itemCount, quoteNumber: j.quote_number,
      status, statusLabel: status === 'draft' ? 'Draft (not submitted)' : customerLabel(status),
      past: PAST.includes(status), updatedAt: j.updated_at, createdAt: j.created_at,
      total: j.quote_number ? (Number.isFinite(j.final && j.final.subtotal) ? j.final.subtotal : j.subtotal) : null
    };
  };
  function detail(job) {
    const out = { id: job.id, name: job.name, reference: job.reference, notes: job.notes, items: job.items, createdAt: job.created_at, updatedAt: job.updated_at, quote: null, editable: !job.quote_number };
    if (job.quote_number) {
      const q = db.quoteByNumber(job.quote_number);
      if (q) {
        const t = orderTotals(q, cfg.homeProvince);
        out.quote = {
          number: q.number, createdAt: q.created_at, status: q.status, statusLabel: customerLabel(q.status),
          estimate: t.estimate, priced: t.priced, subtotal: t.subtotal, shipping: t.shipping, taxLabel: t.taxLabel, tax: t.tax, total: t.total,
          tracking: q.tracking && q.tracking.number ? { carrier: q.tracking.carrier || '', number: q.tracking.number } : null,
          delivery: q.delivery, application: describeApplication(q.application),
          history: db.events(q.number).filter((e) => e.status).map((e) => ({ at: e.at, status: customerLabel(e.status) })),
          invoices: db.invoicesForQuote(q.number).filter((i) => i.status !== 'void').map((i) => ({ number: i.number, createdAt: i.created_at, total: i.total, status: i.status }))
        };
      }
    }
    return out;
  }
  const loadJob = (req, res) => {
    const id = parseInt(req.params.id, 10);
    const job = Number.isFinite(id) ? db.jobById(id, req.user.id) : null;
    if (!job) { res.status(404).json({ error: 'Job not found.' }); return null; }
    return job;
  };
  const handle = (fn) => (req, res) => {
    try { fn(req, res); } catch (e) {
      if (e instanceof engine.ValidationError) return res.status(400).json({ error: e.message });
      throw e;
    }
  };

  r.get('/jobs', requireUser, (req, res) => res.json({ jobs: db.listJobs(req.user.id).map(summary) }));
  r.post('/jobs', requireUser, requireJson, handle((req, res) => {
    const job = db.createJob(req.user.id, jobFields(req.body || {}));
    res.status(201).json({ job: detail(job) });
  }));
  r.get('/jobs/:id', requireUser, (req, res) => { const job = loadJob(req, res); if (job) res.json({ job: detail(job) }); });
  r.put('/jobs/:id', requireUser, requireJson, handle((req, res) => {
    const job = loadJob(req, res); if (!job) return;
    const f = jobFields({ ...job, ...(req.body || {}) });
    // A submitted job keeps its items exactly as quoted; only its name, reference and notes can change.
    if (job.quote_number) f.items = job.items;
    db.updateJob(job.id, req.user.id, f);
    res.json({ job: detail(db.jobById(job.id, req.user.id)) });
  }));
  r.post('/jobs/:id/copy', requireUser, requireJson, (req, res) => {
    const job = loadJob(req, res); if (!job) return;
    const copy = db.createJob(req.user.id, { name: line(`${job.name} (copy)`, 100), reference: job.reference, notes: job.notes, items: job.items });
    res.status(201).json({ job: detail(copy) });
  });
  r.delete('/jobs/:id', requireUser, (req, res) => {
    const job = loadJob(req, res); if (!job) return;
    if (job.quote_number) return res.status(409).json({ error: 'Submitted jobs are kept as a record and cannot be deleted.' });
    db.deleteJob(job.id, req.user.id);
    res.json({ ok: true });
  });

  // Customer copies of their proof sheet and invoices (only for their own jobs).
  r.get('/jobs/:id/proof.pdf', requireUser, async (req, res) => {
    const job = loadJob(req, res); if (!job) return;
    const q = job.quote_number && db.quoteByNumber(job.quote_number);
    if (!q) return res.status(404).json({ error: 'No proof for this job yet.' });
    // The priced quote from the back office replaces the estimate proof once it has been sent.
    const quoteFile = path.join(cfg.dataDir, 'proofs', `${q.number}-quote.pdf`);
    const file = fs.existsSync(quoteFile) ? quoteFile : path.join(cfg.dataDir, 'proofs', `${q.number}.pdf`);
    const pdf = fs.existsSync(file) ? fs.readFileSync(file)
      : await buildProofPDF({ brand: cfg.brand, quote: q, evaluated: engine.evaluate(q.items, cfg.limits), appRows: describeApplication(q.application), loadUpload: uploads.load });
    res.type('application/pdf').set('Content-Disposition', `inline; filename="Proof-${q.number}.pdf"`).send(pdf);
  });
  r.get('/jobs/:id/invoices/:inv.pdf', requireUser, async (req, res) => {
    const job = loadJob(req, res); if (!job) return;
    const inv = db.invoiceByNumber(req.params.inv);
    if (!inv || inv.quote_number !== job.quote_number || inv.status === 'void') return res.status(404).json({ error: 'Invoice not found.' });
    const pdf = await buildInvoicePDF({ cfg, invoice: inv, quote: db.quoteByNumber(inv.quote_number) });
    res.type('application/pdf').set('Content-Disposition', `inline; filename="${inv.number}.pdf"`).send(pdf);
  });

  return r;
}

module.exports = { createAccountRouter, publicUser };
