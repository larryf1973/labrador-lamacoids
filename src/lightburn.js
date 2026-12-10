'use strict';
/*
 * Production SVG for LightBurn: an order's tags nested on a laser sheet, in millimetres.
 *   - Engrave: black (#000000) filled shapes. Text is converted to outlines, so no fonts are needed.
 *   - Cut:     red (#FF0000) hairlines. Outside cut, screw/rivet holes, tie-wrap slots and button holes.
 *   - Logo placeholder (PDF artwork the server can't convert): blue (#0000FF) dashed box. Set that
 *     layer to "Output: off" in LightBurn and import the artwork into the box by hand.
 * Each tag is repeated by its quantity. Tags that don't fit go on further sheets.
 */
const geo = require('../public/geometry.js');
const fonts = require('./fonts');

const MM = 25.4;
const ENGRAVE = '#000000', CUT = '#FF0000', GUIDE = '#0000FF';
const HAIR = 0.1;                     // mm
const n = (v) => +(+v).toFixed(3);
const esc = geo.esc;

// ---------- shapes (all arguments in mm) ----------
function roundRectPath(x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  if (!r) return `M${n(x)} ${n(y)}H${n(x + w)}V${n(y + h)}H${n(x)}Z`;
  return `M${n(x + r)} ${n(y)}H${n(x + w - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + w)} ${n(y + r)}V${n(y + h - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + w - r)} ${n(y + h)}` +
    `H${n(x + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x)} ${n(y + h - r)}V${n(y + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + r)} ${n(y)}Z`;
}
const circlePath = (cx, cy, r) => `M${n(cx - r)} ${n(cy)}A${n(r)} ${n(r)} 0 1 0 ${n(cx + r)} ${n(cy)}A${n(r)} ${n(r)} 0 1 0 ${n(cx - r)} ${n(cy)}Z`;
function keyedHolePath(cx, cy, r, kw, kd) {
  const hw = kw / 2, yc = cy - Math.sqrt(r * r - hw * hw), yt = cy - r - kd;
  return `M${n(cx - hw)} ${n(yc)}L${n(cx - hw)} ${n(yt)}L${n(cx + hw)} ${n(yt)}L${n(cx + hw)} ${n(yc)}A${n(r)} ${n(r)} 0 1 1 ${n(cx - hw)} ${n(yc)}Z`;
}
function arrowPath(xb, aL, cy, H, dir) {
  const hl = 0.45 * aL, hh = 0.3 * H, st = 0.08 * H;
  const p = [[0, -st], [aL - hl, -st], [aL - hl, -hh], [aL, 0], [aL - hl, hh], [aL - hl, st], [0, st]];
  return 'M' + p.map(([px, py]) => `${n(dir === 'right' ? xb + px : xb + aL - px)} ${n(cy + py)}`).join('L') + 'Z';
}

// ---------- text to outlines ----------
function glyphRun(font, text, fsMM, letterSpacingMM = 0) {
  const run = font.layout(text);
  const k = fsMM / font.unitsPerEm;
  let x = 0;
  const glyphs = run.glyphs.map((g, i) => {
    const pos = run.positions[i], adv = pos.xAdvance * k;
    const o = { g, x: x + pos.xOffset * k, y: -pos.yOffset * k, adv };
    x += adv + (i < run.glyphs.length - 1 ? letterSpacingMM : 0);
    return o;
  });
  return { glyphs, width: x, k };
}
/** Straight text: baseline at (x, y) mm, anchor start/middle/end; slant > 0 leans it right (synthetic italic). */
function textPaths(font, text, fsMM, x, y, anchor, slant = 0) {
  const { glyphs, width, k } = glyphRun(font, text, fsMM);
  const x0 = anchor === 'middle' ? x - width / 2 : anchor === 'end' ? x - width : x;
  // x' = k*gx + slant*k*gy (+ offset): font units are y-up, so tops lean right
  return glyphs.map((o) => o.g.path.transform(k, 0, slant * k, -k, x0 + o.x, y + o.y).toSVG()).join('');
}
const keyFor = (f) => Object.keys(fonts.FONTS).find((k) => fonts.FONTS[k].fam === f.fam && fonts.FONTS[k].w === f.w);
/** Text on a circle centred (cx, cy), baseline radius r; 'top' reads clockwise over the top, 'bot' left-to-right under. */
function arcTextPaths(font, text, fsMM, cx, cy, r, dir, lsMM) {
  const { glyphs, width, k } = glyphRun(font, text, fsMM, lsMM);
  const L = Math.PI * r, start = L / 2 - width / 2;
  return glyphs.map((o) => {
    const p = start + o.x + o.adv / 2;
    const phi = dir === 'bot' ? Math.PI - p / r : Math.PI + p / r;
    const rot = dir === 'bot' ? phi - Math.PI / 2 : phi + Math.PI / 2;
    const px = cx + r * Math.cos(phi), py = cy + r * Math.sin(phi);
    const c = Math.cos(rot), s = Math.sin(rot);
    // glyph local: shift left by half its advance, flip y (font units are y-up), then rotate and move onto the arc
    const tx = -o.adv / 2;
    return o.g.path.transform(k * c, k * s, k * s, -k * c, px + c * tx, py + s * tx).toSVG();
  }).join('');
}

// ---------- logo artwork ----------
/** Strip anything executable from customer SVG artwork and return { inner, vb:[x,y,w,h] }. */
function cleanSvg(text) {
  const t = String(text).replace(/<\?xml[^>]*>/gi, '').replace(/<!DOCTYPE[^>]*>/gi, '').replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script[\s\S]*?<\/script\s*>/gi, '').replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '').replace(/(href\s*=\s*["'])\s*(?:javascript|https?):[^"']*/gi, '$1#');
  const open = /<svg\b[^>]*>/i.exec(t);
  if (!open) return null;
  const close = t.lastIndexOf('</svg');
  const inner = t.slice(open.index + open[0].length, close > 0 ? close : undefined);
  let vb = /viewBox\s*=\s*["']([^"']+)["']/i.exec(open[0]);
  vb = vb ? vb[1].trim().split(/[\s,]+/).map(Number) : null;
  if (!vb || vb.length !== 4 || !(vb[2] > 0 && vb[3] > 0)) {
    const w = parseFloat((/\swidth\s*=\s*["']([\d.]+)/i.exec(open[0]) || [])[1]), h = parseFloat((/\sheight\s*=\s*["']([\d.]+)/i.exec(open[0]) || [])[1]);
    vb = [0, 0, w > 0 ? w : 100, h > 0 ? h : 100];
  }
  return { inner, vb };
}
function logoMarkup(d, box, loadUpload) {
  const x = box.x * MM, y = box.y * MM, w = box.w * MM, h = box.h * MM;
  const file = loadUpload ? loadUpload(d.logo.id) : null;
  const placeholder = (why) => ({
    svg: `<g id="logo-placeholder"><rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="none" stroke="${GUIDE}" stroke-width="${HAIR}" stroke-dasharray="1.5 1"/></g>`,
    note: why
  });
  if (!file) return placeholder('logo file missing');
  if (file.ext === 'svg') {
    const s = cleanSvg(file.data.toString('utf8'));
    if (!s) return placeholder('logo SVG could not be read');
    const [vx, vy, vw, vh] = s.vb, sc = Math.min(w / vw, h / vh);
    const ox = x + (w - vw * sc) / 2 - vx * sc, oy = y + (h - vh * sc) / 2 - vy * sc;
    return { svg: `<g id="logo" transform="matrix(${n(sc)} 0 0 ${n(sc)} ${n(ox)} ${n(oy)})">${s.inner}</g>`, note: 'vector logo placed in its own colours: check its layers' };
  }
  if (file.ext === 'png' || file.ext === 'jpg') {
    return { svg: `<image id="logo" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" preserveAspectRatio="xMidYMid meet" href="data:${file.mime};base64,${file.data.toString('base64')}"/>`, note: 'raster logo: set its layer to Image mode' };
  }
  return placeholder(`${file.ext.toUpperCase()} artwork must be imported by hand`);
}

// ---------- one tag ----------
/** Returns { cut, engrave, extra, notes } markup for a tag with its top-left at (0,0), in mm. */
function tagMarkup(d, L, loadUpload) {
  const W = L.W * MM, H = L.H * MM;
  const cut = [], engrave = [], extra = [], notes = [];
  const round = (d.type === 'valve' && d.shape === 'round') || (d.type === 'ring' && d.ringShape === 'round');
  if (round) cut.push(circlePath(W / 2, H / 2, W / 2));
  else if (d.type === 'valve' && d.shape === 'octagon') {
    const c = (W - W / (1 + Math.SQRT2)) / 2;
    cut.push('M' + [[c, 0], [W - c, 0], [W, c], [W, H - c], [W - c, H], [c, H], [0, H - c], [0, c]].map(([a, b]) => `${n(a)} ${n(b)}`).join('L') + 'Z');
  } else cut.push(roundRectPath(0, 0, W, H, d.type === 'valve' ? 0 : (d.radius || 0) * MM));

  const hd = geo.holeDiaOf(d) * MM;
  if (d.type !== 'ring' && (d.mount === 'holes' || d.mount === 'rivets') && d.holes > 0) {
    const i = d.inset * MM;
    const pts = d.type === 'valve' ? [[W / 2, i]] : d.holes === 2 ? [[i, H / 2], [W - i, H / 2]] : [[i, i], [W - i, i], [i, H - i], [W - i, H - i]];
    pts.forEach(([cx, cy]) => cut.push(circlePath(cx, cy, hd / 2)));
  }
  if (d.type !== 'ring' && d.mount === 'tie') {
    geo.tieSlots(d, L.W, L.H).forEach((s) => cut.push(roundRectPath(s.x * MM, s.y * MM, s.w * MM, s.h * MM, (s.h * MM) / 2)));
  }
  if (L.ring) {
    const rg = L.ring;
    cut.push(rg.keyed ? keyedHolePath(rg.cx * MM, rg.cy * MM, rg.r * MM, rg.keyW * MM, rg.keyD * MM) : circlePath(rg.cx * MM, rg.cy * MM, rg.r * MM));
  }

  const font = fonts.metrics(d.font).font;
  if (!L.placeholder) {
    L.lines.forEach((l) => {
      if (l.arc) engrave.push(arcTextPaths(font, l.text, l.fs * MM, W / 2, H / 2, l.arc.r * MM, l.arc.dir, (l.ls || 0) * MM));
      else {
        const f = l.font ? fonts.metrics(keyFor(l.font) || d.font).font : font;
        const glyphs = textPaths(f, l.text, l.fs * MM, (l.tx ?? L.x) * MM, l.y * MM, L.anchor, l.i ? geo.ITALIC_SLANT : 0);
        const ul = l.ul ? roundRectPath(l.ul.x * MM, l.ul.y * MM, l.ul.w * MM, l.ul.h * MM, 0) : '';
        // Inverted line: engrave the box and leave the letters (and underline) as face colour.
        if (l.box) extra.push(`<path d="${roundRectPath(l.box.x * MM, l.box.y * MM, l.box.w * MM, l.box.h * MM, 0)}${glyphs}${ul}" fill="${ENGRAVE}" fill-rule="evenodd" stroke="none"/>`);
        else engrave.push(glyphs + ul);
      }
    });
  }
  if (L.arrow && L.arrow !== 'none') {
    const edge = Math.max(L.mx, L.holeX) * MM, aL = L.arrowLen * MM;
    if (L.arrow === 'right' || L.arrow === 'both') engrave.push(arrowPath(W - edge - aL, aL, H / 2, H, 'right'));
    if (L.arrow === 'left' || L.arrow === 'both') engrave.push(arrowPath(edge, aL, H / 2, H, 'left'));
  }
  if (L.logo && d.logo) { const lg = logoMarkup(d, L.logo, loadUpload); extra.push(lg.svg); notes.push(lg.note); }
  return { W, H, cut, engrave, extra, notes };
}

// ---------- nesting ----------
/**
 * evaluated: engine.evaluate() output for the order. sheet: { w, h } in inches.
 * Returns { sheets: [ { svg, count } ], placed, notes, oversize: [itemNumbers] }.
 */
function buildLightBurn({ evaluated, sheet, quoteNumber, loadUpload, gapIn = 0.125, marginIn = 0.25 }) {
  const SW = sheet.w * MM, SH = sheet.h * MM, gap = gapIn * MM, m = marginIn * MM;
  const pieces = [], oversize = [], notes = new Set();
  evaluated.items.forEach((it, idx) => {
    if (!it.ok) return;
    const t = tagMarkup(it.design, it.L, loadUpload);
    t.notes.forEach((x) => notes.add(`Item ${idx + 1}: ${x}`));
    const fitsUp = t.W <= SW - 2 * m && t.H <= SH - 2 * m, fitsTurned = t.H <= SW - 2 * m && t.W <= SH - 2 * m;
    if (!fitsUp && !fitsTurned) { oversize.push(idx + 1); return; }
    const turn = !fitsUp;
    for (let q = 0; q < it.design.qty; q++) pieces.push({ item: idx + 1, combo: it.design.combo, t, turn, w: turn ? t.H : t.W, h: turn ? t.W : t.H });
  });
  // Shelf packing per stock colour (a sheet is one colour): tallest first, left to right,
  // new row when full, new sheet when out of rows.
  pieces.sort((a, b) => b.h - a.h || b.w - a.w || a.item - b.item);
  const sheets = [], combos = [...new Set(pieces.map((p) => p.combo))];
  combos.forEach((combo) => {
    let cur = null, x = 0, y = 0, rowH = 0;
    const newSheet = () => { cur = []; cur.combo = combo; sheets.push(cur); x = m; y = m; rowH = 0; };
    newSheet();
    pieces.filter((p) => p.combo === combo).forEach((p) => {
      if (x + p.w > SW - m + 1e-6) { x = m; y += rowH + gap; rowH = 0; }
      if (y + p.h > SH - m + 1e-6) newSheet();
      cur.push({ ...p, x, y });
      x += p.w + gap; rowH = Math.max(rowH, p.h);
    });
  });

  const out = sheets.filter((s) => s.length).map((list, si) => {
    const groups = list.map((p, k) => {
      const tr = p.turn ? `translate(${n(p.x + p.t.H)} ${n(p.y)}) rotate(90)` : `translate(${n(p.x)} ${n(p.y)})`;
      return `<g id="item${p.item}-${k + 1}" transform="${tr}">` +
        `<path d="${p.t.engrave.join('')}" fill="${ENGRAVE}" stroke="none"/>${p.t.extra.join('')}` +
        `<path d="${p.t.cut.join('')}" fill="none" stroke="${CUT}" stroke-width="${HAIR}"/></g>`;
    }).join('\n');
    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<!-- ${esc(quoteNumber)} sheet ${si + 1} of ${sheets.filter((s) => s.length).length} (${esc(list.combo)} stock): ${list.length} tags on ${sheet.w} x ${sheet.h} in. Black fill = engrave, red line = cut. -->
<svg xmlns="http://www.w3.org/2000/svg" width="${n(SW)}mm" height="${n(SH)}mm" viewBox="0 0 ${n(SW)} ${n(SH)}">
${groups}
</svg>
`;
    return { svg, count: list.length, combo: list.combo };
  });
  return { sheets: out, placed: pieces.length, notes: [...notes], oversize };
}

module.exports = { buildLightBurn, cleanSvg, tagMarkup };
