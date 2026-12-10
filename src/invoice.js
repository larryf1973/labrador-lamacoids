'use strict';
/* Invoice PDF. Business details come from settings (BUSINESS_ADDRESS, GST_NUMBER, PAYMENT_TERMS). */
const PDFDocument = require('pdfkit');

const money = (n) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n);

function buildInvoicePDF({ cfg, invoice, quote }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: 50, info: { Title: `Invoice ${invoice.number}`, Author: cfg.brand } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    const left = 50, W = doc.page.width - 100;
    const blue = '#0067a5', green = '#00843d';

    doc.rect(0, 0, doc.page.width, 8).fill(blue); doc.rect(0, 8, doc.page.width, 3).fill(green);
    doc.fillColor(green).font('Helvetica-Bold').fontSize(20).text(cfg.brand, left, 36);
    doc.fillColor('#333').font('Helvetica').fontSize(9.5);
    if (cfg.businessAddress) doc.text(cfg.businessAddress.split('|').map((s) => s.trim()).join('\n'));
    if (cfg.shopEmail) doc.text(cfg.shopEmail);
    if (cfg.gstNumber) doc.text(`GST/HST no. ${cfg.gstNumber}`);
    const topY = 36;
    doc.fillColor(blue).font('Helvetica-Bold').fontSize(22).text(invoice.status === 'void' ? 'INVOICE (VOID)' : 'INVOICE', left, topY, { width: W, align: 'right' });
    doc.fillColor('#000').font('Helvetica').fontSize(10)
      .text(`Invoice no.: ${invoice.number}`, left, topY + 30, { width: W, align: 'right' })
      .text(`Date: ${invoice.created_at.slice(0, 10)}`, { width: W, align: 'right' })
      .text(`Quote / order: ${quote.number}`, { width: W, align: 'right' });
    if (invoice.due_date) doc.text(`Due: ${invoice.due_date}`, { width: W, align: 'right' });
    if (quote.customer.po) doc.text(`Your PO: ${quote.customer.po}`, { width: W, align: 'right' });

    // Bill to / ship to
    let y = Math.max(doc.y, 140) + 16;
    const c = quote.customer, d = quote.delivery;
    doc.font('Helvetica-Bold').fontSize(10).fillColor(blue).text('BILL TO', left, y).text(d.method === 'ship' ? 'SHIP TO' : 'DELIVERY', left + W / 2, y);
    doc.fillColor('#000').font('Helvetica').fontSize(10);
    doc.text([c.name, c.company, c.email, c.phone].filter(Boolean).join('\n'), left, y + 14, { width: W / 2 - 10 });
    const yBill = doc.y;
    doc.text(d.method === 'ship' ? [d.name || c.name, d.street, `${d.city} ${d.province} ${d.postal}`].filter(Boolean).join('\n') : 'Pickup', left + W / 2, y + 14, { width: W / 2 });
    y = Math.max(yBill, doc.y) + 20;

    // Lines
    const cols = [[left, W - 250, 'Description', 'left'], [left + W - 250, 50, 'Qty', 'right'], [left + W - 190, 90, 'Unit price', 'right'], [left + W - 95, 95, 'Amount', 'right']];
    doc.rect(left, y - 4, W, 18).fill('#eef3f8'); doc.fillColor('#000').font('Helvetica-Bold').fontSize(9.5);
    cols.forEach(([x, w, t, a]) => doc.text(t, x + 4, y, { width: w - 8, align: a }));
    y += 20; doc.font('Helvetica').fontSize(9.5);
    invoice.lines.forEach((ln) => {
      const h = Math.max(14, doc.heightOfString(ln.description, { width: cols[0][1] - 8 }));
      if (y + h > doc.page.height - 170) { doc.addPage(); y = 60; }
      doc.text(ln.description, cols[0][0] + 4, y, { width: cols[0][1] - 8 });
      doc.text(String(ln.qty), cols[1][0] + 4, y, { width: cols[1][1] - 8, align: 'right' });
      doc.text(ln.unit == null ? '' : money(ln.unit), cols[2][0] + 4, y, { width: cols[2][1] - 8, align: 'right' });
      doc.text(money(ln.amount), cols[3][0] + 4, y, { width: cols[3][1] - 8, align: 'right' });
      y += h + 4;
      doc.moveTo(left, y - 2).lineTo(left + W, y - 2).strokeColor('#e3e7ec').lineWidth(0.5).stroke();
    });

    // Totals
    y += 8;
    const tot = (label, val, bold) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 12 : 10)
        .text(label, left + W - 280, y, { width: 180, align: 'right' }).text(val, left + W - 95, y, { width: 91, align: 'right' });
      y += bold ? 20 : 15;
    };
    tot('Subtotal', money(invoice.subtotal));
    if (invoice.shipping) tot('Shipping', money(invoice.shipping));
    if (invoice.tax_rate > 0 || invoice.tax) tot(`${invoice.tax_label} ${(invoice.tax_rate * 100).toFixed(invoice.tax_rate * 100 % 1 ? 2 : 0)}%`, money(invoice.tax));
    doc.moveTo(left + W - 280, y).lineTo(left + W, y).strokeColor('#333').lineWidth(0.8).stroke(); y += 6;
    tot('Total (CAD)', money(invoice.total), true);
    if (invoice.status === 'paid') { doc.fillColor(green).font('Helvetica-Bold').fontSize(14).text(`PAID ${invoice.paid_at ? invoice.paid_at.slice(0, 10) : ''}`, left, y - 30); doc.fillColor('#000'); }

    y += 16;
    doc.font('Helvetica-Bold').fontSize(10).text('Payment terms', left, y);
    doc.font('Helvetica').fontSize(9.5).fillColor('#333').text(cfg.paymentTerms, left, doc.y + 2, { width: W });
    doc.fillColor('#777').fontSize(8.5).text(`Thank you for your business. Questions? Reply to ${cfg.shopEmail || 'us'} quoting ${invoice.number}.`, left, doc.page.height - 70, { width: W, align: 'center', lineBreak: false });
    doc.end();
  });
}

module.exports = { buildInvoicePDF };
