'use strict';
/*
 * Storage: quotes, customer accounts, sessions, jobs, invoices and status history.
 * Uses Node's built-in SQLite (node:sqlite, Node 22.13+). Safe to run on an existing database:
 * missing tables and columns are added at start-up.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const origEmit = process.emitWarning;
process.emitWarning = function (w, ...rest) {
  if (String(w && w.message ? w.message : w).includes('SQLite is an experimental feature')) return;
  return origEmit.call(this, w, ...rest);
};
const { DatabaseSync } = require('node:sqlite');

const now = () => new Date().toISOString();
const J = (v) => JSON.stringify(v ?? null);
const P = (s, dflt) => { try { return s == null ? dflt : JSON.parse(s); } catch (e) { return dflt; } };

function openDb(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'quotes.db'));
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(`
  CREATE TABLE IF NOT EXISTS quotes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, number TEXT UNIQUE, created_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new', token TEXT NOT NULL UNIQUE,
    customer TEXT NOT NULL, delivery TEXT NOT NULL, items TEXT NOT NULL, subtotal REAL NOT NULL,
    approved_at TEXT, ip TEXT
  );
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL DEFAULT '', company TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
    pass_hash TEXT NOT NULL, created_at TEXT NOT NULL,
    reset_hash TEXT, reset_expires TEXT
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL, expires_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL, reference TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
    items TEXT NOT NULL DEFAULT '[]', quote_number TEXT,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, quote_number TEXT NOT NULL, at TEXT NOT NULL,
    status TEXT, note TEXT NOT NULL DEFAULT '', by_admin INTEGER NOT NULL DEFAULT 0, emailed INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS invoices (
    id INTEGER PRIMARY KEY AUTOINCREMENT, number TEXT UNIQUE, quote_number TEXT NOT NULL,
    created_at TEXT NOT NULL, lines TEXT NOT NULL, subtotal REAL NOT NULL, shipping REAL NOT NULL,
    tax_label TEXT NOT NULL, tax_rate REAL NOT NULL, tax REAL NOT NULL, total REAL NOT NULL,
    due_date TEXT, status TEXT NOT NULL DEFAULT 'unpaid', paid_at TEXT, emailed_at TEXT
  );
  CREATE TABLE IF NOT EXISTS revisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, quote_number TEXT NOT NULL, at TEXT NOT NULL,
    rev TEXT NOT NULL, kind TEXT NOT NULL, by TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
    marks TEXT NOT NULL DEFAULT '[]', items TEXT, status TEXT NOT NULL DEFAULT 'open'
  );
  CREATE INDEX IF NOT EXISTS idx_revisions_quote ON revisions(quote_number);
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_jobs_user ON jobs(user_id);
  CREATE INDEX IF NOT EXISTS idx_events_quote ON events(quote_number);
  CREATE INDEX IF NOT EXISTS idx_invoices_quote ON invoices(quote_number);
  `);
  const addCol = (table, col, def) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
  };
  addCol('quotes', 'application', "TEXT NOT NULL DEFAULT '{}'");
  addCol('quotes', 'user_id', 'INTEGER');
  addCol('quotes', 'job_id', 'INTEGER');
  addCol('quotes', 'final', "TEXT NOT NULL DEFAULT '{}'");          // admin pricing: subtotal, shipping, taxLabel, taxRate
  addCol('quotes', 'tracking', "TEXT NOT NULL DEFAULT '{}'");       // carrier, number, shippedAt
  addCol('quotes', 'admin_notes', "TEXT NOT NULL DEFAULT ''");
  addCol('quotes', 'updated_at', 'TEXT');
  addCol('quotes', 'costing', "TEXT NOT NULL DEFAULT '{}'");        // back-office cost calculator: inputs, per-item discounts, results
  addCol('quotes', 'revision', "TEXT NOT NULL DEFAULT 'A'");         // proof revision letter: A, B, C ...

  const tx = (fn) => (...args) => {
    db.exec('BEGIN');
    try { const r = fn(...args); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
  };

  // ---------------- quotes ----------------
  const parseQuote = (r) => r && {
    ...r, customer: P(r.customer, {}), delivery: P(r.delivery, {}), items: P(r.items, []),
    application: P(r.application, {}), final: P(r.final, {}), tracking: P(r.tracking, {}), costing: P(r.costing, {})
  };
  const createQuote = tx((q) => {
    const token = crypto.randomBytes(32).toString('hex');
    const r = db.prepare('INSERT INTO quotes (created_at, token, customer, delivery, items, subtotal, ip, number, application, user_id, job_id, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(now(), token, J(q.customer), J(q.delivery), J(q.items), q.subtotal, q.ip || '', `tmp-${token}`, J(q.application || {}), q.userId ?? null, q.jobId ?? null, now());
    const id = Number(r.lastInsertRowid);
    const number = `Q${now().slice(0, 10).replace(/-/g, '')}-${String(id).padStart(4, '0')}`;
    db.prepare('UPDATE quotes SET number = ? WHERE id = ?').run(number, id);
    db.prepare('INSERT INTO events (quote_number, at, status, note) VALUES (?,?,?,?)').run(number, now(), 'new', 'Quote request received');
    return { id, number, token };
  });
  const quoteByNumber = (n) => parseQuote(db.prepare('SELECT * FROM quotes WHERE number = ?').get(n));
  function listQuotes({ status, q, limit = 300 } = {}) {
    let sql = 'SELECT id, number, created_at, status, customer, subtotal, final, user_id FROM quotes WHERE 1=1';
    const args = [];
    if (status) { sql += ' AND status = ?'; args.push(status); }
    if (q) { sql += ' AND (number LIKE ? OR customer LIKE ?)'; args.push(`%${q}%`, `%${q}%`); }
    sql += ' ORDER BY id DESC LIMIT ?'; args.push(limit);
    return db.prepare(sql).all(...args).map((r) => ({ ...r, customer: P(r.customer, {}), final: P(r.final, {}) }));
  }
  const statusCounts = () => Object.fromEntries(db.prepare('SELECT status, COUNT(*) n FROM quotes GROUP BY status').all().map((r) => [r.status, r.n]));
  function setStatus(number, status, { note = '', byAdmin = false, emailed = false } = {}) {
    db.prepare("UPDATE quotes SET status = ?, updated_at = ?, approved_at = CASE WHEN ? = 'approved' THEN ? ELSE approved_at END WHERE number = ?")
      .run(status, now(), status, now(), number);
    db.prepare('INSERT INTO events (quote_number, at, status, note, by_admin, emailed) VALUES (?,?,?,?,?,?)').run(number, now(), status, note, byAdmin ? 1 : 0, emailed ? 1 : 0);
  }
  const addEvent = (number, note, { byAdmin = true, emailed = false } = {}) =>
    db.prepare('INSERT INTO events (quote_number, at, status, note, by_admin, emailed) VALUES (?,?,?,?,?,?)').run(number, now(), null, note, byAdmin ? 1 : 0, emailed ? 1 : 0);
  const events = (number) => db.prepare('SELECT * FROM events WHERE quote_number = ? ORDER BY id').all(number);
  const updateQuoteAdmin = (number, { final, tracking, adminNotes }) =>
    db.prepare('UPDATE quotes SET final = ?, tracking = ?, admin_notes = ?, updated_at = ? WHERE number = ?').run(J(final), J(tracking), adminNotes, now(), number);

  const setCosting = (number, costing) => db.prepare('UPDATE quotes SET costing = ?, updated_at = ? WHERE number = ?').run(J(costing), now(), number);
  const setFinal = (number, final) => db.prepare('UPDATE quotes SET final = ?, updated_at = ? WHERE number = ?').run(J(final), now(), number);

  // ---------------- proof revisions and change requests ----------------
  // kind: 'request' (customer marked up the proof), 'revision' (new proof issued), 'approved', 'copied'
  const parseRev = (r) => r && { ...r, marks: P(r.marks, []), items: P(r.items, null) };
  const addRevision = (number, { rev, kind, by, note = '', marks = [], items = null, status = 'open' }) =>
    Number(db.prepare('INSERT INTO revisions (quote_number, at, rev, kind, by, note, marks, items, status) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(number, now(), rev, kind, by, note, J(marks), items ? J(items) : null, status).lastInsertRowid);
  const revisions = (number) => db.prepare('SELECT * FROM revisions WHERE quote_number = ? ORDER BY id').all(number).map(parseRev);
  const closeRequests = (number, status = 'addressed') => db.prepare("UPDATE revisions SET status = ? WHERE quote_number = ? AND kind = 'request' AND status = 'open'").run(status, number);
  const setRevisionItems = (number, rev, items, subtotal) => db.prepare('UPDATE quotes SET revision = ?, items = ?, subtotal = ?, updated_at = ? WHERE number = ?').run(rev, J(items), subtotal, now(), number);

  // ---------------- settings (back-office defaults, e.g. last-used cost inputs) ----------------
  const getSetting = (key, dflt = null) => { const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key); return r ? P(r.value, dflt) : dflt; };
  const setSetting = (key, value) => db.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').run(key, J(value), now());

  // ---------------- users & sessions ----------------
  const userById = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  const userByEmail = (email) => db.prepare('SELECT * FROM users WHERE email = ?').get(String(email).toLowerCase());
  function createUser({ email, name, company, phone, passHash }) {
    const r = db.prepare('INSERT INTO users (email, name, company, phone, pass_hash, created_at) VALUES (?,?,?,?,?,?)')
      .run(String(email).toLowerCase(), name || '', company || '', phone || '', passHash, now());
    return userById(Number(r.lastInsertRowid));
  }
  const updateUser = (id, { name, company, phone }) => db.prepare('UPDATE users SET name = ?, company = ?, phone = ? WHERE id = ?').run(name, company, phone, id);
  const setPassword = (id, passHash) => db.prepare('UPDATE users SET pass_hash = ?, reset_hash = NULL, reset_expires = NULL WHERE id = ?').run(passHash, id);
  const setReset = (id, hash, expires) => db.prepare('UPDATE users SET reset_hash = ?, reset_expires = ? WHERE id = ?').run(hash, expires, id);
  const userByReset = (hash) => db.prepare('SELECT * FROM users WHERE reset_hash = ? AND reset_expires > ?').get(hash, now());
  const listUsers = () => db.prepare('SELECT u.id, u.email, u.name, u.company, u.created_at, (SELECT COUNT(*) FROM quotes q WHERE q.user_id = u.id) quotes FROM users u ORDER BY u.id DESC').all();

  const createSession = (hash, userId, expires) => db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)').run(hash, userId, now(), expires);
  const sessionUser = (hash) => {
    const s = db.prepare('SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?').get(hash, now());
    return s ? userById(s.user_id) : null;
  };
  const deleteSession = (hash) => db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
  const deleteUserSessions = (userId) => db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  const purgeSessions = () => db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now());

  // ---------------- jobs ----------------
  const parseJob = (r) => r && { ...r, items: P(r.items, []) };
  function createJob(userId, { name, reference = '', notes = '', items = [] }) {
    const r = db.prepare('INSERT INTO jobs (user_id, name, reference, notes, items, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
      .run(userId, name, reference, notes, J(items), now(), now());
    return jobById(Number(r.lastInsertRowid), userId);
  }
  const jobById = (id, userId) => parseJob(db.prepare('SELECT * FROM jobs WHERE id = ? AND user_id = ?').get(id, userId));
  const updateJob = (id, userId, { name, reference, notes, items }) =>
    db.prepare('UPDATE jobs SET name = ?, reference = ?, notes = ?, items = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(name, reference, notes, J(items), now(), id, userId);
  const linkJobQuote = (id, number) => db.prepare('UPDATE jobs SET quote_number = ?, updated_at = ? WHERE id = ?').run(number, now(), id);
  const deleteJob = (id, userId) => db.prepare('DELETE FROM jobs WHERE id = ? AND user_id = ? AND quote_number IS NULL').run(id, userId);
  const listJobs = (userId) => db.prepare(`SELECT j.id, j.name, j.reference, j.items, j.quote_number, j.created_at, j.updated_at,
      q.status quote_status, q.subtotal, q.final
      FROM jobs j LEFT JOIN quotes q ON q.number = j.quote_number WHERE j.user_id = ? ORDER BY j.updated_at DESC`).all(userId)
    .map((r) => { const items = P(r.items, []); return { ...r, items: undefined, itemCount: items.length, final: P(r.final, {}) }; });

  // ---------------- invoices ----------------
  const parseInv = (r) => r && { ...r, lines: P(r.lines, []) };
  const createInvoice = tx((inv) => {
    const r = db.prepare('INSERT INTO invoices (number, quote_number, created_at, lines, subtotal, shipping, tax_label, tax_rate, tax, total, due_date) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(`tmp-${crypto.randomBytes(8).toString('hex')}`, inv.quoteNumber, now(), J(inv.lines), inv.subtotal, inv.shipping, inv.taxLabel, inv.taxRate, inv.tax, inv.total, inv.dueDate || null);
    const id = Number(r.lastInsertRowid);
    const number = `INV-${now().slice(0, 4)}-${String(id).padStart(4, '0')}`;
    db.prepare('UPDATE invoices SET number = ? WHERE id = ?').run(number, id);
    return number;
  });
  const invoiceByNumber = (n) => parseInv(db.prepare('SELECT * FROM invoices WHERE number = ?').get(n));
  const invoicesForQuote = (q) => db.prepare('SELECT * FROM invoices WHERE quote_number = ? ORDER BY id').all(q).map(parseInv);
  const listInvoices = () => db.prepare(`SELECT i.*, q.customer FROM invoices i JOIN quotes q ON q.number = i.quote_number ORDER BY i.id DESC`).all()
    .map((r) => ({ ...parseInv(r), customer: P(r.customer, {}) }));
  const setInvoicePaid = (n, paid) => db.prepare('UPDATE invoices SET status = ?, paid_at = ? WHERE number = ?').run(paid ? 'paid' : 'unpaid', paid ? now() : null, n);
  const setInvoiceVoid = (n) => db.prepare("UPDATE invoices SET status = 'void' WHERE number = ?").run(n);
  const markInvoiceEmailed = (n) => db.prepare('UPDATE invoices SET emailed_at = ? WHERE number = ?').run(now(), n);

  return {
    raw: db,
    // quotes (create/byNumber/byToken/list/setStatus kept under their old names too)
    create: createQuote, createQuote, byNumber: quoteByNumber, quoteByNumber,
    byToken: (t) => parseQuote(db.prepare('SELECT * FROM quotes WHERE token = ?').get(t)),
    list: listQuotes, listQuotes, statusCounts, setStatus, addEvent, events, updateQuoteAdmin, setCosting, setFinal, getSetting, setSetting,
    addRevision, revisions, closeRequests, setRevisionItems,
    quotesForUser: (userId) => db.prepare('SELECT number, status FROM quotes WHERE user_id = ?').all(userId),
    // users
    userById, userByEmail, createUser, updateUser, setPassword, setReset, userByReset, listUsers,
    createSession, sessionUser, deleteSession, deleteUserSessions, purgeSessions,
    // jobs
    createJob, jobById, updateJob, linkJobQuote, deleteJob, listJobs,
    // invoices
    createInvoice, invoiceByNumber, invoicesForQuote, listInvoices, setInvoicePaid, setInvoiceVoid, markInvoiceEmailed,
    close: () => db.close()
  };
}

module.exports = { openDb };
