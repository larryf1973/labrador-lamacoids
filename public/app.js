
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
  storageKey: 'labrador-lamacoids-v3'
};
/* Back-office edit mode (/?editQuote=Q...): keep the quote's tags apart from this browser's own list. */
const EDIT_QUOTE = (/[?&]editQuote=(Q\d{8}-\d{4,})(?:&|$)/.exec(location.search) || [])[1] || null;
if (EDIT_QUOTE) CONFIG.storageKey = 'labrador-lamacoids-edit-' + EDIT_QUOTE;

/* Pricing lives on the server (src/pricing.json) and is never sent to the browser. */

/* Colours, ring sizes, presets and all drawing code come from /geometry.js (shared with the server). */
const G = window.LamGeo;
const COMBOS = Object.entries(G.COMBOS).map(([name, [bg, fg]]) => [name, bg, fg]);
/* Pipe contents classes -> stock colour. Reference only; confirm against the standard your site uses. */
const PIPE_CLASSES = [
  ['Choose a class (optional)', null],
  ['Fire-quenching fluids (red)', 'Red / White'],
  ['Dangerous materials (yellow)', 'Yellow / Black'],
  ['Safe materials (green)', 'Green / White'],
  ['Protective materials (blue)', 'Blue / White']
];
const KIND = { nameplate: 'Panel tag', pipe: 'Pipe label', valve: 'Valve tag', ring: 'Ring tag' };
/* Engraving fonts. Your CNC/laser software must have the same font, or proofs will not match. */
const FONTS = {
  'Arimo': { fam: 'Arimo', w: 400 }, 'Arimo Bold': { fam: 'Arimo', w: 700 },
  'Roboto': { fam: 'Roboto', w: 400 }, 'Roboto Bold': { fam: 'Roboto', w: 700 },
  'Montserrat': { fam: 'Montserrat', w: 400 }, 'Montserrat Bold': { fam: 'Montserrat', w: 700 },
  'Oswald (condensed)': { fam: 'Oswald', w: 400 }, 'Oswald Bold (condensed)': { fam: 'Oswald', w: 700 },
  'Tinos (serif)': { fam: 'Tinos', w: 400 }, 'Tinos Bold (serif)': { fam: 'Tinos', w: 700 },
  'Cousine (mono)': { fam: 'Cousine', w: 400 }, 'Cousine Bold (mono)': { fam: 'Cousine', w: 700 },
  'Saira Stencil One': { fam: 'Saira Stencil One', w: 400 }, 'Allerta Stencil': { fam: 'Allerta Stencil', w: 400 }
};
/* Fonts offered to customers (regular weights only; bold is a per-line style). Must match MENU in src/fonts.js.
   Bold and stencil entries above stay so older saved designs still draw. */
const FONT_MENU = ['Arimo', 'Roboto', 'Montserrat', 'Oswald (condensed)', 'Tinos (serif)', 'Cousine (mono)'];
/** Older designs used bold or stencil fonts from the menu: switch to the regular weight and turn Bold on instead. */
function normalizeDesign(d) {
  if (!d || FONT_MENU.includes(d.font)) return d;
  const f = FONTS[d.font];
  const reg = f && FONT_MENU.find((k) => FONTS[k].fam === f.fam);
  if (f && f.w === 700 && reg) {
    d.font = reg;
    if (d.type === 'valve' || d.type === 'ring') d.boldAll = true;
    else (d.lines || []).forEach((l) => { l.b = true; });
  } else d.font = 'Arimo';
  return d;
}
const PRESETS = [
  ['1/2" × 2" — breaker tag', 2, 0.5], ['1" × 3" — standard tag', 3, 1], ['1" × 4"', 4, 1],
  ['2" × 4" — panel label', 4, 2], ['2" × 8"', 8, 2], ['3" × 5" — nameplate', 5, 3], ['4" × 6" — large plate', 6, 4]
];
const PROVINCES = ['','AB','BC','MB','NB','NL','NS','NT','NU','ON','PE','QC','SK','YT'];

/* ===================================================================
   STATE
   =================================================================== */
const DEFAULT = {
  type: 'nameplate', lines: [{ text: 'MAIN PANEL', scale: 1, b: true }], font: 'Arimo', boldAll: true, caps: true, align: 'center',
  sizeBy: 'plate', letterH: 0.25, w: 3, h: 1, combo: 'White / Black', bg: '#f5f5f2', fg: '#111111',
  pipeClass: PIPE_CLASSES[0][0], arrow: 'none',
  ringShape: 'round', button: 22, ringMM: 60, keyed: false, rTop: 'START', rBot: '',
  thick: 1.3 / 25.4, mount: 'holes', holes: 2, rivet: '0.125', holeDia: 0.1875, inset: 0.25, tieW: 0.19, tieT: 0.05, tieX: 0, tieY: 0, adhesive: false, radius: 0,
  shape: 'round', dia: 1.5, vTop: '', vBot: '', vPrefix: 'V-', vStart: 101, vEnd: 101, vDigits: 3, vNum: '',
  logo: null, logoPos: 'above', logoSize: 'm', refPhoto: null,
  pipeNPS: '', insul: 0, minW: 0, minH: 0,
  qty: 1, ref: ''
};
let state = clone(DEFAULT);
let items = [];
let editId = null;
let currentJob = null;      // { id?, name, reference, notes, editable, quote? }
let jobDirty = false;
let me = null;              // signed-in customer, or null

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
/* ---- units: everything is stored in inches; only the display and inputs change ---- */
let units = (() => { try { return localStorage.getItem('lam-units') === 'mm' ? 'mm' : 'in'; } catch (e) { return 'in'; } })();
const UF = () => (units === 'mm' ? 25.4 : 1);
const trimNum = (n, dp) => String(+n.toFixed(dp));
function fmtLen(x) { return units === 'mm' ? `${(x * 25.4).toFixed(1)} mm` : `${frac(x)}"`; }
function fmtSize(W, H) { return units === 'mm' ? `${(W * 25.4).toFixed(1)} × ${(H * 25.4).toFixed(1)} mm` : `${frac(W)}" × ${frac(H)}"`; }
function applyUnits() {
  try { localStorage.setItem('lam-units', units); } catch (e) { /* ignore */ }
  $('unitsMM').checked = units === 'mm';
  $('uIn').classList.toggle('on', units === 'in'); $('uMM').classList.toggle('on', units === 'mm');
  document.querySelectorAll('.u').forEach((el) => { el.textContent = units === 'mm' ? 'mm' : 'in'; });
  document.querySelectorAll('input[data-len]').forEach((el) => {
    if (!el.dataset.minIn) { el.dataset.minIn = el.min; el.dataset.maxIn = el.max; el.dataset.stepIn = el.step; }
    const f = UF();
    el.min = trimNum(el.dataset.minIn * f, 2); el.max = trimNum(el.dataset.maxIn * f, 2);
    el.step = units === 'mm' ? (el.dataset.stepMm || '0.5') : el.dataset.stepIn;
  });
  $('letterList').innerHTML = [0.125, 0.1875, 0.25, 0.375, 0.5, 0.75, 1].map((v) => `<option value="${units === 'mm' ? trimNum(v * 25.4, 1) : v}">`).join('');
  syncForm(); render(); renderList(true);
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
const activeLines = (d) => G.activeLines(d);
function layout(d) {
  const f = FONTS[d.font] || FONTS.Arimo;
  const bk = Object.keys(FONTS).find((k) => FONTS[k].fam === f.fam && FONTS[k].w === 700);
  return G.layout(d, fontMetrics(f), f, () => (bk ? { m: fontMetrics(FONTS[bk]), font: FONTS[bk] } : null));
}
const plateSVG = (d, L) => G.plateSVG(d, L, { faint: true });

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
    $('stArea').textContent = Number.isFinite(area) ? area.toFixed(2) + ' sq in' + (units === 'mm' ? ` (${Math.round(area * 645.16).toLocaleString('en-CA')} mm²)` : '') : '\u2014';
  }, 300);
}
function lineTotal(it) { return est[it.id] ? est[it.id].line : 0; }
function unitAfterBreak(it) { return est[it.id] ? est[it.id].unit : NaN; }

/* ===================================================================
   FORM <-> STATE
   =================================================================== */
function buildSelects() {
  const fontOpts = FONT_MENU.map((k) => `<option>${esc(k)}</option>`).join('');
  $('font').innerHTML = fontOpts; $('font2').innerHTML = fontOpts; $('font3').innerHTML = fontOpts;
  $('swatches').innerHTML = COMBOS.map(([name, bg, fg]) => `<button type="button" class="swatch" role="radio" aria-checked="false" data-combo="${esc(name)}" title="${esc(G.comboLabel(name))}">
      <span class="chip" style="background:${bg};color:${fg}">ABC</span><span class="nm">${esc(G.comboLabel(name))}</span></button>`).join('');
  $('swatches').querySelectorAll('.swatch').forEach((b) => b.addEventListener('click', () => { setCombo(b.dataset.combo); syncForm(); render(); }));
  $('pipeNPS').innerHTML = '<option value="">Choose…</option>' + G.PIPE_NPS.map(([n, od]) => `<option value="${n}">${n}\" (OD ${od.toFixed(3)}\")</option>`).join('');
  $('rivetSel').innerHTML = Object.entries(G.RIVETS).map(([k, r]) => `<option value="${k}">${esc(r.label)}</option>`).join('');
  const pre = G.RING_PRESETS.map((t) => `<option>${esc(t)}</option>`).join('');
  $('presetTop').innerHTML = '<option value="">Quick pick…</option>' + pre;
  $('presetBot').innerHTML = '<option value="">Quick pick…</option><option value="-">(none)</option>' + pre;
  $('tiePreset').innerHTML = G.TIE_PRESETS.map((t, i) => `<option value="${i}">${esc(t[0])}</option>`).join('') + '<option value="custom">Custom size</option>';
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
      $('adhRate').textContent = `(adds ${f(c.rates.adhesive)} per sq in to the price)`;   // from src/pricing.json
    }
    applyConfig();
  } catch (e) { /* keep defaults */ }
}
function syncForm() {
  document.querySelectorAll('[data-k]').forEach((el) => {
    const v = state[el.dataset.k];
    if (el.dataset.k === 'keyed') el.value = v ? 'keyed' : 'plain';
    else if (el.type === 'radio') el.checked = el.value === String(v);
    else if (el.type === 'checkbox') el.checked = !!v;
    else if (el.dataset.auto !== undefined && !(v > 0)) el.value = '';
    else if (el.dataset.len !== undefined) el.value = trimNum(v * UF(), units === 'mm' ? 2 : 4);
    else el.value = v;
  });
  document.querySelectorAll('.swatch').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.combo === state.combo)));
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
  $('lblMount').classList.toggle('hide', ring);
  document.querySelector('select[data-k=mount] option[value=holes]').textContent = state.type === 'valve' ? 'Hole for chain' : 'Screw holes';
  document.querySelector('select[data-k=mount] option[value=rivets]').textContent = state.type === 'valve' ? 'Rivet hole' : 'Rivet holes';
  document.querySelector('select[data-k=mount] option[value=tie]').textContent = state.type === 'valve' ? 'Tie-wrap slot' : 'Tie-wrap slots';
  if (state.type === 'pipe') $('pipeNote').textContent = pipeNoteText();
  $('rowLogoOpts').classList.toggle('hide', !state.logo);
  showFileChip('logoInfo', state.logo, 'logo');
  showFileChip('refInfo', state.refPhoto, 'refPhoto');
  $('rowHole').classList.toggle('hide', ring || (state.mount !== 'holes' && state.mount !== 'rivets'));
  $('lblHoleDia').classList.toggle('hide', state.mount !== 'holes');
  $('lblRivet').classList.toggle('hide', state.mount !== 'rivets');
  $('lblHoleCount').classList.toggle('hide', state.type === 'valve');
  $('rowTie').classList.toggle('hide', ring || state.mount !== 'tie');
  if (state.mount === 'tie') {
    const sl = G.tieSlot(state), mm = (x) => (x * 25.4).toFixed(1);
    const k = G.TIE_PRESETS.findIndex((t) => Math.abs(t[1] - state.tieW) < 1e-6 && Math.abs(t[2] - state.tieT) < 1e-6);
    $('tiePreset').value = k >= 0 ? String(k) : 'custom';
    $('tieNote').textContent = `Slots cut ${units === 'mm' ? `${mm(sl.len)} × ${mm(sl.wid)} mm` : `${sl.len.toFixed(3)}" × ${sl.wid.toFixed(3)}"`}. ` +
      (state.type === 'valve' ? 'One slot, centred near the top of the tag.' : 'Two slots at each end; the tie passes behind the tag and over the bridge between them.') +
      ' Leave a distance blank to place the slots automatically.';
    const L0 = layout(state.type === 'valve' ? Object.assign({}, state, { vNum: valveNum(0) }) : state), tp = G.tiePos(state, L0.W, L0.H);
    const fmtA = (x) => `auto (${units === 'mm' ? trimNum(x * 25.4, 1) : trimNum(x, 3)})`;
    $('inTieX').placeholder = fmtA(tp.cx); $('inTieY').placeholder = fmtA(tp.cy);
    $('lblTieX').classList.toggle('hide', state.type === 'valve');
    $('lblTieYText').textContent = state.type === 'valve' ? 'Top edge to slot centre' : 'Top / bottom edge to slot centre';
  }
  $('lblCorners').classList.toggle('hide', state.type === 'valve' || (ring && state.ringShape === 'round'));
  $('btnAdd').textContent = editId ? 'Update item' : 'Add to list';
  $('btnCancelEdit').classList.toggle('hide', !editId);
  if (state.type === 'valve') {
    const n = valveCount();
    $('valveRun').textContent = n < 1 ? 'End number must be the same as or larger than the start number.'
      : n > 500 ? 'A series can have up to 500 tags.'
        : n > 1 ? `Creates ${n} tags: ${valveNum(0)} to ${valveNum(n - 1)}` : `Creates 1 tag: ${valveNum(0)}`;
  }
}
/* A rectangular ring tag inherits width/height from other tag types; grow it if it can't hold the button hole and text. */
function fixRingSize() {
  if (state.type !== 'ring' || state.ringShape !== 'rect') return false;
  const hd = G.RING_BUTTONS[state.button].hole / 25.4, minW = hd + 0.75, minH = hd + 1.25;
  if (state.w >= minW && state.h >= minH && state.w <= 4 && state.h <= 5) return false;
  state.w = state.button === 30 ? 2.25 : 2; state.h = state.button === 30 ? 3 : 2.5;
  return true;
}
/* Pipe labels: suggest letter height and minimum size from ASME A13.1 for the chosen pipe size. */
function applyPipeSize() {
  const sg = state.pipeNPS ? G.pipeSuggestion(state.pipeNPS, state.insul) : null;
  if (!sg) { state.minW = 0; state.minH = 0; syncForm(); return; }
  state.sizeBy = 'letter'; state.letterH = sg.letter;
  state.minW = Math.min(sg.length, CONFIG.maxPlateIn); state.minH = sg.height;
  syncForm();
}
function pipeNoteText() {
  const sg = state.pipeNPS ? G.pipeSuggestion(state.pipeNPS, state.insul) : null;
  if (!sg) return 'Pick the pipe size to get the label size ASME A13.1 recommends.';
  let t = `Outside diameter ${fmtLen(sg.od)}. ASME A13.1 recommends letters at least ${fmtLen(sg.letter)} high and a colour field at least ${fmtLen(sg.length)} long. ` +
    `Suggested label: ${fmtLen(Math.min(sg.length, CONFIG.maxPlateIn))} × ${fmtLen(sg.height)}; it grows if your text needs more room.`;
  if (sg.length > CONFIG.maxPlateIn) t += ` The longest single label we make is ${fmtLen(CONFIG.maxPlateIn)}; for this pipe use two labels end to end, or ask us.`;
  if (sg.tagRecommended) t += ' For pipes under 3/4" OD, ASME recommends a tag instead of a label.';
  return t;
}
function setCombo(name) { const c = COMBOS.find((x) => x[0] === name); if (c) { state.combo = c[0]; state.bg = c[1]; state.fg = c[2]; } }
function valveCount() { return Math.floor(state.vEnd) - Math.floor(state.vStart) + 1; }
function valveNum(i) { return state.vPrefix + String(Math.max(0, (state.vStart | 0) + i)).padStart(Math.max(1, state.vDigits | 0), '0'); }

function bindControls() {
  document.querySelectorAll('[data-k]').forEach((el) => {
    const ev = el.type === 'checkbox' || el.type === 'radio' || el.tagName === 'SELECT' ? 'change' : 'input';
    el.addEventListener(ev, () => {
      const k = el.dataset.k; let v;
      if (el.type === 'checkbox') v = el.checked;
      else if (k === 'keyed') v = el.value === 'keyed';
      else if (el.dataset.num !== undefined) { v = parseFloat(el.value); if (Number.isNaN(v)) { if (el.dataset.auto === undefined) return; v = 0; } if (el.dataset.len !== undefined) v /= UF(); }
      else v = el.value;
      state[k] = v;
      if (k === 'font') { $('font').value = v; $('font2').value = v; $('font3').value = v; ensureFont(); }
      if (k === 'combo') { setCombo(v); syncForm(); }
      if (k === 'pipeClass') { const c = PIPE_CLASSES.find((x) => x[0] === v); if (c && c[1]) setCombo(c[1]); syncForm(); }
      if (k === 'type') { const mnt = { nameplate: 'holes', pipe: 'tie', valve: 'holes' }[v]; if (mnt) state.mount = mnt; syncForm(); }
      if (k === 'font') renderLineRows();
      if (k === 'pipeNPS' || k === 'insul') applyPipeSize();
      if (k === 'sizeBy' && v === 'plate') { state.minW = 0; state.minH = 0; }
      if ((k === 'type' || k === 'ringShape' || k === 'button') && fixRingSize()) syncForm();
      if (k === 'w' || k === 'h') document.querySelectorAll(`[data-k="${k}"]`).forEach((o) => { if (o !== el) o.value = el.value; });
      if (k === 'vStart' && state.vEnd < v) { state.vEnd = v; syncForm(); }
      if (['type', 'sizeBy', 'holes', 'ringShape', 'mount', 'tieW', 'tieT', 'tieX', 'tieY', 'w', 'h', 'dia', 'vPrefix', 'vStart', 'vEnd', 'vDigits'].includes(k)) syncVisibility();
      render();
    });
  });
  $('preset').addEventListener('change', () => {
    const p = PRESETS[$('preset').value]; if (!p) return;
    state.w = p[1]; state.h = p[2]; state.sizeBy = 'plate'; syncForm(); render();
  });
  const pick = (sel, key) => $(sel).addEventListener('change', () => {
    const v = $(sel).value; if (!v) return;
    state[key] = v === '-' ? '' : v; $(sel).value = ''; syncForm(); render();
  });
  pick('presetTop', 'rTop'); pick('presetBot', 'rBot');
  $('tiePreset').addEventListener('change', () => {
    const t = G.TIE_PRESETS[$('tiePreset').value]; if (!t) return;
    state.tieW = t[1]; state.tieT = t[2]; syncForm(); render();
  });
  $('addLine').addEventListener('click', () => { if (state.lines.length < 6) { state.lines.push({ text: '', scale: 1 }); renderLineRows(); render(); } });
  $('zoom').addEventListener('change', render);
}
const STYLE_BTNS = [['b', 'B', 'Bold'], ['i', 'I', 'Italic'], ['u', 'U', 'Underline'], ['inv', 'INV', 'Invert: box around the line in reversed colours']];
function renderLineRows() {
  const hasBold = (() => { const f = FONTS[state.font]; return !!f && Object.values(FONTS).some((g) => g.fam === f.fam && g.w === 700); })();
  $('lines').innerHTML = state.lines.map((l, i) => `
    <div class="ln">
      <input type="text" value="${esc(l.text)}" data-i="${i}" maxlength="60" placeholder="Line ${i + 1}" aria-label="Line ${i + 1} text">
      <select data-s="${i}" aria-label="Line ${i + 1} text scale">${[1, 1.5, 2].map((s) => `<option value="${s}" ${s === l.scale ? 'selected' : ''}>${s}×</option>`).join('')}</select>
      <span class="sty" role="group" aria-label="Line ${i + 1} style">${STYLE_BTNS.map(([k, t, tip]) => {
        const off = k === 'b' && !hasBold;
        return `<button type="button" class="sb sb-${k}" data-st="${k}" data-li="${i}" aria-pressed="${!!l[k]}" title="${off ? 'This font has no bold weight' : tip}"${off ? ' disabled' : ''}>${t}</button>`;
      }).join('')}</span>
      ${state.lines.length > 1 ? `<button class="sm" data-rm="${i}" type="button" aria-label="Remove line ${i + 1}">✕</button>` : '<span></span>'}
    </div>`).join('');
  $('lines').querySelectorAll('input[data-i]').forEach((el) => el.addEventListener('input', () => { state.lines[+el.dataset.i].text = el.value; render(); }));
  $('lines').querySelectorAll('select[data-s]').forEach((el) => el.addEventListener('change', () => { state.lines[+el.dataset.s].scale = parseFloat(el.value); render(); }));
  $('lines').querySelectorAll('button[data-st]').forEach((el) => el.addEventListener('click', () => {
    const ln = state.lines[+el.dataset.li], k = el.dataset.st;
    ln[k] = !ln[k]; el.setAttribute('aria-pressed', String(ln[k])); render();
  }));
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
  $('stSize').textContent = fmtSize(L.W, L.H);
  $('stLetter').textContent = units === 'mm' ? fmtLen(L.C) : `${frac(L.C)}" (${(L.C * 25.4).toFixed(1)} mm)`;
  $('stUnit').textContent = '\u2026'; $('stArea').textContent = '\u2026'; schedulePreviewEstimate(d);
  $('warn').textContent = designWarning(d, L);
}
function designWarning(d, L) {
  if (L.placeholder) return '';
  if (d.type !== 'valve' && d.type !== 'ring' && d.sizeBy === 'plate' && (d.w > CONFIG.maxPlateIn || d.h > CONFIG.maxPlateIn)) return `Maximum tag size is ${CONFIG.maxPlateIn}".`;
  return G.fitProblem(d, L, { minLetterIn: CONFIG.minLetterIn, maxPlateIn: CONFIG.maxPlateIn });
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
    const n = valveCount();
    if (n < 1) { $('warn').textContent = 'End number must be the same as or larger than the start number.'; return; }
    if (n > 500) { $('warn').textContent = 'A series can have up to 500 tags.'; return; }
    if (items.length + n > CONFIG.maxItems) { $('warn').textContent = `List limit is ${CONFIG.maxItems} items.`; return; }
    for (let i = 0; i < n; i++) { const d = clone(state); d.qty = qty; d.vNum = valveNum(i); d.vStart = d.vEnd = (state.vStart | 0) + i; items.push({ id: uid(), d }); }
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
  const col = G.comboLabel(d.combo);
  const kind = d.type === 'valve' ? 'Valve tag (' + d.shape + ')' : d.type === 'ring' ? `Ring tag (${d.ringShape === 'round' ? d.ringMM + ' mm round' : 'rectangular'}, ${d.button} mm ${d.keyed ? 'keyed' : 'plain'} hole)` : KIND[d.type];
  const n = d.type === 'valve' ? 1 : d.holes;
  const mount = d.type === 'ring' ? '' : d.mount === 'tie' ? `tie-wrap slot${n > 1 ? 's' : ''} (${fmtLen(d.tieW)} tie)` : d.mount === 'holes' ? (d.type === 'valve' ? 'hole for chain' : `${n} screw hole${n > 1 ? 's' : ''}`)
    : d.mount === 'rivets' ? `${n} rivet hole${n > 1 ? 's' : ''} (${(G.RIVETS[d.rivet] || {}).label || ''})` : 'no holes';
  const extras = [d.logo && (d.type === 'nameplate' || d.type === 'pipe') ? `logo ${d.logoPos} text` : '', d.refPhoto ? 'reference photo' : ''].filter(Boolean).join(' · ');
  return { L, txt, col, kind, mount, extras, size: fmtSize(L.W, L.H), thick: '1.3 mm ABS' };
}
function renderList(skipFetch) {
  const has = items.length > 0;
  $('emptyList').classList.toggle('hide', has);
  $('listTable').classList.toggle('hide', !has);
  $('totRow').classList.toggle('hide', !has);
  $('listBody').innerHTML = items.map((it) => {
    const info = describe(it.d);
    const opts = [info.size, info.thick, info.col, info.mount, it.d.adhesive ? 'adhesive' : '', info.extras].filter(Boolean).join(' · ');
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
    state = normalizeDesign(Object.assign(clone(DEFAULT), clone(it.d))); editId = it.id;
    if (state.type === 'valve') { const m = /^(.*?)(\d+)$/.exec(state.vNum); if (m) { state.vPrefix = m[1]; state.vStart = state.vEnd = parseInt(m[2], 10); state.vDigits = m[2].length; } }
    syncForm(); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); revealPreview();
  }));
}
function saveItems(clean) {
  if (!clean) jobDirty = true;
  try { localStorage.setItem(CONFIG.storageKey, JSON.stringify(items)); localStorage.setItem(CONFIG.storageKey + '-job', JSON.stringify(currentJob ? { id: currentJob.id, name: currentJob.name, reference: currentJob.reference, notes: currentJob.notes, editable: currentJob.editable, dirty: jobDirty } : null)); } catch (e) { /* storage unavailable */ }
  if (typeof updateJobBar === 'function') updateJobBar();
}
function loadJobLocal() {
  try { const j = JSON.parse(localStorage.getItem(CONFIG.storageKey + '-job') || 'null'); if (j && j.name) { currentJob = j; jobDirty = !!j.dirty; } } catch (e) { /* ignore */ }
}
function loadItems() {
  try { const s = localStorage.getItem(CONFIG.storageKey); if (s) items = JSON.parse(s).filter((x) => x && x.d).map((x) => ({ id: x.id || uid(), d: normalizeDesign(Object.assign(clone(DEFAULT), x.d)) })); } catch (e) { items = []; }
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
  const rows = items.map((it) => { const i = describe(it.d); return [activeLines(it.d).map((l) => l.text).join('|'), i.L.W, i.L.H, it.d.qty, it.d.combo, 0.051, it.d.holes, it.d.ref]; });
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
    d.thick = 1.3 / 25.4;   // one stock; the CSV thickness column is ignored
    const hs = parseInt(get('holes'), 10); if (hs === 0) d.mount = 'none'; else { d.mount = 'holes'; d.holes = hs === 4 ? 4 : 2; }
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
  // Letter page with 0.5 in margins: 7.5 x 10 in, less room for each item's heading and caption.
  const MAX_W = 7.5, MAX_H = 8.5;
  const body = items.map((it, i) => {
    const info = describe(it.d), L = info.L;
    const sc = G.drawingScale(L.W, L.H, MAX_W, MAX_H);
    const svg = plateSVG(it.d, L).replace(/width="[^"]*in" height="[^"]*in"/, `width="${(L.W * sc.scale).toFixed(4)}in" height="${(L.H * sc.scale).toFixed(4)}in"`);
    const bar = `<svg width="${sc.scale}in" height="0.12in" viewBox="0 0 1 0.12" preserveAspectRatio="none" style="display:inline-block;vertical-align:middle;margin:0 6px 0 0"><path d="M0 0V0.12M0 0.06H1M1 0V0.12" stroke="#000" stroke-width="0.02" vector-effect="non-scaling-stroke" fill="none"/></svg>`;
    return `<section><h3>${i + 1}. ${esc(info.kind)} — qty ${it.d.qty}</h3>${svg}
      <p class="sc ${sc.scale < 1 ? 'red' : ''}">${bar}<span class="mut">1 in${sc.scale < 1 ? ' at ' + G.ratioText(sc.ratio) : ''}</span> · <b>${esc(G.scaleNote(sc))}</b></p>
      <p>${esc(info.size)} · ${esc(info.thick)} · ${esc(info.col)} · ${esc(info.mount || (it.d.button + ' mm button hole'))}${it.d.adhesive ? ' · adhesive' : ''}${it.d.ref ? ' · Ref: ' + esc(it.d.ref) : ''}</p></section>`;
  }).join('');
  w.document.write(`<!doctype html><title>Proof sheet</title><style>@page{size:letter;margin:0.5in}body{font:14px system-ui,Arial;margin:0}section{break-inside:avoid;margin-bottom:22px}svg{display:block;margin:6px 0}p{margin:4px 0;color:#444}p.sc{font-size:12px;color:#1b5e20}p.sc.red{color:#b3261e}p.sc svg{display:inline-block}.mut{color:#666;font-weight:400}</style><h2>${esc(CONFIG.brand)} — draft proof sheet</h2><p>Tags that fit on letter paper are drawn at actual size (1:1); larger tags are drawn to the scale shown under each one. Draft only; not approved for production. The official proof sheet with full specifications is emailed after you request a quote.</p>${body}`);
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
    jobId: currentJob && currentJob.id && currentJob.editable ? currentJob.id : undefined,
    jobName: currentJob ? currentJob.name : undefined,
    consent: $('cConsent').checked,
    website: $('hpWebsite').value
  };
}
/** Checks the quote form; every missing or invalid required field is outlined in red. Returns the message to show. */
function validateQuote() {
  document.querySelectorAll('#quoteForm .invalid').forEach((el) => el.classList.remove('invalid'));
  const bad = [];
  const need = (id, ok) => { if (!ok) bad.push($(id)); };
  need('cName', !!val('cName'));
  need('cEmail', /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val('cEmail')));
  need('aPurpose', !!val('aPurpose'));
  ['aLocation', 'aSunlight', 'aTemperature', 'aSurface', 'aHazardous'].forEach((id) => need(id, !!val(id)));
  if (document.querySelector('input[name=deliv]:checked').value === 'ship') {
    need('sStreet', !!val('sStreet')); need('sCity', !!val('sCity')); need('sProv', !!val('sProv'));
    need('sPostal', /^[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d$/.test(val('sPostal')));
  }
  if (!$('cConsent').checked) bad.push($('cConsent').closest('label'));
  bad.forEach((el) => el.classList.add('invalid'));
  if (!items.length) return 'Add at least one item to your list.';
  if (bad.length) {
    const first = bad[0];
    first.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (first.focus) first.focus({ preventScroll: true });
    return `Please complete the ${bad.length === 1 ? 'field' : bad.length + ' fields'} outlined in red.`;
  }
  return '';
}
// Clear the red outline as soon as a field is filled in.
document.addEventListener('input', (e) => { const el = e.target.closest && e.target.closest('.invalid, label.invalid'); if (el) el.classList.remove('invalid'); });
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.classList && t.classList.contains('invalid') && t.value) t.classList.remove('invalid');
  if (t.id === 'cConsent' && t.checked) t.closest('label').classList.remove('invalid');
});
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
    msg.textContent = `Quote ${out.number} received. ` + (out.emailed ? 'Your proof sheet has been emailed to you.' : 'We will email your proof sheet shortly.') +
      (out.jobId ? ' It is saved in your account under Open job.' : ' Create an account next time to track your orders.');
    if (out.jobId) { try { const r = await api('GET', `/jobs/${out.jobId}`); setCurrentJob(r.job); } catch (e) { /* ignore */ } }
    else { items = []; currentJob = null; saveItems(true); }
    jobDirty = false; saveItems(true); renderList();
  } catch (ex) {
    msg.className = 'msg err'; msg.textContent = ex.message + ' Your list is saved; please correct it or try again.';
  } finally { btn.disabled = false; btn.textContent = 'Submit quote request'; }
}

/* ===================================================================
   KEEP THE PREVIEW IN VIEW
   Any change on the left scrolls the right-hand column back to the preview (wide screens only;
   on phones the page is one column and jumping to the preview would interrupt typing).
   =================================================================== */
const wideScreen = window.matchMedia('(min-width: 901px)');
let flashTimer = null;
function revealPreview() {
  if (!wideScreen.matches) return;
  const side = $('side'), card = $('previewCard');
  const s = side.getBoundingClientRect(), c = card.getBoundingClientRect();
  if (c.top >= s.top - 1 && c.bottom <= s.bottom + 1) return;            // already fully visible
  side.scrollTo({ top: Math.max(0, side.scrollTop + (c.top - s.top) - 4), behavior: 'smooth' });
  card.classList.remove('flash'); void card.offsetWidth; card.classList.add('flash');
  clearTimeout(flashTimer); flashTimer = setTimeout(() => card.classList.remove('flash'), 900);
}
function watchDesignChanges() {
  const ctl = $('controls');
  const go = () => requestAnimationFrame(revealPreview);
  ctl.addEventListener('input', go);
  ctl.addEventListener('change', go);
  ctl.addEventListener('click', (e) => { if (e.target.closest('.swatch, [data-rmfile], .tabs label, #addLine, [data-rm]')) go(); });
}

/* ===================================================================
   FILE UPLOADS (logo / artwork, reference photo)
   =================================================================== */
async function fileAspect(file) {
  const isSvg = /svg/i.test(file.type) || /\.svg$/i.test(file.name);
  if (isSvg) {
    const t = await file.text();
    const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(t);
    if (vb && +vb[2] > 0) return +vb[1] / +vb[2];
    const w = /<svg[^>]*\swidth\s*=\s*["']([\d.]+)/i.exec(t), h = /<svg[^>]*\sheight\s*=\s*["']([\d.]+)/i.exec(t);
    return w && h && +h[1] > 0 ? +w[1] / +h[1] : 1;
  }
  if (/pdf/i.test(file.type) || /\.pdf$/i.test(file.name)) return 2;
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img.naturalHeight ? img.naturalWidth / img.naturalHeight : 1); };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(1); };
    img.src = url;
  });
}
async function uploadFile(file, purpose) {
  if (file.size > 10 * 1024 * 1024) throw new Error('That file is larger than 10 MB.');
  const r = await fetch(`/api/uploads?purpose=${purpose}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) }, body: file });
  let out = {};
  try { out = await r.json(); } catch (e) { /* not JSON */ }
  if (!r.ok) throw new Error(out.error || (r.status === 413 ? 'That file is larger than 10 MB.' : `Upload failed (${r.status}).`));
  return out;
}
function showFileChip(elId, f, key, error) {
  const el = $(elId);
  if (!f && !error) { el.classList.add('hide'); el.innerHTML = ''; return; }
  el.classList.remove('hide');
  if (error) { el.innerHTML = `<span class="err">${esc(error)}</span>`; return; }
  const previewable = f.kind === 'image' || f.kind === 'vector' || (key === 'refPhoto' && !/\.heic$/i.test(f.name));
  el.innerHTML = `${previewable ? `<img src="/api/uploads/${esc(f.id)}" alt="">` : `<span class="ic">${esc((f.name.split('.').pop() || 'FILE').toUpperCase())}</span>`}
    <span class="nm" title="${esc(f.name)}">${esc(f.name)}</span><button type="button" class="sm" data-rmfile="${key}">Remove</button>`;
  el.querySelector('[data-rmfile]').addEventListener('click', () => { state[key] = null; syncForm(); render(); });
}
function setupDrop(dropId, inputId, purpose, key, chipId) {
  const drop = $(dropId), input = $(inputId);
  const take = async (file) => {
    if (!file) return;
    drop.classList.add('busy');
    try {
      const aspect = purpose === 'logo' ? await fileAspect(file) : undefined;
      const up = await uploadFile(file, purpose);
      state[key] = purpose === 'logo' ? { id: up.id, name: up.name, kind: up.kind, aspect } : { id: up.id, name: up.name };
      syncForm(); render(); revealPreview();
    } catch (err) { showFileChip(chipId, null, key, err.message); }
    finally { drop.classList.remove('busy'); input.value = ''; }
  };
  drop.addEventListener('click', () => input.click());
  drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  input.addEventListener('change', () => take(input.files[0]));
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => take(e.dataTransfer.files[0]));
}

/* ===================================================================
   INIT
   =================================================================== */
function init() {
  buildSelects(); bindControls(); loadItems(); loadJobLocal(); loadConfig(); initAccount();
  applyUnits(); renderList(); ensureFont();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { render(); renderList(); });
  $('btnAdd').addEventListener('click', addItems);
  $('btnCancelEdit').addEventListener('click', () => { editId = null; state = clone(DEFAULT); syncForm(); render(); });
  $('btnReset').addEventListener('click', () => { editId = null; state = clone(DEFAULT); syncForm(); render(); $('warn').textContent = ''; });
  $('btnClear').addEventListener('click', () => { if (items.length && confirm('Remove all items from the list?')) { items = []; saveItems(); renderList(); } });
  watchDesignChanges();
  setupDrop('logoDrop', 'logoFile', 'logo', 'logo', 'logoInfo');
  setupDrop('refDrop', 'refFile', 'ref', 'refPhoto', 'refInfo');
  // Dropping a file anywhere else on the page shouldn't navigate away from the design.
  ['dragover', 'drop'].forEach((ev) => window.addEventListener(ev, (e) => { if (!e.target.closest || !e.target.closest('.drop')) e.preventDefault(); }));
  $('unitsMM').addEventListener('change', () => { units = $('unitsMM').checked ? 'mm' : 'in'; applyUnits(); });
  $('btnProof').addEventListener('click', proofSheet);
  // "Needed by": open the calendar when the box is clicked, not only on the small icon.
  const nb = $('aNeededBy');
  nb.min = new Date().toISOString().slice(0, 10);
  nb.addEventListener('click', () => { try { nb.showPicker(); } catch (e) { /* older browsers: native behaviour */ } });
  $('btnExport').addEventListener('click', exportCSV);
  $('btnTemplate').addEventListener('click', () => download('lamacoid-template.csv', CSV_HEAD.join(',') + '\r\n"MAIN PANEL|480V",3,1,1,"White / Black",0.051,2,"MCC-01"', 'text/csv'));
  $('btnImport').addEventListener('click', () => $('fileImport').click());
  $('fileImport').addEventListener('change', (e) => { const f = e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => importCSV(String(r.result)); r.readAsText(f); e.target.value = ''; });
  document.querySelectorAll('input[name=deliv]').forEach((el) => el.addEventListener('change', () => $('shipFields').classList.toggle('hide', el.value !== 'ship' || !el.checked)));
  $('quoteForm').addEventListener('submit', submitQuote);
}
init();
