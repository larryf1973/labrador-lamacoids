'use strict';
/*
 * Authoritative design engine: input sanitising, layout, SVG, pricing.
 * Dimensions are inches. This is a port of the browser preview logic; the server result is
 * the one that is priced, proofed and stored. Keep the two in step when you change either.
 */
const fonts = require('./fonts');
const PRICING = require('./pricing.json');
const { limits: DEFAULT_LIMITS } = require('./config');

/* Stock two-ply laminate pairs: face colour / engraved (core) colour. Edit to match your stock. */
const COMBOS = {
  'White / Black': ['#f5f5f2', '#111111'], 'Black / White': ['#141414', '#f5f5f2'],
  'Red / White': ['#c8102e', '#ffffff'], 'White / Red': ['#f5f5f2', '#c8102e'],
  'Yellow / Black': ['#f2c500', '#111111'], 'Blue / White': ['#0057b8', '#ffffff'],
  'White / Blue': ['#f5f5f2', '#0057b8'], 'Green / White': ['#00843d', '#ffffff'],
  'Orange / Black': ['#ee7203', '#111111'], 'Grey / Black': ['#b9bec5', '#111111']
};
/* Push-button / pilot-light mounting holes (in). 22 mm operators: 22.5 mm hole; 30 mm operators: 30.5 mm hole. */
const RING_HOLES = { 22: 22.5 / 25.4, 30: 30.5 / 25.4 };
const TYPE_NAMES = { nameplate: 'Panel tag / nameplate', pipe: 'Pipe tag', valve: 'Valve tag', ring: 'Ring tag (push-button / light)' };

class ValidationError extends Error {}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const num = (v, lo, hi, name) => {
  const n = typeof v === 'number' ? v : parseFloat(v);
  if (!Number.isFinite(n) || n < lo || n > hi) throw new ValidationError(`${name} must be between ${lo} and ${hi}.`);
  return n;
};
const oneOf = (v, list, name) => {
  if (!list.includes(v)) throw new ValidationError(`${name} has an invalid value.`);
  return v;
};

/** Whitelist and bound every field of a browser-supplied design. Never trusts client colours, prices or SVG. */
function sanitizeDesign(raw, limits = DEFAULT_LIMITS) {
  if (!raw || typeof raw !== 'object') throw new ValidationError('Invalid design.');
  const d = {};
  d.type = oneOf(raw.type, ['nameplate', 'pipe', 'valve', 'ring'], 'type');
  d.font = oneOf(raw.font, Object.keys(fonts.FONTS), 'font');
  d.caps = !!raw.caps;
  d.align = oneOf(raw.align || 'center', ['left', 'center', 'right'], 'align');
  d.sizeBy = oneOf(raw.sizeBy || 'plate', ['plate', 'letter'], 'sizeBy');
  d.letterH = num(raw.letterH ?? 0.25, 0.0625, 4, 'Letter height');
  d.w = num(raw.w ?? 3, 0.5, limits.maxPlateIn, 'Plate width');
  d.h = num(raw.h ?? 1, 0.5, limits.maxPlateIn, 'Plate height');
  d.combo = oneOf(raw.combo, Object.keys(COMBOS), 'colour');
  [d.bg, d.fg] = COMBOS[d.combo];
  d.arrow = d.type === 'pipe' ? oneOf(raw.arrow || 'none', ['none', 'left', 'right', 'both'], 'arrow') : 'none';
  d.thick = oneOf(Number(raw.thick), [0.0625, 0.125], 'thickness');
  d.holes = d.type === 'ring' ? 0 : oneOf(Number(raw.holes), [0, 2, 4], 'holes');
  d.holeDia = num(raw.holeDia ?? 0.1875, 0.0625, 0.5, 'Hole diameter');
  d.inset = num(raw.inset ?? 0.25, 0.0625, 1, 'Hole inset');
  d.bevel = !!raw.bevel;
  d.adhesive = !!raw.adhesive;
  d.radius = oneOf(Number(raw.radius || 0), [0, 0.0625, 0.125, 0.25], 'corner radius');
  d.shape = oneOf(raw.shape || 'round', ['round', 'square', 'octagon'], 'shape');
  d.dia = num(raw.dia ?? 1.5, 0.75, 6, 'Valve size');
  d.ringShape = oneOf(raw.ringShape || 'round', ['round', 'rect'], 'ring tag shape');
  d.button = oneOf(Number(raw.button || 22), [22, 30], 'button size');
  d.ringDia = num(raw.ringDia ?? 2, 1.25, 6, 'Ring tag diameter');
  d.rTop = clean(raw.rTop, 30); d.rBot = clean(raw.rBot, 30);
  d.vTop = clean(raw.vTop, 30); d.vBot = clean(raw.vBot, 30); d.vNum = clean(raw.vNum, 40);
  d.qty = Math.round(num(raw.qty ?? 1, 1, 10000, 'Quantity'));
  d.ref = clean(raw.ref, 60);
  if (d.type === 'valve') {
    if (!d.vNum && !d.vTop && !d.vBot) throw new ValidationError('Valve tag needs a number or text.');
    d.lines = [];
  } else if (d.type === 'ring') {
    if (!d.rTop && !d.rBot) throw new ValidationError('Ring tag needs some text.');
    if (d.ringShape === 'rect' && (d.w < RING_HOLES[d.button] + 0.25 || d.h < RING_HOLES[d.button] + 0.5)) throw new ValidationError('Ring tag is too small for the button hole.');
    if (d.ringShape === 'round' && d.ringDia < RING_HOLES[d.button] + 0.4) throw new ValidationError('Ring tag diameter is too small for the button hole.');
    d.lines = [];
  } else {
    if (!Array.isArray(raw.lines)) throw new ValidationError('Text lines are required.');
    d.lines = raw.lines.slice(0, 6).map((l) => ({
      text: clean(l && l.text, 60),
      scale: oneOf(Number(l && l.scale), [1, 1.5, 2], 'line size')
    }));
    if (!d.lines.some((l) => l.text)) throw new ValidationError('Enter some text.');
  }
  return d;
}

function activeLines(d) {
  const src = d.type === 'valve'
    ? [{ text: d.vTop, scale: 1 }, { text: d.vNum, scale: 2 }, { text: d.vBot, scale: 1 }]
    : d.type === 'ring' ? [{ text: d.rTop, scale: 1, pos: 'top' }, { text: d.rBot, scale: 1, pos: 'bot' }]
      : d.lines;
  return src.filter((l) => l.text && l.text.trim())
    .map((l) => ({ text: d.caps || d.type === 'valve' ? l.text.toUpperCase() : l.text, scale: l.scale, pos: l.pos }));
}

const GAP = 0.4;
function ringLayout(d, m) {
  const hd = RING_HOLES[d.button], hr = hd / 2, g = 0.06;
  let ls = activeLines(d);
  const placeholder = !ls.length;
  if (placeholder) ls = [{ text: 'START', scale: 1, pos: 'top' }];
  const round = d.ringShape === 'round';
  const W = round ? d.ringDia : d.w, H = round ? d.ringDia : d.h;
  const cx = W / 2, cy = H / 2;
  const kWs = ls.map((l) => m.width(l.text) / m.cap);
  const kW = Math.max(...kWs);
  let C;
  if (round) {
    const R = W / 2, mg = Math.max(0.05, 0.05 * W);
    const ok = (c) => hr + g + c <= R - mg && kW * c / 2 <= Math.sqrt(Math.max(0, (R - mg) ** 2 - (hr + g + c) ** 2));
    let lo = 0, hi = R;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (ok(mid)) lo = mid; else hi = mid; }
    C = lo;
  } else {
    const mx = Math.max(0.0625, 0.06 * W), my = Math.max(0.0625, 0.06 * H);
    C = Math.max(0, Math.min((W - 2 * mx) / kW, H / 2 - hr - g - my));
  }
  const lines = ls.map((l) => ({ text: l.text, fs: C / m.cap, y: l.pos === 'bot' ? cy + hr + g + C : cy - hr - g }));
  return { W, H, C, lines, x: cx, anchor: 'middle', font: fonts.FONTS[d.font], arrow: 'none', arrowLen: 0, holeX: 0, placeholder, mx: 0, fits: C > 0, ring: { cx, cy, r: hr } };
}

function layout(d) {
  const m = fonts.metrics(d.font);
  if (d.type === 'ring') return ringLayout(d, m);
  let ls = activeLines(d);
  const placeholder = !ls.length;
  if (placeholder) ls = [{ text: 'YOUR TEXT', scale: 1 }];
  const n = ls.length;
  const kH = ls.reduce((s, l) => s + l.scale, 0) + (n - 1) * GAP;
  const kW = Math.max(...ls.map((l) => l.scale * m.width(l.text))) / m.cap;
  const isValve = d.type === 'valve';
  const holeX = !isValve && d.holes > 0 ? d.inset + d.holeDia / 2 + 0.06 : 0;
  const arrow = d.type === 'pipe' ? d.arrow : 'none';
  const hasL = arrow === 'left' || arrow === 'both', hasR = arrow === 'right' || arrow === 'both';
  let W, H, C, mx, my, arrowLen = 0, resL, resR, top, availW, availH;

  if (isValve) {
    W = H = d.dia;
    const k = { round: 0.62, octagon: 0.7, square: 0.86 }[d.shape] || 0.7;
    const holeZone = d.holes > 0 ? d.inset + d.holeDia / 2 + 0.05 : 0;
    availW = k * W;
    top = Math.max(holeZone, (H - k * H) / 2);
    availH = H - (H - k * H) / 2 - top;
    C = Math.max(0.01, Math.min(availW / kW, availH / kH));
    resL = (W - availW) / 2; resR = resL;
  } else if (d.sizeBy === 'letter') {
    C = d.letterH;
    mx = Math.max(0.0625, 0.4 * C); my = Math.max(0.0625, 0.3 * C);
    arrowLen = arrow !== 'none' ? 2.2 * C : 0;
    resL = Math.max(mx, holeX) + (hasL ? arrowLen + 0.1 : 0);
    resR = Math.max(mx, holeX) + (hasR ? arrowLen + 0.1 : 0);
    W = Math.max(0.5, Math.ceil((kW * C + resL + resR) * 16) / 16);
    H = Math.max(0.5, Math.ceil((kH * C + 2 * my) * 16) / 16);
    availW = W - resL - resR; availH = H - 2 * my; top = my;
  } else {
    W = d.w; H = d.h;
    mx = Math.max(0.0625, 0.06 * W); my = Math.max(0.0625, 0.1 * H);
    arrowLen = arrow !== 'none' ? Math.min(0.9 * H, 0.3 * W) : 0;
    resL = Math.max(mx, holeX) + (hasL ? arrowLen + 0.1 : 0);
    resR = Math.max(mx, holeX) + (hasR ? arrowLen + 0.1 : 0);
    availW = W - resL - resR; availH = H - 2 * my; top = my;
    C = Math.max(0.01, Math.min(availW / kW, availH / kH));
  }
  const blockH = kH * C;
  let y = top + (availH - blockH) / 2;
  const out = ls.map((l) => {
    const cap = l.scale * C;
    const o = { text: l.text, fs: cap / m.cap, y: y + cap };
    y += cap + GAP * C;
    return o;
  });
  const x = d.align === 'left' ? resL : d.align === 'right' ? W - resR : resL + availW / 2;
  const anchor = d.align === 'left' ? 'start' : d.align === 'right' ? 'end' : 'middle';
  return { W, H, C, lines: out, x, anchor, font: fonts.FONTS[d.font], arrow, arrowLen, holeX, placeholder, mx: mx || 0, fits: kW * C <= availW + 1e-6 };
}

/** Returns '' if the design can be produced, otherwise a customer-readable reason. */
function fitProblem(d, L, limits = DEFAULT_LIMITS) {
  if (L.C < limits.minLetterIn) return `Letters would be ${L.C.toFixed(3)}" high, below the ${limits.minLetterIn}" minimum. Increase the plate size or shorten the text.`;
  if (!L.fits) return 'Text does not fit the plate.';
  if (d.holes > 0 && d.type !== 'valve' && (d.inset * 2 + d.holeDia > L.W || (d.holes === 4 && d.inset * 2 + d.holeDia > L.H))) return 'Screw holes do not fit this plate size.';
  if (L.W > limits.maxPlateIn || L.H > limits.maxPlateIn) return `Maximum plate size is ${limits.maxPlateIn}".`;
  return '';
}

function arrowPoints(xb, aL, cy, H, dir) {
  const hl = 0.45 * aL, hh = 0.3 * H, st = 0.08 * H;
  const p = [[0, -st], [aL - hl, -st], [aL - hl, -hh], [aL, 0], [aL - hl, hh], [aL - hl, st], [0, st]];
  return p.map(([px, py]) => `${(dir === 'right' ? xb + px : xb + aL - px).toFixed(4)},${(cy + py).toFixed(4)}`).join(' ');
}

/** opts.pt: emit width/height in points (for PDF) instead of inches. */
function plateSVG(d, L, opts = {}) {
  const { W, H } = L, bg = d.bg, fg = d.fg, stroke = 'rgba(0,0,0,.4)';
  let shape, inner = '';
  if (d.type === 'valve' && d.shape === 'round') {
    shape = `<circle cx="${W / 2}" cy="${H / 2}" r="${W / 2 - 0.006}" fill="${bg}" stroke="${stroke}" stroke-width="0.012"/>`;
    if (d.bevel) inner = `<circle cx="${W / 2}" cy="${H / 2}" r="${W / 2 - 0.05}" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="0.012"/>`;
  } else if (d.type === 'valve' && d.shape === 'octagon') {
    const s = W / (1 + Math.SQRT2), c = (W - s) / 2;
    const pts = [[c, 0], [W - c, 0], [W, c], [W, H - c], [W - c, H], [c, H], [0, H - c], [0, c]].map((p) => p.join(',')).join(' ');
    shape = `<polygon points="${pts}" fill="${bg}" stroke="${stroke}" stroke-width="0.012"/>`;
  } else if (d.type === 'ring' && d.ringShape === 'round') {
    shape = `<circle cx="${W / 2}" cy="${H / 2}" r="${W / 2 - 0.006}" fill="${bg}" stroke="${stroke}" stroke-width="0.012"/>`;
    if (d.bevel) inner = `<circle cx="${W / 2}" cy="${H / 2}" r="${W / 2 - 0.05}" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="0.012"/>`;
  } else {
    const r = d.type === 'valve' ? 0 : d.radius;
    shape = `<rect x="0.006" y="0.006" width="${W - 0.012}" height="${H - 0.012}" rx="${r}" fill="${bg}" stroke="${stroke}" stroke-width="0.012"/>`;
    if (d.bevel) inner = `<rect x="0.045" y="0.045" width="${W - 0.09}" height="${H - 0.09}" rx="${Math.max(0, r - 0.04)}" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="0.012"/>`;
  }
  let holes = '';
  if (d.holes > 0) {
    const hc = [];
    if (d.type === 'valve') hc.push([W / 2, d.inset]);
    else if (d.holes === 2) hc.push([d.inset, H / 2], [W - d.inset, H / 2]);
    else hc.push([d.inset, d.inset], [W - d.inset, d.inset], [d.inset, H - d.inset], [W - d.inset, H - d.inset]);
    holes = hc.map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="${d.holeDia / 2}" fill="#dfe3e8" stroke="rgba(0,0,0,.5)" stroke-width="0.01"/>`).join('');
  }
  if (L.ring) holes += `<circle cx="${L.ring.cx}" cy="${L.ring.cy}" r="${L.ring.r}" fill="#dfe3e8" stroke="rgba(0,0,0,.5)" stroke-width="0.01"/>`;
  const txt = L.lines.map((l) =>
    `<text x="${L.x.toFixed(4)}" y="${l.y.toFixed(4)}" font-family="${esc(L.font.fam)}, sans-serif" font-weight="${L.font.w}" font-size="${l.fs.toFixed(4)}" text-anchor="${L.anchor}" fill="${fg}">${esc(l.text)}</text>`
  ).join('');
  let arr = '';
  if (L.arrow !== 'none') {
    const cy = H / 2, edge = Math.max(L.mx, L.holeX);
    if (L.arrow === 'right' || L.arrow === 'both') arr += `<polygon points="${arrowPoints(W - edge - L.arrowLen, L.arrowLen, cy, H, 'right')}" fill="${fg}"/>`;
    if (L.arrow === 'left' || L.arrow === 'both') arr += `<polygon points="${arrowPoints(edge, L.arrowLen, cy, H, 'left')}" fill="${fg}"/>`;
  }
  const wa = opts.pt ? W * 72 : `${W}in`, ha = opts.pt ? H * 72 : `${H}in`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${wa}" height="${ha}">${shape}${inner}${txt}${arr}${holes}</svg>`;
}

const round2 = (n) => Math.round(n * 100) / 100;
const fmtRate = (n) => '$' + n.toFixed(2);
/** Plain-language price rates, built from pricing.json so text never disagrees with the numbers. */
function displayRates() {
  const e = PRICING.engravedPerSqIn;
  return { thin: e['0.0625'], thick: e['0.125'], adhesive: PRICING.adhesivePerSqIn,
    text: `${fmtRate(e['0.0625'])}/sq in for 1/16" and ${fmtRate(e['0.125'])}/sq in for 1/8" engraved laminate, plus ${fmtRate(PRICING.adhesivePerSqIn)}/sq in for adhesive backing` };
}

/** Area is the bounding rectangle of the tag (material used). Holes, radius corners and bevel are free. */
function priceItem(d, L) {
  const area = L.W * L.H;
  const engraved = PRICING.engravedPerSqIn[String(d.thick)];
  const rate = engraved + (d.adhesive ? PRICING.adhesivePerSqIn : 0);
  const unit = round2(Math.max(PRICING.minPerTag || 0, area * rate));
  return { unit, line: round2(unit * d.qty), areaSqIn: round2(area), ratePerSqIn: rate };
}

/** Sanitise + lay out + price a list of raw designs. Per-item errors are returned, not thrown. */
function evaluate(rawItems, limits = DEFAULT_LIMITS) {
  const items = rawItems.map((raw) => {
    try {
      const design = sanitizeDesign(raw, limits);
      const L = layout(design);
      const problem = fitProblem(design, L, limits);
      if (problem) return { ok: false, error: problem };
      return { ok: true, design, L, ...priceItem(design, L) };
    } catch (e) {
      if (e instanceof ValidationError) return { ok: false, error: e.message };
      throw e;
    }
  });
  const subtotal = round2(items.reduce((s, i) => s + (i.ok ? i.line : 0), 0) + (items.some((i) => i.ok) ? PRICING.jobSetup : 0));
  return { items, subtotal };
}

module.exports = { ValidationError, COMBOS, RING_HOLES, TYPE_NAMES, displayRates, sanitizeDesign, activeLines, layout, fitProblem, plateSVG, priceItem, evaluate, esc, round2 };
