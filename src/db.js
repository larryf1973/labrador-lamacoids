'use strict';
/*
 * Quote storage. Uses Node's built-in SQLite (node:sqlite, Node 22.13+), so there is no native
 * module to compile when the host installs the app.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Silence the one-time "SQLite is an experimental feature" warning; everything else still prints.
const origEmit = process.emitWarning;
process.emitWarning = function (w, ...rest) {
  if (String(w && w.message ? w.message : w).includes('SQLite is an experimental feature')) return;
  return origEmit.call(this, w, ...rest);
};
const { DatabaseSync } = require('node:sqlite');

function openDb(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'quotes.db'));
  db.exec('PRAGMA journal_mode = WAL');
  db.exec(`CREATE TABLE IF NOT EXISTS quotes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT UNIQUE,
    created_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new',
    token TEXT NOT NULL UNIQUE,
    customer TEXT NOT NULL,
    delivery TEXT NOT NULL,
    items TEXT NOT NULL,
    subtotal REAL NOT NULL,
    approved_at TEXT,
    ip TEXT
  )`);
  // Added for application / environment answers. Safe to run on an older database.
  const cols = db.prepare('PRAGMA table_info(quotes)').all().map((c) => c.name);
  if (!cols.includes('application')) db.exec("ALTER TABLE quotes ADD COLUMN application TEXT NOT NULL DEFAULT '{}'");

  const insert = db.prepare('INSERT INTO quotes (created_at, token, customer, delivery, items, subtotal, ip, number, application) VALUES (?,?,?,?,?,?,?,?,?)');
  const setNumber = db.prepare('UPDATE quotes SET number = ? WHERE id = ?');

  function create(q) {
    const token = crypto.randomBytes(32).toString('hex');
    db.exec('BEGIN');
    try {
      const r = insert.run(new Date().toISOString(), token, JSON.stringify(q.customer), JSON.stringify(q.delivery), JSON.stringify(q.items),
        q.subtotal, q.ip || '', `tmp-${token}`, JSON.stringify(q.application || {}));
      const id = Number(r.lastInsertRowid);
      const number = `Q${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${String(id).padStart(4, '0')}`;
      setNumber.run(number, id);
      db.exec('COMMIT');
      return { id, number, token };
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }

  const parse = (r) => r && {
    ...r, customer: JSON.parse(r.customer), delivery: JSON.parse(r.delivery), items: JSON.parse(r.items),
    application: JSON.parse(r.application || '{}')
  };

  return {
    raw: db,
    create,
    byNumber: (n) => parse(db.prepare('SELECT * FROM quotes WHERE number = ?').get(n)),
    byToken: (t) => parse(db.prepare('SELECT * FROM quotes WHERE token = ?').get(t)),
    list: (limit = 200) => db.prepare('SELECT id, number, created_at, status, customer, subtotal FROM quotes ORDER BY id DESC LIMIT ?').all(limit)
      .map((r) => ({ ...r, customer: JSON.parse(r.customer) })),
    setStatus: (number, status) => db.prepare("UPDATE quotes SET status = ?, approved_at = CASE WHEN ? = 'approved' THEN ? ELSE approved_at END WHERE number = ?")
      .run(status, status, new Date().toISOString(), number),
    close: () => db.close()
  };
}

module.exports = { openDb };
