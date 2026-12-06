'use strict';
/*
 * Customer file uploads: logos/artwork and reference photos of existing tags.
 * Files are checked by their actual content (not the name the browser sends), limited to 10 MB,
 * stored under DATA_DIR/uploads with a random id, and served back with headers that stop
 * an uploaded SVG from ever running script on this site.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');

const MAX_BYTES = 10 * 1024 * 1024;
const ID_RE = /^[0-9a-f]{32}$/;
const TYPES = {
  png: { mime: 'image/png', kind: 'image' },
  jpg: { mime: 'image/jpeg', kind: 'image' },
  webp: { mime: 'image/webp', kind: 'image' },
  svg: { mime: 'image/svg+xml', kind: 'vector' },
  pdf: { mime: 'application/pdf', kind: 'pdf' },
  heic: { mime: 'image/heic', kind: 'photo' }
};
const ALLOWED = { logo: ['png', 'jpg', 'webp', 'svg', 'pdf'], ref: ['png', 'jpg', 'webp', 'heic'] };

/** Identify a file from its first bytes. Returns a TYPES key or null. */
function sniff(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (buf.toString('ascii', 0, 5) === '%PDF-') return 'pdf';
  if (buf.toString('ascii', 4, 8) === 'ftyp' && /^(heic|heix|hevc|heif|mif1|msf1)$/.test(buf.toString('ascii', 8, 12))) return 'heic';
  const head = buf.toString('utf8', 0, Math.min(buf.length, 4096)).replace(/^﻿/, '').trimStart();
  if ((head.startsWith('<?xml') || head.startsWith('<svg') || head.startsWith('<!--') || head.startsWith('<!DOCTYPE svg')) && /<svg[\s>]/i.test(head)) return 'svg';
  return null;
}

function createUploads({ db, cfg }) {
  const dir = path.join(cfg.dataDir, 'uploads');
  fs.mkdirSync(dir, { recursive: true });
  db.raw.exec(`CREATE TABLE IF NOT EXISTS uploads (
    id TEXT PRIMARY KEY, purpose TEXT NOT NULL, name TEXT NOT NULL, ext TEXT NOT NULL, size INTEGER NOT NULL,
    created_at TEXT NOT NULL, user_id INTEGER, ip TEXT)`);
  const getRow = (id) => (ID_RE.test(String(id)) ? db.raw.prepare('SELECT * FROM uploads WHERE id = ?').get(id) : null);
  const filePath = (row) => path.join(dir, `${row.id}.${row.ext}`);

  const router = express.Router();
  const limiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many uploads. Please try again later.' } });

  router.post('/uploads', limiter, express.raw({ type: () => true, limit: MAX_BYTES }), (req, res) => {
    const purpose = req.query.purpose === 'ref' ? 'ref' : 'logo';
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!buf.length) return res.status(400).json({ error: 'No file received.' });
    const ext = sniff(buf);
    if (!ext || !ALLOWED[purpose].includes(ext)) {
      return res.status(415).json({ error: purpose === 'logo'
        ? 'Please use an SVG, PDF, PNG, JPG or WEBP file. For AI, EPS or DXF files, mention them in the notes and email them to us.'
        : 'Please use a JPG, PNG, WEBP or HEIC photo.' });
    }
    let name = 'file';
    try { name = decodeURIComponent(String(req.get('x-file-name') || 'file')); } catch (e) { /* keep default */ }
    name = name.replace(/[\u0000-\u001f\u007f/\\]/g, '_').slice(0, 120) || 'file';
    const id = crypto.randomBytes(16).toString('hex');
    fs.writeFileSync(path.join(dir, `${id}.${ext}`), buf);
    db.raw.prepare('INSERT INTO uploads (id, purpose, name, ext, size, created_at, user_id, ip) VALUES (?,?,?,?,?,?,?,?)')
      .run(id, purpose, name, ext, buf.length, new Date().toISOString(), req.user ? req.user.id : null, req.ip || '');
    res.status(201).json({ id, name, type: TYPES[ext].mime, kind: TYPES[ext].kind, ext, size: buf.length });
  });

  router.get('/uploads/:id', (req, res) => {
    const row = getRow(req.params.id);
    if (!row || !fs.existsSync(filePath(row))) return res.status(404).json({ error: 'Not found.' });
    res.set({
      'Content-Type': TYPES[row.ext].mime,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox",
      'Content-Disposition': `inline; filename="${row.name.replace(/[^\w.\- ]/g, '_')}"`,
      'Cache-Control': 'private, max-age=86400'
    });
    res.sendFile(filePath(row));
  });

  /** Upload record + file contents, for the proof PDF and email attachments. */
  function load(id) {
    const row = getRow(id);
    if (!row || !fs.existsSync(filePath(row))) return null;
    return { ...row, mime: TYPES[row.ext].mime, kind: TYPES[row.ext].kind, data: fs.readFileSync(filePath(row)) };
  }
  return { router, getRow, load };
}

module.exports = { createUploads, sniff, ID_RE, TYPES };
