'use strict';
const PDFDocument = require('pdfkit');
const SVGtoPDF = require('svg-to-pdfkit');
const fonts = require('./fonts');
const engine = require('./engine');

const money = (n) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n);
const frac = (x) => {
  const s = Math.round(x * 16), whole = Math.floor(s / 16), r = s % 16;
  if (!r) return String(whole);
  let n = r, d = 16; while (n % 2 === 0) { n /= 2; d /= 2; }
  return (whole ? whole + ' ' : '') + n + '/' + d;
};
const mm = (inch) => `${(inch * 25.4).toFixed(1)} mm`;

const { drawingScale, ratioText } = engine.geo;
const TYPE_ORDER = ['nameplate', 'pipe', 'valve', 'ring'];
const SECTION = { nameplate: 'Panel tags / nameplates', pipe: 'Pipe labels', valve: 'Valve tags', ring: 'Ring tags (push-buttons and pilot lights)' };

/** Specification rows for one evaluated item. */
function specRows(it, priced = null) {
  const d = it.design, L = it.L;
  const text = engine.activeLines(d).map((l) => l.text).join('  /  ');
  const rows = [
    ['Overall size', `${frac(L.W)}" x ${frac(L.H)}"  (${mm(L.W)} x ${mm(L.H)})`],
    ['Priced area', `${it.areaSqIn.toFixed(2)} sq in`],
    ['Material', `${engine.STOCK.name} engraving stock`],
    ['Colour', `${engine.geo.comboLabel(d.combo)} (engraved letters on face colour)`],
    ['Text', engine.activeLines(d).map((l) => {
      const st = [l.b && 'bold', l.i && 'italic', l.u && 'underlined', l.inv && 'inverted (engraved box, letters in face colour)'].filter(Boolean);
      return l.text + (st.length ? ` (${st.join(', ')})` : '') + (d.type === 'nameplate' || d.type === 'pipe' ? (l.scale !== 1 ? ` [${l.scale}x]` : '') : '');
    }).join('  /  ') || text || '-'],
    ['Font / letter height', `${d.font}, ${frac(L.C)}" (${mm(L.C)}) cap height`]
  ];
  if (d.type === 'valve') rows.push(['Shape', `${d.shape[0].toUpperCase() + d.shape.slice(1)}, ${frac(d.dia)}" ${d.shape === 'round' ? 'diameter' : 'across flats'}`]);
  if (d.type === 'ring') {
    const b = engine.RING_BUTTONS[d.button];
    rows.push(['Shape', d.ringShape === 'round' ? `Round, ${d.ringMM} mm (${(d.ringMM / 25.4).toFixed(3)}") outside diameter; text curved around the button` : 'Rectangular; straight text above and below the button']);
    rows.push(['Button hole', `${d.button} mm operator: ${b.hole} mm hole, centred, ${d.keyed ? `keyed (${b.keyW} mm wide x ${b.keyD} mm deep notch at 12 o'clock)` : 'plain round'}`]);
  }
  if (d.type === 'pipe' && d.pipeNPS) {
    const sg = engine.geo.pipeSuggestion(d.pipeNPS, d.insul);
    rows.push(['Pipe', `${d.pipeNPS}" nominal (OD ${sg.od.toFixed(3)}"${d.insul ? ` incl. ${frac(d.insul)}" insulation` : ''}). ASME A13.1: letters at least ${frac(sg.letter)}", colour field at least ${sg.length}" long`]);
  }
  if (d.type === 'pipe') rows.push(['Flow arrow', { none: 'None', left: 'Left', right: 'Right', both: 'Both directions' }[d.arrow]]);
  if (d.type !== 'ring') {
    if (d.mount === 'tie') {
      const sl = engine.geo.tieSlot(d), n = d.type === 'valve' ? 1 : 4;
      const tp = engine.geo.tiePos(d, L.W, L.H);
      const where = n === 4 ? `, two at each end; slot centres ${frac(tp.cx)}" (${mm(tp.cx)}) from the left/right edges and ${frac(tp.cy)}" (${mm(tp.cy)}) from the top/bottom edges`
        : `, centred, slot centre ${frac(tp.cy)}" (${mm(tp.cy)}) from the top edge`;
      rows.push(['Mounting', `Tie-wrap slots: ${n} x ${sl.len.toFixed(3)}" x ${sl.wid.toFixed(3)}" (${mm(sl.len)} x ${mm(sl.wid)}) for ${d.tieW}" wide x ${d.tieT}" thick ties${where}`]);
    } else if (d.mount === 'holes') {
      rows.push(['Mounting', `${d.type === 'valve' ? 'Hole for chain' : 'Screw holes'}: ${d.holes} x ${frac(d.holeDia)}" dia., ${frac(d.inset)}" from edge to centre`]);
    } else if (d.mount === 'rivets') {
      const rv = engine.geo.RIVETS[d.rivet];
      rows.push(['Mounting', `Rivet holes for ${rv.label} rivets: ${d.holes} x ${rv.hole.toFixed(4)}" (${mm(rv.hole)}) dia., ${frac(d.inset)}" from edge to centre`]);
    } else rows.push(['Mounting', 'No holes or slots']);
  }
  if (d.type === 'nameplate' || d.type === 'pipe' || (d.type === 'ring' && d.ringShape === 'rect')) rows.push(['Corners', d.radius ? `${frac(d.radius)}" radius` : 'Square']);
  rows.push(['Adhesive', d.adhesive ? 'Adhesive back' : 'None']);
  if (d.logo) rows.push(['Logo / artwork', `${d.logo.name} - ${d.logoPos} the text, ${{ s: 'small', m: 'medium', l: 'large' }[d.logoSize]}, ${frac(L.logo ? L.logo.w : 0)}" x ${frac(L.logo ? L.logo.h : 0)}"; engraved in the letter colour${d.logo.kind === 'pdf' ? ' (PDF artwork reviewed separately)' : ''}`]);
  if (d.refPhoto) rows.push(['Reference photo', `${d.refPhoto.name} (supplied to match an existing tag)`]);
  if (d.ref) rows.push(['Your reference', d.ref]);
  rows.push(priced
    ? ['Quantity / price', `${d.qty} @ ${money(priced.unit)} = ${money(priced.line)}`]
    : ['Quantity / price', `${d.qty} @ ${money(it.unit)} = ${money(it.line)}   ($${it.ratePerSqIn.toFixed(2)}/sq in)`]);
  return rows;
}

/**
 * Proof sheet PDF: cover page (customer, application, order summary) then one section per tag
 * type, each item drawn at 1:1, or at a standard reduced scale when it will not fit on a letter
 * page, with the scale printed under the drawing, then its specs.
 *
 * pricing (optional, from the back-office cost calculator) turns the estimate into a quote:
 *   { rows: [{ unit, line }], totals: orderTotals(...) }
 * Only net prices are printed: never costs, mark-up or discount.
 */
function buildProofPDF({ brand, quote, evaluated, appRows = [], loadUpload = null, pricing = null, revisions = [] }) {
  const rev = quote.revision || 'A';
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: 50, bufferPages: true, info: { Title: `Proof ${quote.number} Rev ${rev}`, Author: brand } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const regName = {};
    Object.entries(fonts.FONTS).forEach(([key, f]) => {
      const name = `${f.fam}-${f.w}`;
      if (!regName[name]) { doc.registerFont(name, fonts.filePath(key)); regName[name] = true; }
    });
    const fontCallback = (family, bold) => {
      const fam = String(family).split(',')[0].replace(/["']/g, '').trim();
      return [`${fam}-${bold ? 700 : 400}`, `${fam}-400`, `${fam}-700`].find((n) => regName[n]) || 'Helvetica';
    };

    const left = 50, pageW = doc.page.width - 100, bottom = () => doc.page.height - 60;
    const ensure = (h) => { if (doc.y + h > bottom()) doc.addPage(); };
    function kv(rows, keyW = 130, size = 9.5) {
      rows.forEach(([k, v]) => {
        const h = Math.max(doc.font('Helvetica').fontSize(size).heightOfString(String(v), { width: pageW - keyW }), 12);
        ensure(h + 2);
        const y = doc.y;
        doc.font('Helvetica-Bold').fontSize(size).fillColor('#333').text(k, left, y, { width: keyW - 8 });
        doc.font('Helvetica').fillColor('#000').text(String(v), left + keyW, y, { width: pageW - keyW });
        doc.y = y + h + 2; doc.x = left;
      });
    }
    const heading = (t, size = 13) => { doc.moveDown(0.6); ensure(40); doc.font('Helvetica-Bold').fontSize(size).fillColor('#0b3d6e').text(t, left); doc.moveTo(left, doc.y + 2).lineTo(left + pageW, doc.y + 2).strokeColor('#0b3d6e').lineWidth(0.7).stroke(); doc.moveDown(0.5); doc.fillColor('#000'); };

    // ---- Cover ----
    doc.font('Helvetica-Bold').fontSize(20).fillColor('#0b3d6e').text(brand);
    doc.font('Helvetica').fontSize(12).fillColor('#333').text(pricing ? `Quote and proof sheet - ${quote.number} - Rev ${rev}` : `Proof sheet and specifications - quote ${quote.number} - Rev ${rev}`);
    const yTitle = doc.y;
    // Revision letter box, top right.
    doc.save().roundedRect(left + pageW - 70, 50, 70, 34, 4).fillAndStroke('#0b3d6e', '#0b3d6e').restore();
    doc.font('Helvetica').fontSize(7.5).fillColor('#fff').text('PROOF REVISION', left + pageW - 70, 54, { width: 70, align: 'center' });
    doc.font('Helvetica-Bold').fontSize(14).text(`Rev ${rev}`, left + pageW - 70, 65, { width: 70, align: 'center' });
    doc.x = left; doc.y = yTitle; doc.font('Helvetica').fontSize(12).fillColor('#333');
    doc.text(pricing ? `Quote date: ${(pricing.date || new Date().toISOString()).slice(0, 10)}  (requested ${quote.created_at.slice(0, 10)})` : `Date: ${quote.created_at.slice(0, 10)}`);
    doc.moveDown(0.5).fillColor('#b3261e').font('Helvetica-Bold').fontSize(10)
      .text('DRAFT - NOT APPROVED FOR PRODUCTION. Check spelling, sizes, colours, holes and mounting carefully before approving.');
    doc.fillColor('#000');

    const c = quote.customer, dl = quote.delivery;
    heading('Customer');
    kv([['Name', c.name], ['Company', c.company || '-'], ['Email', c.email], ['Phone', c.phone || '-'], ['PO / reference', c.po || '-'],
      ['Delivery', dl.method === 'ship' ? `Ship to ${dl.name || c.name}, ${dl.street}, ${dl.city} ${dl.province} ${dl.postal}` : 'Pickup']]);
    if (appRows.length) { heading('Application and environment'); kv(appRows); }
    if (c.notes) { heading('Notes'); doc.font('Helvetica').fontSize(9.5).text(c.notes, { width: pageW }); }
    // Change log: who asked for what, and which revision answered it.
    const log = revisions.filter((r) => r.kind !== 'approved' || r.rev === rev);
    if (log.some((r) => r.kind === 'revision' || r.kind === 'request')) {
      heading('Revision history');
      const what = { request: 'Changes requested', revision: 'Revised proof', approved: 'Approved', copied: 'Started from' };
      kv(log.map((r) => [`Rev ${r.rev}  ${r.at.slice(0, 10)}`, `${what[r.kind] || r.kind} - ${r.by}${r.note ? ': ' + r.note : ''}${r.kind === 'request' && r.marks.length ? ` (${r.marks.length} note${r.marks.length > 1 ? 's' : ''} on the proof: ${r.marks.map((m, i) => `${i + 1}) item ${m.item + 1}: ${m.text}`).join('; ')})` : ''}`]), 110, 8.5);
    }

    heading('Order summary');
    const cols = [[left, 24, '#'], [left + 24, 150, 'Type'], [left + 174, 120, 'Size (in)'], [left + 294, 50, 'Qty'], [left + 344, 80, 'Unit'], [left + 424, 88, 'Line']];
    const row = (vals, bold) => {
      ensure(14); const y = doc.y;
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9.5);
      vals.forEach((v, i) => doc.text(String(v), cols[i][0], y, { width: cols[i][1] - 4, align: i >= 3 ? 'right' : 'left' }));
      doc.y = y + 14; doc.x = left;
    };
    row(cols.map((x) => x[2]), true);
    const ordered = [];
    TYPE_ORDER.forEach((t) => evaluated.items.forEach((it, i) => { if (it.design.type === t) ordered.push({ it, n: i + 1 }); }));
    const pr = (n) => (pricing ? pricing.rows[n - 1] : null);
    ordered.forEach(({ it, n }) => row([n, engine.TYPE_NAMES[it.design.type].replace(' (push-button / light)', ''), `${frac(it.L.W)} x ${frac(it.L.H)}`, it.design.qty, money(pr(n) ? pr(n).unit : it.unit), money(pr(n) ? pr(n).line : it.line)]));
    doc.moveDown(0.3);
    if (pricing) {
      const t = pricing.totals, tot = [];
      tot.push(['Subtotal', t.subtotal]);
      if (t.shipping) tot.push(['Shipping', t.shipping]);
      if (t.tax) tot.push([t.taxLabel, t.tax]);
      tot.push(['Total (CAD)', t.total]);
      tot.forEach(([k, v], i) => {
        ensure(14); const y = doc.y;
        doc.font(i === tot.length - 1 ? 'Helvetica-Bold' : 'Helvetica').fontSize(i === tot.length - 1 ? 11 : 9.5)
          .text(k, cols[3][0] - 120, y, { width: 200, align: 'right' }).text(money(v), cols[5][0], y, { width: cols[5][1] - 4, align: 'right' });
        doc.y = y + 15; doc.x = left;
      });
      doc.font('Helvetica').fontSize(8.5).fillColor('#555').text(`Prices in Canadian dollars. Approve this quote and the artwork using the link in our email. Production starts after approval.`, left, doc.y + 4, { width: pageW });
    } else {
      doc.font('Helvetica-Bold').fontSize(11).text(`Estimated subtotal: ${money(evaluated.subtotal)}  (before shipping${require('./config').chargeTax ? ' and tax' : ''})`, left, doc.y, { width: pageW, align: 'right' });
      doc.font('Helvetica').fontSize(8.5).fillColor('#555').text(`Pricing: ${engine.displayRates().text}. Area is the overall width x height of each tag. Holes and radius corners are included. This is an estimate; the final quote is confirmed after review.`, left, doc.y + 4, { width: pageW });
    }
    doc.fillColor('#000');

    // ---- One section per tag type ----
    TYPE_ORDER.forEach((t) => {
      const group = ordered.filter((o) => o.it.design.type === t);
      if (!group.length) return;
      doc.addPage();
      heading(SECTION[t], 15);
      group.forEach(({ it, n }) => {
        const d = it.design, L = it.L;
        // Largest drawing that fits a fresh page under the item title, with room for the scale note.
        const maxH = (doc.page.height - doc.page.margins.top - 60 - 110) / 72;   // ~7.9 in, leaves room for the section heading
        const { scale, ratio } = drawingScale(L.W, L.H, pageW / 72, maxH);
        const h = L.H * 72 * scale;
        ensure(h + 230 <= maxH * 72 + 70 ? h + 230 : h + 70);
        doc.font('Helvetica-Bold').fontSize(11.5).text(`Item ${n}${d.ref ? ' - ' + d.ref : ''}`, left);
        doc.moveDown(0.3);
        const y = doc.y;
        // Logo files PDFKit can draw (PNG, JPG, SVG) are placed over the plate; anything else shows a labelled box.
        const logoFile = d.logo && L.logo && loadUpload ? loadUpload(d.logo.id) : null;
        const drawable = logoFile && ['png', 'jpg', 'svg'].includes(logoFile.ext);
        SVGtoPDF(doc, engine.plateSVG(d, L, { pt: true, logoMode: drawable ? 'none' : 'placeholder' }), left, y, { width: L.W * 72 * scale, height: h, preserveAspectRatio: 'xMinYMin meet', fontCallback, assumePt: true });
        if (drawable) {
          const k = 72 * scale, bx = left + L.logo.x * k, by = y + L.logo.y * k, bw = L.logo.w * k, bh = L.logo.h * k;
          try {
            if (logoFile.ext === 'svg') {
              // Show vector art the way it engraves: dark parts in the letter colour, light parts in the face colour.
              const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
              const fg = rgb(d.fg), bg = rgb(d.bg);
              const colorCallback = (res) => (res && res[0] ? [(0.2126 * res[0][0] + 0.7152 * res[0][1] + 0.0722 * res[0][2]) < 150 ? fg : bg, res[1]] : res);
              SVGtoPDF(doc, logoFile.data.toString('utf8'), bx, by, { width: bw, height: bh, preserveAspectRatio: 'xMidYMid meet', colorCallback });
            }
            else doc.image(logoFile.data, bx, by, { fit: [bw, bh], align: 'center', valign: 'center' });
          } catch (e) { doc.rect(bx, by, bw, bh).dash(3, { space: 2 }).stroke(d.fg).undash(); }
        }
        doc.y = y + h + 4; doc.x = left;
        // Scale note and a 1 inch check bar drawn at the same scale as the tag.
        const barY = doc.y + 3, barW = 72 * scale;
        doc.save().lineWidth(0.8).strokeColor('#000').moveTo(left, barY).lineTo(left + barW, barY).stroke()
          .moveTo(left, barY - 3).lineTo(left, barY + 3).moveTo(left + barW, barY - 3).lineTo(left + barW, barY + 3).stroke().restore();
        doc.font('Helvetica').fontSize(7).fillColor('#555').text(`1 in (25.4 mm)${scale < 1 ? ` at ${ratioText(ratio)}` : ''}`, left + barW + 6, barY - 3, { lineBreak: false });
        doc.x = left; doc.y = barY + 7;
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor(scale < 1 ? '#b3261e' : '#1b5e20')
          .text(scale < 1
            ? `SCALE ${ratioText(ratio)} (${+(scale * 100).toFixed(1)}% of actual size). Too large for letter paper at full size. Do not measure this drawing; use the dimensions below.`
            : 'SCALE 1:1 (actual size). Print at 100% / "Actual size", not "Fit to page". Check the 1 in bar with a ruler.', left, doc.y, { width: pageW });
        doc.fillColor('#000').moveDown(0.3);
        kv(specRows(it, pricing && pricing.rows[n - 1] ? pricing.rows[n - 1] : null));
        const photo = d.refPhoto && loadUpload ? loadUpload(d.refPhoto.id) : null;
        if (photo && ['png', 'jpg'].includes(photo.ext)) {
          ensure(130);
          doc.font('Helvetica-Oblique').fontSize(8).fillColor('#555').text('Reference photo supplied by customer:', left, doc.y + 4);
          try { const py = doc.y + 2; doc.image(photo.data, left, py, { fit: [200, 120] }); doc.y = py + 124; } catch (e) { /* unreadable image */ }
          doc.fillColor('#000');
        }
        doc.moveDown(0.8);
      });
    });

    // Footer with page numbers.
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      doc.page.margins.bottom = 0;
      doc.font('Helvetica').fontSize(8).fillColor('#777')
        .text(`${brand} - quote ${quote.number} - Rev ${rev} - page ${i + 1} of ${range.count}`, left, doc.page.height - 40, { width: pageW, align: 'center', lineBreak: false });
    }
    doc.end();
  });
}

module.exports = { buildProofPDF, specRows, drawingScale, ratioText };
