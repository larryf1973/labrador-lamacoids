'use strict';
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const { esc, TYPE_NAMES } = require('./engine');

/*
 * Three ways to send, chosen automatically:
 *  1. RESEND_API_KEY set  -> Resend's HTTPS API (recommended on Render; no SMTP ports needed).
 *  2. SMTP_HOST set       -> SMTP (ports 465/587 work on Render paid instances, not on Free).
 *  3. neither             -> development: each message is saved as an .eml file in data/outbox.
 */
function createMailer(cfg) {
  const mode = cfg.resendKey ? 'resend' : cfg.smtp.host ? 'smtp' : 'dev';
  const live = mode !== 'dev';
  const from = cfg.mailFrom || `${cfg.brand} <no-reply@localhost>`;
  const outbox = path.join(cfg.dataDir, 'outbox');
  const transport = mode === 'smtp'
    ? nodemailer.createTransport({ host: cfg.smtp.host, port: cfg.smtp.port, secure: cfg.smtp.secure, auth: cfg.smtp.user ? { user: cfg.smtp.user, pass: cfg.smtp.pass } : undefined })
    : nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' });

  async function sendResend(msg) {
    const body = {
      from, to: [msg.to], subject: msg.subject, text: msg.text, html: msg.html,
      reply_to: msg.replyTo || undefined,
      attachments: (msg.attachments || []).map((a) => ({ filename: a.filename, content: Buffer.from(a.content).toString('base64') }))
    };
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${cfg.resendKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 300)}`);
    return r.json();
  }

  async function send(msg) {
    if (mode === 'resend') return sendResend(msg);
    const info = await transport.sendMail({ from, ...msg });
    if (mode === 'dev') {
      fs.mkdirSync(outbox, { recursive: true });
      const safe = String(msg.to).replace(/[^a-z0-9@.-]/gi, '_');
      fs.writeFileSync(path.join(outbox, `${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${safe}.eml`), info.message);
    }
    return info;
  }

  async function sendQuoteEmails({ quote, token, pdf, evaluated, appRows = [], extraAttachments = [] }) {
    const approveUrl = `${cfg.baseUrl}/approve/${token}`;
    const c = quote.customer;
    const attachment = { filename: `Proof-${quote.number}.pdf`, content: pdf, contentType: 'application/pdf' };
    const money = (n) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n);
    const total = money(evaluated.subtotal);
    const results = { customer: false, shop: false };

    // Shop copy first: you always hear about a request even if the customer's address bounces.
    if (cfg.shopEmail) {
      const itemsTxt = evaluated.items.map((it, i) => `${i + 1}. ${TYPE_NAMES[it.design.type]} ${it.L.W.toFixed(3)}" x ${it.L.H.toFixed(3)}" qty ${it.design.qty} @ ${money(it.unit)} = ${money(it.line)}${it.design.ref ? ' (ref ' + it.design.ref + ')' : ''}${it.design.logo ? ' [logo attached]' : ''}${it.design.refPhoto ? ' [reference photo attached]' : ''}`).join('\n');
      const appTxt = appRows.map(([k, v]) => `${k}: ${v}`).join('\n');
      const d = quote.delivery;
      const delivTxt = d.method === 'ship' ? `Ship to: ${d.name || c.name}, ${d.street}, ${d.city} ${d.province} ${d.postal}` : 'Pickup';
      await send({
        to: cfg.shopEmail, replyTo: c.email,
        subject: `New quote request ${quote.number}: ${c.name}${c.company ? ' (' + c.company + ')' : ''} - ${total}`,
        text: `Quote ${quote.number}\n\nCUSTOMER\n${c.name}${c.company ? ', ' + c.company : ''}\n${c.email}  ${c.phone || ''}\nPO: ${c.po || '-'}\n${delivTxt}\n\nAPPLICATION\n${appTxt}\n\nITEMS\n${itemsTxt}\n\nEstimated subtotal: ${total} (before shipping${cfg.chargeTax ? ' and tax' : ''})\n\nNotes:\n${c.notes || '-'}\n\nProof sheet PDF and full quote data (JSON) attached. Reply to this email to reach the customer.`,
        html: `<h2>Quote ${esc(quote.number)}</h2><p><b>${esc(c.name)}</b>${c.company ? ', ' + esc(c.company) : ''}<br>${esc(c.email)} ${esc(c.phone || '')}<br>PO: ${esc(c.po || '-')}<br>${esc(delivTxt)}</p>
<h3>Application</h3><table cellpadding="4">${appRows.map(([k, v]) => `<tr><td><b>${esc(k)}</b></td><td>${esc(v)}</td></tr>`).join('')}</table>
<h3>Items</h3><pre>${esc(itemsTxt)}</pre><p><b>Estimated subtotal: ${esc(total)}</b> (before shipping${cfg.chargeTax ? ' and tax' : ''})</p><p>Notes: ${esc(c.notes || '-')}</p>`,
        attachments: [attachment, { filename: `${quote.number}.json`, content: Buffer.from(JSON.stringify(quote, null, 2)), contentType: 'application/json' }, ...extraAttachments]
      });
      results.shop = true;
    }

    if (cfg.sendCustomerCopy) {
      await send({
        to: c.email, replyTo: cfg.shopEmail || undefined,
        subject: `${cfg.brand}: proof for quote ${quote.number}`,
        text: `Hello ${c.name},\n\nThank you for your request. Your proof sheet is attached.\nEstimated subtotal: ${total} (before shipping${cfg.chargeTax ? ' and tax' : ''}). We will confirm the final quote.\n\nIf the artwork is correct, approve it here: ${approveUrl}\nIf anything needs changing, open the same link and mark up the proof, or reply to this email.\n\n${cfg.brand}`,
        html: `<p>Hello ${esc(c.name)},</p><p>Thank you for your request. Your proof sheet is attached.</p><p>Estimated subtotal: <b>${esc(total)}</b> (before shipping${cfg.chargeTax ? ' and tax' : ''}). We will confirm the final quote.</p><p>If the artwork is correct, <a href="${esc(approveUrl)}">approve it here</a>. If anything needs changing, open the same link to mark up the proof, or reply to this email.</p><p>${esc(cfg.brand)}</p>`,
        attachments: [attachment]
      });
      results.customer = true;
    }
    return results;
  }

  async function sendApprovalNotice({ quote }) {
    if (!cfg.shopEmail) return;
    await send({
      to: cfg.shopEmail, replyTo: quote.customer.email,
      subject: `Artwork APPROVED: quote ${quote.number}`,
      text: `${quote.customer.name} approved the artwork for quote ${quote.number}. Confirm the final price, shipping and payment before production.`
    });
  }

  /** The customer marked up the proof and asked for changes. */
  async function sendChangeRequest({ quote, rev, marks, comment, by }) {
    if (!cfg.shopEmail) return;
    const url = `${cfg.baseUrl}/admin/quotes/${quote.number}`;
    const lines = marks.map((m, i) => `${i + 1}. Item ${m.item + 1}${m.ax != null ? ' (arrow)' : ''}: ${m.text}`);
    await send({
      to: cfg.shopEmail, replyTo: quote.customer.email,
      subject: `Changes requested: quote ${quote.number} Rev ${rev}`,
      text: `${by} asked for changes to the proof for quote ${quote.number} (Rev ${rev}).\n\n${lines.join('\n')}${comment ? `\n\nGeneral comments:\n${comment}` : ''}\n\nSee the marked-up proof and issue the next revision in the back office:\n${url}`,
      html: `<p>${esc(by)} asked for changes to the proof for quote <b>${esc(quote.number)}</b> (Rev ${esc(rev)}).</p>${lines.length ? `<ol>${marks.map((m) => `<li>Item ${m.item + 1}${m.ax != null ? ' (arrow)' : ''}: ${esc(m.text)}</li>`).join('')}</ol>` : ''}${comment ? `<p><b>General comments:</b><br>${esc(comment).replace(/\n/g, '<br>')}</p>` : ''}<p><a href="${esc(url)}">See the marked-up proof in the back office</a></p>`
    });
  }

  async function sendPasswordReset({ to, url }) {
    await send({
      to, replyTo: cfg.shopEmail || undefined,
      subject: `${cfg.brand}: reset your password`,
      text: `Someone (hopefully you) asked to reset the password for your ${cfg.brand} account.\n\nSet a new password here (link expires in 1 hour):\n${url}\n\nIf you didn't ask for this, ignore this email; your password stays the same.`,
      html: `<p>Someone (hopefully you) asked to reset the password for your ${esc(cfg.brand)} account.</p><p><a href="${esc(url)}">Set a new password</a> (link expires in 1 hour).</p><p>If you didn't ask for this, ignore this email; your password stays the same.</p>`
    });
  }

  /** Order update to the customer (status change, final price, tracking). */
  async function sendStatusUpdate({ quote, statusLabel, message, totals, tracking }) {
    const money = (n) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n);
    const rows = [];
    if (totals && totals.priced) rows.push(['Subtotal', money(totals.subtotal)], ...(totals.shipping ? [['Shipping', money(totals.shipping)]] : []), ...(totals.tax ? [[totals.taxLabel, money(totals.tax)]] : []), ['Total', money(totals.total)]);
    if (tracking && tracking.number) rows.push(['Tracking', `${tracking.carrier ? tracking.carrier + ' ' : ''}${tracking.number}`]);
    const approve = quote.status === 'quoted' && quote.token ? `${cfg.baseUrl}/approve/${quote.token}` : '';
    await send({
      to: quote.customer.email, replyTo: cfg.shopEmail || undefined,
      subject: `${cfg.brand}: order ${quote.number} - ${statusLabel}`,
      text: `Hello ${quote.customer.name},\n\nYour order ${quote.number} is now: ${statusLabel}.\n${message ? '\n' + message + '\n' : ''}${rows.length ? '\n' + rows.map(([k, v]) => `${k}: ${v}`).join('\n') + '\n' : ''}${approve ? `\nTo approve this quote and artwork: ${approve}\n` : ''}\nYou can see your order any time by signing in at ${cfg.baseUrl}\n\n${cfg.brand}`,
      html: `<p>Hello ${esc(quote.customer.name)},</p><p>Your order <b>${esc(quote.number)}</b> is now: <b>${esc(statusLabel)}</b>.</p>${message ? `<p>${esc(message).replace(/\n/g, '<br>')}</p>` : ''}${rows.length ? `<table cellpadding="4">${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td><b>${esc(v)}</b></td></tr>`).join('')}</table>` : ''}${approve ? `<p><a href="${esc(approve)}">Approve this quote and artwork</a></p>` : ''}<p>You can see your order any time by <a href="${esc(cfg.baseUrl)}">signing in</a>.</p><p>${esc(cfg.brand)}</p>`
    });
  }

  /** The priced quote and proof from the back-office cost calculator, with the approval link. */
  async function sendQuote({ quote, pdf, totals, message = '' }) {
    const money = (n) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n);
    const url = `${cfg.baseUrl}/approve/${quote.token}`;
    const rows = [['Subtotal', money(totals.subtotal)], ...(totals.shipping ? [['Shipping', money(totals.shipping)]] : []), ...(totals.tax ? [[totals.taxLabel, money(totals.tax)]] : []), ['Total (CAD)', money(totals.total)]];
    await send({
      to: quote.customer.email, replyTo: cfg.shopEmail || undefined,
      subject: `${cfg.brand}: your quote ${quote.number}${quote.revision && quote.revision !== 'A' ? ` (revised proof, Rev ${quote.revision})` : ''} - ${money(totals.total)}`,
      text: `Hello ${quote.customer.name},\n\nYour quote and proof sheet for ${quote.number} are attached.\n${message ? '\n' + message + '\n' : ''}\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\nPlease check the proof (spelling, sizes, colours, mounting) and the price. To approve both, open:\n${url}\n\nIf anything needs changing, open the same link and mark up the proof, or reply to this email.\n\n${cfg.brand}`,
      html: `<p>Hello ${esc(quote.customer.name)},</p><p>Your quote and proof sheet for <b>${esc(quote.number)}</b> are attached.</p>${message ? `<p>${esc(message).replace(/\n/g, '<br>')}</p>` : ''}<table cellpadding="4">${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td><b>${esc(v)}</b></td></tr>`).join('')}</table><p>Please check the proof (spelling, sizes, colours, mounting) and the price.</p><p><a href="${esc(url)}">Review and approve this quote</a></p><p>If anything needs changing, open the same link to mark up the proof, or reply to this email.</p><p>${esc(cfg.brand)}</p>`,
      attachments: [{ filename: `Quote-${quote.number}.pdf`, content: pdf, contentType: 'application/pdf' }]
    });
  }

  async function sendInvoice({ quote, invoice, pdf }) {
    const money = (n) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n);
    await send({
      to: quote.customer.email, replyTo: cfg.shopEmail || undefined,
      subject: `${cfg.brand}: invoice ${invoice.number} for order ${quote.number}`,
      text: `Hello ${quote.customer.name},\n\nYour invoice ${invoice.number} for ${money(invoice.total)} is attached.${invoice.due_date ? ' Due ' + invoice.due_date + '.' : ''}\n\n${cfg.paymentTerms}\n\n${cfg.brand}`,
      html: `<p>Hello ${esc(quote.customer.name)},</p><p>Your invoice <b>${esc(invoice.number)}</b> for <b>${esc(money(invoice.total))}</b> is attached.${invoice.due_date ? ' Due ' + esc(invoice.due_date) + '.' : ''}</p><p>${esc(cfg.paymentTerms)}</p><p>${esc(cfg.brand)}</p>`,
      attachments: [{ filename: `${invoice.number}.pdf`, content: pdf, contentType: 'application/pdf' }]
    });
  }

  return { sendQuoteEmails, sendApprovalNotice, sendChangeRequest, sendPasswordReset, sendStatusUpdate, sendQuote, sendInvoice, live, mode };
}

module.exports = { createMailer };
