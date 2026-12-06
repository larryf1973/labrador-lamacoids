
/* ===================================================================
   CONFIG — edit these for your business
   =================================================================== */
const CONFIG = {
  brand: 'Labrador Lamacoids',                  // replaced at start-up from /api/config (BRAND_NAME on the server)
  currency: 'CAD',
  apiBase: '/api',                              // pricing + quotes are handled by the Node server
  endpoint: '/api/quotes',
  pickupAddress: '',                            // from /api/config (PICKUP_TEXT)
  maxPlateIn: 24,
  minLetterIn: 0.1,                             // from /api/config
  maxItems: 500,
  storageKey: 'labrador-lamacoids-v2'
};

/* Pricing lives on the server (src/pricing.json) and is never sent to the browser. */

/* Stock laminate pairs: face colour / engraved (core) colour. Must match COMBOS in src/engine.js. */
const COMBOS = [
  ['White / Black', '#f5f5f2', '#111111'], ['Black / White', '#141414', '#f5f5f2'],
  ['Red / White', '#c8102e', '#ffffff'], ['White / Red', '#f5f5f2', '#c8102e'],
  ['Yellow / Black', '#f2c500', '#111111'], ['Blue / White', '#0057b8', '#ffffff'],
  ['White / Blue', '#f5f5f2', '#0057b8'], ['Green / White', '#00843d', '#ffffff'],
  ['Orange / Black', '#ee7203', '#111111'], ['Grey / Black', '#b9bec5', '#111111']
];
/* Pipe contents classes -> stock colour. Reference only; confirm against the standard your site uses. */
const PIPE_CLASSES = [
  ['Choose a class (optional)', null],
  ['Fire-quenching fluids (red)', 'Red / White'],
  ['Dangerous materials (yellow)', 'Yellow / Black'],
  ['Safe materials (green)', 'Green / White'],
  ['Protective materials (blue)', 'Blue / White']
];
const RING_HOLES = { 22: 22.5 / 25.4, 30: 30.5 / 25.4 };
const KIND = { nameplate: 'Panel tag', pipe: 'Pipe tag', valve: 'Valve tag', ring: 'Ring tag' };
/* Engraving fonts. Your CNC/laser software must have the same font, or proofs will not match. */
const FONTS = {
  'Arimo': { fam: 'Arimo', w: 400 }, 'Arimo Bold': { fam: 'Arimo', w: 700 },
  'Roboto': { fam: 'Roboto', w: 400 }, 'Roboto Bold': { fam: 'Roboto', w: 700 },
  'Montserrat Bold': { fam: 'Montserrat', w: 700 },
  'Oswald (condensed)': { fam: 'Oswald', w: 400 }, 'Oswald Bold (condensed)': { fam: 'Oswald', w: 700 },
  'Tinos (serif)': { fam: 'Tinos', w: 400 }, 'Tinos Bold (serif)': { fam: 'Tinos', w: 700 },
  'Cousine (mono)': { fam: 'Cousine', w: 400 },
  'Saira Stencil One': { fam: 'Saira Stencil One', w: 400 }, 'Allerta Stencil': { fam: 'Allerta Stencil', w: 400 }
};
const PRESETS = [
  ['1/2" × 2" — breaker tag', 2, 0.5], ['1" × 3" — standard tag', 3, 1], ['1" × 4"', 4, 1],
  ['2" × 4" — panel label', 4, 2], ['2" × 8"', 8, 2], ['3" × 5" — nameplate', 5, 3], ['4" × 6" — large plate', 6, 4]
];
const PROVINCES = ['','AB','BC','MB','NB','NL','NS','NT','NU','ON','PE','QC','SK','YT'];

/* ===================================================================
   STATE
   =================================================================== */
const DEFAULT = {
  type: 'nameplate', lines: [{ text: 'MAIN PANEL', scale: 1 }], font: 'Arimo Bold', caps: true, align: 'center',
  sizeBy: 'plate', letterH: 0.25, w: 3, h: 1, combo: 'White / Black', bg: '#f5f5f2', fg: '#111111',
  pipeClass: PIPE_CLASSES[0][0], arrow: 'none',
  ringShape: 'round', button: 22, ringDia: 2, rTop: 'START', rBot: '',
  thick: 0.0625, holes: 2, holeDia: 0.1875, inset: 0.25, bevel: false, adhesive: false, radius: 0,
  shape: 'round', dia: 1.5, vTop: '', vBot: '', vPrefix: 'V-', vStart: 101, vCount: 1, vDigits: 3, vNum: '',
  qty: 1, ref: ''
};
let state = clone(DEFAULT);
let items = [];
let editId = null;

const $ = (id) => document.getElementById(id);
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function money(n) { if (!Number.isFinite(n)) return '\u2014'; return new Intl.NumberFormat('en-CA', { style: 'currency', currency: CONFIG.currency }).format(n); }
function frac(x) {                       // inches → "2 1/2" style, nearest 1/16
  const s = Math.round(x * 16), whole = Math.floor(s / 16), r = s % 16;
  if (!r) return String(whole);
  let n = r, d = 16; while (n % 2 === 0) { n /= 2; d /= 2; }
  return (whole ? whole + ' ' : '') + n + '/' + d;
}
function uid() { return Math.random().toString(36).slice(2, 10); }

/* ===================================================================
   LAYOUT ENGINE  (all dimensions in inches)
   =================================================================== */
const mctx = document.createElement('canvas').getContext('2d');
function fontMetrics(f) {
  const css = `${f.w} 100px "${f.fam}", sans-serif`;
  mctx.font = css;
  const cap = (mctx.measureText('H').actualBoundingBoxAscent || 72) / 100;
  return { cap, width: (t) => { mctx.font = css; return mctx.measureText(t).width / 100; } };
}
function activeLines(d) {
  let ls;
  if (d.type === 'valve') ls = [{ text: d.vTop, scale: 1 }, { text: d.vNum || (d.vPrefix + d.vStart), scale: 2 }, { text: d.vBot, scale: 1 }];
  else if (d.type === 'ring') ls = [{ text: d.rTop, scale: 1, pos: 'top' }, { text: d.rBot, scale: 1, pos: 'bot' }];
  else ls = d.lines;
  ls = ls.filter((l) => l.text && l.text.trim()).map((l) => ({ text: d.caps || d.type === 'valve' ? l.text.toUpperCase() : l.text, scale: l.scale, pos: l.pos }));
  return ls;
}
const GAP = 0.4;
/* Keep in step with ringLayout() in src/engine.js. */
function ringLayout(d, f, m) {
  const hr = RING_HOLES[d.button] / 2, g = 0.06;
  let ls = activeLines(d);
  const placeholder = !ls.length;
  if (placeholder) ls = [{ text: 'START', scale: 1, pos: 'top' }];
  const round = d.ringShape === 'round';
  const W = round ? d.ringDia : d.w, H = round ? d.ringDia : d.h, cx = W / 2, cy = H / 2;
  const kW = Math.max(...ls.map((l) => m.width(l.text) / m.cap));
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
  return { W, H, C, lines, x: cx, anchor: 'middle', font: f, arrow: 'none', arrowLen: 0, holeX: 0, placeholder, mx: 0, fits: C > 0, ring: { cx, cy, r: hr } };
}
function layout(d) {
  const f = FONTS[d.font] || FONTS['Arimo Bold'];
  const m = fontMetrics(f);
  if (d.type === 'ring') return ringLayout(d, f, m);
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
  return { W, H, C, lines: out, x, anchor, font: f, arrow, arrowLen, holeX, placeholder, mx: mx || 0, fits: kW * C <= availW + 1e-6 };
}

/* ===================================================================
   SVG RENDER
   =================================================================== */
function arrowPoints(xb, aL, cy, H, dir) {
  const hl = 0.45 * aL, hh = 0.3 * H, st = 0.08 * H;
  const p = [[0, -st], [aL - hl, -st], [aL - hl, -hh], [aL, 0], [aL - hl, hh], [aL - hl, st], [0, st]];
  return p.map(([px, py]) => `${(dir === 'right' ? xb + px : xb + aL - px).toFixed(4)},${(cy + py).toFixed(4)}`).join(' ');
}
function plateSVG(d, L) {
  const { W, H } = L;
  const bg = d.bg, fg = d.fg;
  const stroke = 'rgba(0,0,0,.4)';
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
  if (d.holes > 0 && d.type !== 'ring') {
    const hc = [];
    if (d.type === 'valve') hc.push([W / 2, d.inset]);
    else if (d.holes === 2) hc.push([d.inset, H / 2], [W - d.inset, H / 2]);
    else hc.push([d.inset, d.inset], [W - d.inset, d.inset], [d.inset, H - d.inset], [W - d.inset, H - d.inset]);
    holes = hc.map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="${d.holeDia / 2}" fill="#dfe3e8" stroke="rgba(0,0,0,.5)" stroke-width="0.01"/>`).join('');
  }
  if (L.ring) holes += `<circle cx="${L.ring.cx}" cy="${L.ring.cy}" r="${L.ring.r}" fill="#dfe3e8" stroke="rgba(0,0,0,.5)" stroke-width="0.01"/>`;
  const txt = L.lines.map((l) =>
    `<text x="${L.x.toFixed(4)}" y="${l.y.toFixed(4)}" font-family="${esc(L.font.fam)}, sans-serif" font-weight="${L.font.w}" font-size="${l.fs.toFixed(4)}" text-anchor="${L.anchor}" fill="${fg}" opacity="${L.placeholder ? 0.35 : 1}">${esc(l.text)}</text>`
  ).join('');
  let arr = '';
  if (L.arrow !== 'none') {
    const cy = H / 2, edge = Math.max(L.mx, L.holeX);
    if (L.arrow === 'right' || L.arrow === 'both') arr += `<polygon points="${arrowPoints(W - edge - L.arrowLen, L.arrowLen, cy, H, 'right')}" fill="${fg}"/>`;
    if (L.arrow === 'left' || L.arrow === 'both') arr += `<polygon points="${arrowPoints(edge, L.arrowLen, cy, H, 'left')}" fill="${fg}"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}in" height="${H}in">${shape}${inner}${txt}${arr}${holes}</svg>`;
}

/* ===================================================================
   PRICING (estimate)
   =================================================================== */
const SERVER = !!CONFIG.apiBase;
const est = {};              // item id -> {unit, line}
let serverSubtotal = 0, listSig = '', previewUnit = NaN, previewTimer = null;
async function apiPost(path, body) {
  const r = await fetch(CONFIG.apiBase + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
async function refreshListEstimates() {
  const sig = JSON.stringify(items.map((i) => [i.id, i.d]));
  if (sig === listSig) return;
  listSig = sig;
  try {
    const r = await apiPost('/estimate', { items: items.map((i) => i.d) });
    if (listSig !== sig) return;                         // list changed while waiting
    r.items.forEach((x, k) => { if (items[k]) est[items[k].id] = x.ok ? x : { unit: NaN, line: 0 }; });
    serverSubtotal = r.subtotal;
    renderList(true);
  } catch (e) { listSig = ''; }
}
function schedulePreviewEstimate(d) {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(async () => {
    let area = NaN;
    try { const r = await apiPost('/estimate', { items: [d] }); const x = r.items[0]; previewUnit = x.ok ? x.unit : NaN; if (x.ok) area = x.areaSqIn; }
    catch (e) { previewUnit = NaN; }
    $('stUnit').textContent = money(previewUnit);
    $('stArea').textContent = Number.isFinite(area) ? area.toFixed(2) + ' sq in' : '\u2014';
  }, 300);
}
function lineTotal(it) { return est[it.id] ? est[it.id].line : 0; }
function unitAfterBreak(it) { return est[it.id] ? est[it.id].unit : NaN; }

/* ===================================================================
   FORM <-> STATE
   =================================================================== */
function buildSelects() {
  const fontOpts = Object.keys(FONTS).map((k) => `<option>${esc(k)}</option>`).join('');
  $('font').innerHTML = fontOpts; $('font2').innerHTML = fontOpts; $('font3').innerHTML = fontOpts;
  $('combo').innerHTML = COMBOS.map((c) => `<option>${esc(c[0])}</option>`).join('');
  $('pipeClass').innerHTML = PIPE_CLASSES.map((c) => `<option>${esc(c[0])}</option>`).join('');
  $('preset').innerHTML += PRESETS.map((p, i) => `<option value="${i}">${esc(p[0])}</option>`).join('');
  $('sProv').innerHTML = PROVINCES.map((p) => `<option>${p}</option>`).join('');
  applyConfig();
}
function applyConfig() {
  $('brandName').textContent = CONFIG.brand;
  document.title = CONFIG.brand + ' - design and quote';
  $('pickupInfo').textContent = CONFIG.pickupAddress;
}
async function loadConfig() {
  try {
    const r = await fetch(CONFIG.apiBase + '/config'); if (!r.ok) return;
    const c = await r.json();
    CONFIG.brand = c.brand || CONFIG.brand; CONFIG.pickupAddress = c.pickup || '';
    if (c.minLetterIn) CONFIG.minLetterIn = c.minLetterIn; if (c.maxPlateIn) CONFIG.maxPlateIn = c.maxPlateIn;
    if (c.rates) {
      const f = (n) => '$' + n.toFixed(2);
      $('rateText').textContent = c.rates.text;
      $('adhRate').textContent = `(+${f(c.rates.adhesive)}/sq in)`;
      $('thickSel').options[0].textContent = `1/16" (${f(c.rates.thin)}/sq in)`;
      $('thickSel').options[1].textContent = `1/8" (${f(c.rates.thick)}/sq in)`;
    }
    applyConfig();
  } catch (e) { /* keep defaults */ }
}
function syncForm() {
  document.querySelectorAll('[data-k]').forEach((el) => {
    const v = state[el.dataset.k];
    if (el.type === 'radio') el.checked = el.value === String(v);
    else if (el.type === 'checkbox') el.checked = !!v;
    else el.value = v;
  });
  renderLineRows();
  syncVisibility();
}
function syncVisibility() {
  document.querySelectorAll('.only').forEach((el) => el.classList.toggle('hide', !el.dataset.only.split(',').includes(state.type)));
  $('rowPlate').classList.toggle('hide', state.type === 'valve' || state.sizeBy !== 'plate');
  $('rowLetter').classList.toggle('hide', state.type === 'valve' || state.sizeBy !== 'letter');
  const ring = state.type === 'ring';
  $('rowRingRound').classList.toggle('hide', !ring || state.ringShape !== 'round');
  $('rowRingRect').classList.toggle('hide', !ring || state.ringShape !== 'rect');
  $('lblHoles').classList.toggle('hide', ring);
  $('rowHole').classList.toggle('hide', ring || state.holes === 0);
  $('lblCorners').classList.toggle('hide', state.type === 'valve' || (ring && state.ringShape === 'round'));
  $('btnAdd').textContent = editId ? 'Update item' : 'Add to list';
  $('btnCancelEdit').classList.toggle('hide', !editId);
  if (state.type === 'valve') {
    const n = Math.max(1, state.vCount | 0);
    $('valveRun').textContent = n > 1 ? `Creates ${n} tags: ${valveNum(0)} to ${valveNum(n - 1)}` : `Creates 1 tag: ${valveNum(0)}`;
  }
}
/* A rectangular ring tag inherits width/height from other tag types; grow it if it can't hold the button hole and text. */
function fixRingSize() {
  if (state.type !== 'ring' || state.ringShape !== 'rect') return false;
  const hd = RING_HOLES[state.button], minW = hd + 0.75, minH = hd + 1.25;
  if (state.w >= minW && state.h >= minH && state.w <= 4 && state.h <= 5) return false;
  state.w = state.button === 30 ? 2.25 : 2; state.h = state.button === 30 ? 3 : 2.5;
  return true;
}
function setCombo(name) { const c = COMBOS.find((x) => x[0] === name); if (c) { state.combo = c[0]; state.bg = c[1]; state.fg = c[2]; } }
function valveNum(i) { return state.vPrefix + String(Math.max(0, (state.vStart | 0) + i)).padStart(Math.max(1, state.vDigits | 0), '0'); }

function bindControls() {
  document.querySelectorAll('[data-k]').forEach((el) => {
    const ev = el.type === 'checkbox' || el.type === 'radio' || el.tagName === 'SELECT' ? 'change' : 'input';
    el.addEventListener(ev, () => {
      const k = el.dataset.k; let v;
      if (el.type === 'checkbox') v = el.checked;
      else if (el.dataset.num !== undefined) { v = parseFloat(el.value); if (Number.isNaN(v)) return; }
      else v = el.value;
      state[k] = v;
      if (k === 'font') { $('font').value = v; $('font2').value = v; $('font3').value = v; ensureFont(); }
      if (k === 'combo') { setCombo(v); syncForm(); }
      if (k === 'pipeClass') { const c = PIPE_CLASSES.find((x) => x[0] === v); if (c && c[1]) setCombo(c[1]); syncForm(); }
      if ((k === 'type' || k === 'ringShape' || k === 'button') && fixRingSize()) syncForm();
      if (k === 'w' || k === 'h') document.querySelectorAll(`[data-k="${k}"]`).forEach((o) => { if (o !== el) o.value = v; });
      if (k === 'type' || k === 'sizeBy' || k === 'holes' || k === 'ringShape') { if (k === 'type' && v === 'valve' && state.holes === 2) { state.holes = 2; } syncVisibility(); }
      if (k === 'vPrefix' || k === 'vStart' || k === 'vCount' || k === 'vDigits') syncVisibility();
      render();
    });
  });
  $('preset').addEventListener('change', () => {
    const p = PRESETS[$('preset').value]; if (!p) return;
    state.w = p[1]; state.h = p[2]; state.sizeBy = 'plate'; syncForm(); render();
  });
  $('addLine').addEventListener('click', () => { if (state.lines.length < 6) { state.lines.push({ text: '', scale: 1 }); renderLineRows(); render(); } });
  $('zoom').addEventListener('change', render);
}
function renderLineRows() {
  $('lines').innerHTML = state.lines.map((l, i) => `
    <div class="ln">
      <input type="text" value="${esc(l.text)}" data-i="${i}" maxlength="60" placeholder="Line ${i + 1}">
      <select data-s="${i}">${[1, 1.5, 2].map((s) => `<option value="${s}" ${s === l.scale ? 'selected' : ''}>${s}×</option>`).join('')}</select>
      ${state.lines.length > 1 ? `<button class="sm" data-rm="${i}" type="button">✕</button>` : ''}
    </div>`).join('');
  $('lines').querySelectorAll('input[data-i]').forEach((el) => el.addEventListener('input', () => { state.lines[+el.dataset.i].text = el.value; render(); }));
  $('lines').querySelectorAll('select[data-s]').forEach((el) => el.addEventListener('change', () => { state.lines[+el.dataset.s].scale = parseFloat(el.value); render(); }));
  $('lines').querySelectorAll('button[data-rm]').forEach((el) => el.addEventListener('click', () => { state.lines.splice(+el.dataset.rm, 1); renderLineRows(); render(); }));
}
function ensureFont() {
  const f = FONTS[state.font]; if (!f || !document.fonts) return;
  document.fonts.load(`${f.w} 20px "${f.fam}"`).then(render).catch(() => {});
}

/* ===================================================================
   PREVIEW
   =================================================================== */
function render() {
  const d = state.type === 'valve' ? Object.assign({}, state, { vNum: valveNum(0) }) : state;
  const L = layout(d);
  const svg = plateSVG(d, L);
  const stage = $('stage');
  stage.innerHTML = svg;
  const el = stage.firstElementChild, z = $('zoom').value;
  if (z === 'fit') { el.style.width = '100%'; el.style.maxWidth = Math.max(120, Math.min(900, L.W * 96 * 3)) + 'px'; el.style.height = 'auto'; }
  else { el.style.width = (L.W * 96 * parseFloat(z)) + 'px'; el.style.height = (L.H * 96 * parseFloat(z)) + 'px'; el.style.maxWidth = 'none'; }
  $('stSize').textContent = `${frac(L.W)}" × ${frac(L.H)}"`;
  $('stLetter').textContent = `${frac(L.C)}" (${(L.C * 25.4).toFixed(1)} mm)`;
  $('stUnit').textContent = '\u2026'; $('stArea').textContent = '\u2026'; schedulePreviewEstimate(d);
  $('warn').textContent = designWarning(d, L);
}
function designWarning(d, L) {
  if (L.placeholder) return '';
  if (L.C < CONFIG.minLetterIn) return `Letters are ${frac(L.C)}" high, below the ${CONFIG.minLetterIn}" practical minimum. Increase plate size or shorten the text.`;
  if (!L.fits) return 'Text does not fit the plate.';
  if (d.type !== 'valve' && d.sizeBy === 'plate' && (d.w > CONFIG.maxPlateIn || d.h > CONFIG.maxPlateIn)) return `Maximum plate size is ${CONFIG.maxPlateIn}".`;
  if (d.type === 'ring' && d.ringShape === 'round' && d.ringDia < RING_HOLES[d.button] + 0.4) return 'Diameter is too small for this button size.';
  if (d.type === 'ring' && d.ringShape === 'rect' && (d.w < RING_HOLES[d.button] + 0.25 || d.h < RING_HOLES[d.button] + 0.5)) return 'Plate is too small for this button size.';
  if (d.holes > 0 && d.type !== 'valve' && d.type !== 'ring' && (d.inset * 2 + d.holeDia > L.W || (d.holes === 4 && d.inset * 2 + d.holeDia > L.H))) return 'Screw holes do not fit this plate size.';
  return '';
}

/* ===================================================================
   ORDER LIST
   =================================================================== */
function addItems() {
  const w = designWarning(state.type === 'valve' ? Object.assign({}, state, { vNum: valveNum(0) }) : state, layout(state.type === 'valve' ? Object.assign({}, state, { vNum: valveNum(0) }) : state));
  if (w) { $('warn').textContent = w; return; }
  if (state.type !== 'valve' && !activeLines(state).length) { $('warn').textContent = 'Enter some text first.'; return; }
  if (state.combo === 'Custom' || !COMBOS.some((c) => c[0] === state.combo)) setCombo('White / Black');
  if (state.type === 'valve' && !(state.vTop.trim() || state.vBot.trim() || String(state.vPrefix + state.vStart).trim())) { $('warn').textContent = 'Enter a valve number.'; return; }
  const qty = Math.max(1, state.qty | 0);
  if (editId) {
    const i = items.findIndex((x) => x.id === editId);
    const d = clone(state); d.qty = qty; if (d.type === 'valve') d.vNum = valveNum(0);
    if (i >= 0) items[i].d = d;
    editId = null;
  } else if (state.type === 'valve') {
    const n = Math.min(500, Math.max(1, state.vCount | 0));
    if (items.length + n > CONFIG.maxItems) { $('warn').textContent = `List limit is ${CONFIG.maxItems} items.`; return; }
    for (let i = 0; i < n; i++) { const d = clone(state); d.qty = qty; d.vNum = valveNum(i); d.vCount = 1; items.push({ id: uid(), d }); }
  } else {
    if (items.length >= CONFIG.maxItems) { $('warn').textContent = `List limit is ${CONFIG.maxItems} items.`; return; }
    const d = clone(state); d.qty = qty; items.push({ id: uid(), d });
  }
  $('warn').textContent = '';
  saveItems(); renderList(); syncVisibility();
}
function describe(d) {
  const L = layout(d);
  const txt = activeLines(d).map((l) => l.text).join(' / ');
  const col = d.combo;
  const kind = d.type === 'valve' ? 'Valve tag (' + d.shape + ')' : d.type === 'ring' ? `Ring tag (${d.button} mm, ${d.ringShape === 'round' ? 'round' : 'rectangular'})` : KIND[d.type];
  return { L, txt, col, kind, size: `${frac(L.W)}" × ${frac(L.H)}"`, thick: d.thick === 0.0625 ? '1/16"' : '1/8"' };
}
function renderList(skipFetch) {
  const has = items.length > 0;
  $('emptyList').classList.toggle('hide', has);
  $('listTable').classList.toggle('hide', !has);
  $('totRow').classList.toggle('hide', !has);
  $('listBody').innerHTML = items.map((it) => {
    const info = describe(it.d);
    const opts = [info.size, info.thick, info.col, it.d.type === 'ring' ? '' : !it.d.holes ? 'no holes' : it.d.type === 'valve' ? '1 hole' : it.d.holes + ' holes', it.d.adhesive ? 'adhesive' : '', it.d.bevel ? 'bevel' : ''].filter(Boolean).join(' · ');
    return `<tr>
      <td class="thumb">${plateSVG(it.d, info.L)}</td>
      <td><b>${esc(info.kind)}</b><br>${esc(info.txt)}<br><span class="note">${esc(opts)}${it.d.ref ? '<br>Ref: ' + esc(it.d.ref) : ''}</span></td>
      <td class="num"><input type="number" min="1" max="10000" value="${it.d.qty}" data-q="${it.id}"></td>
      <td class="num">${money(unitAfterBreak(it))}</td>
      <td class="num">${money(lineTotal(it))}</td>
      <td><button class="sm" data-edit="${it.id}" type="button">Edit</button> <button class="sm" data-dup="${it.id}" type="button">Copy</button> <button class="sm" data-del="${it.id}" type="button">✕</button></td></tr>`;
  }).join('');
  const sub = serverSubtotal;
  if (!skipFetch) refreshListEstimates();
  $('subtotal').textContent = money(sub);
  $('listBody').querySelectorAll('[data-q]').forEach((el) => el.addEventListener('change', () => {
    const it = items.find((x) => x.id === el.dataset.q); it.d.qty = Math.max(1, parseInt(el.value, 10) || 1); saveItems(); renderList();
  }));
  $('listBody').querySelectorAll('[data-del]').forEach((el) => el.addEventListener('click', () => { items = items.filter((x) => x.id !== el.dataset.del); saveItems(); renderList(); }));
  $('listBody').querySelectorAll('[data-dup]').forEach((el) => el.addEventListener('click', () => {
    const it = items.find((x) => x.id === el.dataset.dup); items.push({ id: uid(), d: clone(it.d) }); saveItems(); renderList();
  }));
  $('listBody').querySelectorAll('[data-edit]').forEach((el) => el.addEventListener('click', () => {
    const it = items.find((x) => x.id === el.dataset.edit);
    state = Object.assign(clone(DEFAULT), clone(it.d)); editId = it.id;
    if (state.type === 'valve') { const m = /^(.*?)(\d+)$/.exec(state.vNum); if (m) { state.vPrefix = m[1]; state.vStart = parseInt(m[2], 10); state.vDigits = m[2].length; } }
    state.vCount = 1;
    syncForm(); render(); window.scrollTo({ top: 0, behavior: 'smooth' });
  }));
}
function saveItems() { try { localStorage.setItem(CONFIG.storageKey, JSON.stringify(items)); } catch (e) { /* storage unavailable */ } }
function loadItems() {
  try { const s = localStorage.getItem(CONFIG.storageKey); if (s) items = JSON.parse(s).filter((x) => x && x.d).map((x) => ({ id: x.id || uid(), d: Object.assign(clone(DEFAULT), x.d) })); } catch (e) { items = []; }
}

/* ===================================================================
   CSV IMPORT / EXPORT
   =================================================================== */
const CSV_HEAD = ['text', 'width_in', 'height_in', 'qty', 'colour', 'thickness_in', 'holes', 'reference'];
function csvEsc(v) { v = String(v ?? ''); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function exportCSV() {
  const rows = items.map((it) => { const i = describe(it.d); return [activeLines(it.d).map((l) => l.text).join('|'), i.L.W, i.L.H, it.d.qty, it.d.combo, it.d.thick, it.d.holes, it.d.ref]; });
  download('lamacoid-list.csv', [CSV_HEAD, ...rows].map((r) => r.map(csvEsc).join(',')).join('\r\n'), 'text/csv');
}
function parseCSV(t) {
  const rows = []; let r = [], c = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { r.push(c); c = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; r.push(c); c = ''; if (r.some((x) => x !== '')) rows.push(r); r = []; }
    else c += ch;
  }
  r.push(c); if (r.some((x) => x !== '')) rows.push(r);
  return rows;
}
function importCSV(text) {
  const rows = parseCSV(text); if (rows.length < 2) { alert('No data rows found.'); return; }
  const head = rows[0].map((h) => h.trim().toLowerCase()); const col = (n) => head.indexOf(n);
  if (col('text') < 0) { alert('CSV needs a "text" column. Use “CSV template” for the format.'); return; }
  let added = 0, skipped = 0;
  rows.slice(1).forEach((r) => {
    if (items.length >= CONFIG.maxItems) { skipped++; return; }
    const get = (n) => (col(n) >= 0 ? (r[col(n)] || '').trim() : '');
    const text = get('text'); if (!text) { skipped++; return; }
    const d = clone(DEFAULT);
    d.lines = text.split('|').slice(0, 6).map((t) => ({ text: t.slice(0, 60), scale: 1 }));
    const w = parseFloat(get('width_in')), h = parseFloat(get('height_in'));
    if (w >= 0.5 && h >= 0.5 && w <= CONFIG.maxPlateIn && h <= CONFIG.maxPlateIn) { d.w = w; d.h = h; } else d.sizeBy = 'letter';
    d.qty = Math.max(1, parseInt(get('qty'), 10) || 1);
    const c = COMBOS.find((x) => x[0].toLowerCase() === get('colour').toLowerCase()); if (c) { d.combo = c[0]; d.bg = c[1]; d.fg = c[2]; }
    d.thick = get('thickness_in') === '0.125' ? 0.125 : 0.0625;
    const hs = parseInt(get('holes'), 10); d.holes = [0, 2, 4].includes(hs) ? hs : 2;
    d.ref = get('reference').slice(0, 60);
    items.push({ id: uid(), d }); added++;
  });
  saveItems(); renderList(); alert(`Imported ${added} item(s)${skipped ? `, skipped ${skipped}` : ''}.`);
}

/* ===================================================================
   PROOF SHEET (print / save as PDF)
   =================================================================== */
function proofSheet() {
  if (!items.length) { alert('Add at least one item first.'); return; }
  const w = window.open('', '_blank'); if (!w) { alert('Allow pop-ups to open the proof sheet.'); return; }
  const body = items.map((it, i) => {
    const info = describe(it.d);
    return `<section><h3>${i + 1}. ${esc(info.kind)} — qty ${it.d.qty}</h3>${plateSVG(it.d, info.L)}
      <p>${esc(info.size)} · ${esc(info.thick)} · ${esc(info.col)} · ${it.d.type === 'ring' ? it.d.button + ' mm button hole' : !it.d.holes ? 'no holes' : it.d.type === 'valve' ? '1 hole' : it.d.holes + ' holes'}${it.d.adhesive ? ' · adhesive' : ''}${it.d.bevel ? ' · bevelled' : ''}${it.d.ref ? ' · Ref: ' + esc(it.d.ref) : ''}</p></section>`;
  }).join('');
  w.document.write(`<!doctype html><title>Proof sheet</title><style>body{font:14px system-ui,Arial;margin:24px}section{break-inside:avoid;margin-bottom:22px}svg{display:block;margin:6px 0}p{margin:4px 0;color:#444}</style><h2>${esc(CONFIG.brand)} — proof sheet</h2><p>Drawn at actual size. Draft only; not approved for production. The official proof sheet with full specifications is emailed after you request a quote.</p>${body}`);
  w.document.close();
  setTimeout(() => w.print(), 400);
}

/* ===================================================================
   QUOTE SUBMISSION
   =================================================================== */
function val(id) { return $(id).value.trim(); }
function buildPayload() {
  const ship = document.querySelector('input[name=deliv]:checked').value === 'ship';
  return {
    customer: { company: val('cCompany'), name: val('cName'), email: val('cEmail'), phone: val('cPhone'), po: val('cPO'), notes: val('cNotes') },
    delivery: ship ? { method: 'ship', name: val('sName'), street: val('sStreet'), city: val('sCity'), province: val('sProv'), postal: val('sPostal').toUpperCase() } : { method: 'pickup' },
    application: {
      purpose: val('aPurpose'), industry: val('aIndustry'), standard: val('aStandard'),
      location: val('aLocation'), sunlight: val('aSunlight'), temperature: val('aTemperature'),
      surface: val('aSurface'), hazardous: val('aHazardous'), neededBy: val('aNeededBy'),
      exposure: [...document.querySelectorAll('#aExposure input:checked')].map((x) => x.value)
    },
    items: items.map((it) => it.d),
    consent: $('cConsent').checked,
    website: $('hpWebsite').value
  };
}
function validateQuote() {
  if (!items.length) return 'Add at least one item to your list.';
  if (!val('cName')) return 'Enter your name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val('cEmail'))) return 'Enter a valid email address.';
  if (document.querySelector('input[name=deliv]:checked').value === 'ship') {
    if (!val('sStreet') || !val('sCity') || !val('sProv')) return 'Complete the shipping address.';
    if (!/^[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d$/.test(val('sPostal'))) return 'Enter a valid Canadian postal code.';
  }
  if (!val('aPurpose')) return 'Tell us what the tags will be used for.';
  if (!val('aLocation') || !val('aSunlight') || !val('aTemperature') || !val('aSurface') || !val('aHazardous')) return 'Please answer the application questions marked *.';
  if (!$('cConsent').checked) return 'Please confirm the estimate acknowledgement.';
  return '';
}
async function submitQuote(e) {
  e.preventDefault();
  const msg = $('submitMsg');
  if ($('hpWebsite').value) return;                               // honeypot: silently drop bots
  const err = validateQuote();
  if (err) { msg.className = 'msg err'; msg.textContent = err; return; }
  const payload = buildPayload();
  const btn = $('btnSubmit'); btn.disabled = true; btn.textContent = 'Sending…';
  try {
    const res = await fetch(CONFIG.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(payload) });
    let out = {};
    try { out = await res.json(); } catch (e) { /* non-JSON error */ }
    if (!res.ok) throw new Error(out.error || 'Server returned ' + res.status);
    msg.className = 'msg ok';
    msg.textContent = `Quote ${out.number} received. ` + (out.emailed ? 'Your proof sheet has been emailed to you.' : 'We will email your proof sheet shortly.');
    items = []; saveItems(); renderList();
  } catch (ex) {
    msg.className = 'msg err'; msg.textContent = ex.message + ' Your list is saved; please correct it or try again.';
  } finally { btn.disabled = false; btn.textContent = 'Submit quote request'; }
}

/* ===================================================================
   INIT
   =================================================================== */
function init() {
  buildSelects(); bindControls(); loadItems(); loadConfig();
  syncForm(); renderList(); render(); ensureFont();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { render(); renderList(); });
  $('btnAdd').addEventListener('click', addItems);
  $('btnCancelEdit').addEventListener('click', () => { editId = null; state = clone(DEFAULT); syncForm(); render(); });
  $('btnReset').addEventListener('click', () => { editId = null; state = clone(DEFAULT); syncForm(); render(); $('warn').textContent = ''; });
  $('btnClear').addEventListener('click', () => { if (items.length && confirm('Remove all items from the list?')) { items = []; saveItems(); renderList(); } });
  $('btnProof').addEventListener('click', proofSheet);
  $('btnExport').addEventListener('click', exportCSV);
  $('btnTemplate').addEventListener('click', () => download('lamacoid-template.csv', CSV_HEAD.join(',') + '\r\n"MAIN PANEL|480V",3,1,1,"White / Black",0.0625,2,"MCC-01"', 'text/csv'));
  $('btnImport').addEventListener('click', () => $('fileImport').click());
  $('fileImport').addEventListener('change', (e) => { const f = e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => importCSV(String(r.result)); r.readAsText(f); e.target.value = ''; });
  document.querySelectorAll('input[name=deliv]').forEach((el) => el.addEventListener('change', () => $('shipFields').classList.toggle('hide', el.value !== 'ship' || !el.checked)));
  $('quoteForm').addEventListener('submit', submitQuote);
}
init();
