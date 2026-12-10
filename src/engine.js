'use strict';
/*
 * Server design engine: input checks, pricing and evaluation. Layout and SVG drawing live in
 * public/geometry.js, which the browser preview loads too, so there is one copy of that code.
 */
const fonts = require('./fonts');
const PRICING = require('./pricing.json');
const { limits: DEFAULT_LIMITS } = require('./config');
const geo = require('../public/geometry.js');
const { COMBOS, RING_BUTTONS, RING_ROUND_MM, TYPE_NAMES, esc, activeLines } = geo;

class ValidationError extends Error {}

/** The only material offered: 1.3 mm two-ply ABS engraving stock. */
const STOCK = { mm: 1.3, in: 1.3 / 25.4, label: '1.3 mm (0.051")', name: '1.3 mm (0.051") two-ply ABS' };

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
const UPLOAD_ID = /^[0-9a-f]{32}$/;
const LOGO_KINDS = ['image', 'vector', 'pdf'];
/** Checks an uploaded-file reference. ctx.upload(id) (optional) confirms the file really exists. */
function cleanUpload(f, purpose, ctx, label) {
  if (!f || typeof f !== 'object' || !f.id) return null;
  if (!UPLOAD_ID.test(String(f.id))) throw new ValidationError(`${label} reference is invalid.`);
  const row = ctx && ctx.upload ? ctx.upload(f.id) : null;
  if (ctx && ctx.upload && (!row || row.purpose !== purpose)) throw new ValidationError(`${label} file was not found. Please add it again.`);
  const out = { id: String(f.id), name: clean(row ? row.name : f.name, 120) || 'file' };
  if (purpose === 'logo') {
    out.kind = LOGO_KINDS.includes(f.kind) ? f.kind : 'image';
    if (row) out.kind = { png: 'image', jpg: 'image', webp: 'image', svg: 'vector', pdf: 'pdf' }[row.ext] || out.kind;
    const a = parseFloat(f.aspect);
    out.aspect = Number.isFinite(a) ? Math.min(20, Math.max(0.05, a)) : 2;
  }
  return out;
}

function sanitizeDesign(raw, limits = DEFAULT_LIMITS, ctx = null) {
  if (!raw || typeof raw !== 'object') throw new ValidationError('Invalid design.');
  const d = {};
  d.type = oneOf(raw.type, ['nameplate', 'pipe', 'valve', 'ring'], 'type');
  d.font = oneOf(raw.font, Object.keys(fonts.FONTS), 'font');
  d.caps = !!raw.caps;
  d.boldAll = raw.boldAll === undefined ? true : !!raw.boldAll;   // valve / ring tags
  d.align = oneOf(raw.align || 'center', ['left', 'center', 'right'], 'align');
  d.sizeBy = oneOf(raw.sizeBy || 'plate', ['plate', 'letter'], 'sizeBy');
  d.letterH = num(raw.letterH ?? 0.25, 0.0625, 4, 'Letter height');
  d.w = num(raw.w ?? 3, 0.5, limits.maxPlateIn, 'Plate width');
  d.h = num(raw.h ?? 1, 0.5, limits.maxPlateIn, 'Plate height');
  d.combo = oneOf(raw.combo, Object.keys(COMBOS), 'colour');
  [d.bg, d.fg] = COMBOS[d.combo];
  d.arrow = d.type === 'pipe' ? oneOf(raw.arrow || 'none', ['none', 'left', 'right', 'both'], 'arrow') : 'none';
  d.thick = STOCK.in;   // one stock only; older saved designs with 1/16" or 1/8" are moved to it
  // Mounting: none, screw holes, or tie-wrap slots (ring tags mount on the button itself).
  const legacyMount = Number(raw.holes) > 0 ? 'holes' : 'none';
  d.mount = d.type === 'ring' ? 'none' : oneOf(raw.mount || legacyMount, ['none', 'holes', 'rivets', 'tie'], 'mounting');
  const roundHoles = d.mount === 'holes' || d.mount === 'rivets';
  d.holes = !roundHoles ? 0 : d.type === 'valve' ? 1 : oneOf(Number(raw.holes), [2, 4], 'holes');
  d.rivet = d.mount === 'rivets' ? oneOf(String(Number(raw.rivet || 0.125)), Object.keys(geo.RIVETS), 'rivet size') : '0.125';
  d.holeDia = num(raw.holeDia ?? 0.1875, 0.0625, 0.5, 'Hole diameter');
  d.inset = num(raw.inset ?? 0.25, 0.0625, 1, 'Hole inset');
  d.tieW = num(raw.tieW ?? 0.19, 0.07, 0.6, 'Tie-wrap width');
  d.tieT = num(raw.tieT ?? 0.05, 0.02, 0.2, 'Tie-wrap thickness');
  d.tieX = num(raw.tieX || 0, 0, 24, 'Slot distance from the side edges');      // 0 = automatic
  d.tieY = num(raw.tieY || 0, 0, 24, 'Slot distance from the top/bottom edges');
  d.adhesive = !!raw.adhesive;
  d.radius = oneOf(Number(raw.radius || 0), [0, 0.0625, 0.125, 0.25], 'corner radius');
  d.shape = oneOf(raw.shape || 'round', ['round', 'square', 'octagon'], 'shape');
  d.dia = num(raw.dia ?? 1.5, 0.75, 6, 'Valve size');
  d.ringShape = oneOf(raw.ringShape || 'round', ['round', 'rect'], 'ring tag shape');
  d.button = oneOf(Number(raw.button || 22), [22, 30], 'button size');
  d.ringMM = oneOf(Number(raw.ringMM || 60), RING_ROUND_MM, 'ring tag size');
  d.keyed = !!raw.keyed;
  d.rTop = clean(raw.rTop, 30); d.rBot = clean(raw.rBot, 30);
  d.vTop = clean(raw.vTop, 30); d.vBot = clean(raw.vBot, 30); d.vNum = clean(raw.vNum, 40);
  d.qty = Math.round(num(raw.qty ?? 1, 1, 10000, 'Quantity'));
  d.ref = clean(raw.ref, 60);
  // Pipe labels: nominal pipe size + insulation, and the minimum label size suggested from ASME A13.1.
  d.pipeNPS = d.type === 'pipe' && geo.PIPE_NPS.some((r) => r[0] === raw.pipeNPS) ? raw.pipeNPS : '';
  d.insul = d.pipeNPS ? num(raw.insul ?? 0, 0, 12, 'Insulation thickness') : 0;
  d.minW = d.sizeBy === 'letter' ? num(raw.minW ?? 0, 0, limits.maxPlateIn, 'Minimum length') : 0;
  d.minH = d.sizeBy === 'letter' ? num(raw.minH ?? 0, 0, limits.maxPlateIn, 'Minimum height') : 0;
  d.logo = d.type === 'nameplate' || d.type === 'pipe' ? cleanUpload(raw.logo, 'logo', ctx, 'Logo') : null;
  d.logoPos = oneOf(raw.logoPos || 'above', ['above', 'below'], 'logo placement');
  d.logoSize = oneOf(raw.logoSize || 'm', ['s', 'm', 'l'], 'logo size');
  d.refPhoto = cleanUpload(raw.refPhoto, 'ref', ctx, 'Reference photo');
  if (d.type === 'valve') {
    if (!d.vNum && !d.vTop && !d.vBot) throw new ValidationError('Valve tag needs a number or text.');
    d.lines = [];
  } else if (d.type === 'ring') {
    if (!d.rTop && !d.rBot) throw new ValidationError('Ring tag needs some text.');
    d.lines = [];
  } else {
    if (!Array.isArray(raw.lines)) throw new ValidationError('Text lines are required.');
    d.lines = raw.lines.slice(0, 6).map((l) => ({
      text: clean(l && l.text, 60),
      scale: oneOf(Number(l && l.scale), [1, 1.5, 2], 'line size'),
      b: !!(l && l.b), i: !!(l && l.i), u: !!(l && l.u), inv: !!(l && l.inv)
    }));
    if (!d.lines.some((l) => l.text)) throw new ValidationError('Enter some text.');
  }
  return d;
}

const layout = (d) => geo.layout(d, fonts.metrics(d.font), fonts.FONTS[d.font], () => {
  const k = fonts.boldKey(d.font);
  return k ? { m: fonts.metrics(k), font: fonts.FONTS[k] } : null;
});
const fitProblem = (d, L, limits = DEFAULT_LIMITS) => geo.fitProblem(d, L, limits);
const plateSVG = (d, L, opts) => geo.plateSVG(d, L, opts);

const round2 = (n) => Math.round(n * 100) / 100;
const fmtRate = (n) => '$' + n.toFixed(2);
/** Plain-language price rates, built from pricing.json so text never disagrees with the numbers. */
function displayRates() {
  const e = PRICING.engravedPerSqIn;
  return { engraved: e, adhesive: PRICING.adhesivePerSqIn,
    text: `${fmtRate(e)}/sq in for engraved ${STOCK.mm} mm two-ply ABS, plus ${fmtRate(PRICING.adhesivePerSqIn)}/sq in for adhesive backing` };
}

/** Area is the bounding rectangle of the tag (material used). Holes, tie-wrap slots and radius corners are free. */
function priceItem(d, L) {
  const area = L.W * L.H;
  const engraved = PRICING.engravedPerSqIn;
  const rate = engraved + (d.adhesive ? PRICING.adhesivePerSqIn : 0);
  const unit = round2(Math.max(PRICING.minPerTag || 0, area * rate));
  return { unit, line: round2(unit * d.qty), areaSqIn: round2(area), ratePerSqIn: rate };
}

/** Sanitise + lay out + price a list of raw designs. Per-item errors are returned, not thrown. */
function evaluate(rawItems, limits = DEFAULT_LIMITS, ctx = null) {
  const items = rawItems.map((raw) => {
    try {
      const design = sanitizeDesign(raw, limits, ctx);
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

module.exports = { ValidationError, STOCK, COMBOS, RING_BUTTONS, TYPE_NAMES, geo, displayRates, sanitizeDesign, activeLines, layout, fitProblem, plateSVG, priceItem, evaluate, esc, round2 };
