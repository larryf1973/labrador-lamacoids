/*
 * Shared tag geometry: colours, layout and SVG drawing. ONE copy, used by both
 *   - the browser preview  (loaded as /geometry.js, exposed as window.LamGeo)
 *   - the server           (require('../public/geometry.js') in src/engine.js)
 * so the preview, the price and the PDF proof always agree. All dimensions are inches.
 *
 * Text measurement differs by side (canvas in the browser, the font file on the server), so
 * layout() takes a metrics object { cap, width(text) } and a font { fam, w } from the caller.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LamGeo = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MM = 25.4;

  /* Stock two-ply laminate: face colour / engraved (core) colour. Edit to match your stock. */
  const COMBOS = {
    'White / Black': ['#f5f5f2', '#111111'],
    'Black / White': ['#141414', '#f5f5f2'],
    'Red / White': ['#c8102e', '#ffffff'],
    'Yellow / Black': ['#f2c500', '#111111'],
    'Blue / White': ['#0057b8', '#ffffff'],
    'Green / White': ['#00843d', '#ffffff']
  };

  /*
   * Push-button / pilot-light holes, in mm. Hole sizes follow common 22 mm and 30 mm operator
   * panel cut-outs. The anti-rotation key (notch at 12 o'clock) sizes are TYPICAL VALUES ONLY:
   * confirm against the manufacturer's cut-out drawing for the operators being used.
   */
  const RING_BUTTONS = {
    22: { hole: 22.5, keyW: 3.2, keyD: 1.7 },
    30: { hole: 30.5, keyW: 4.8, keyD: 3.2 }
  };
  const RING_ROUND_MM = [60, 90];
  const RING_PRESETS = ['START', 'STOP', 'RESET', 'RUN', 'JOG', 'ON', 'OFF', 'AUTO', 'MANUAL', 'HAND',
    'OPEN', 'CLOSE', 'FORWARD', 'REVERSE', 'UP', 'DOWN', 'RAISE', 'LOWER', 'IN', 'OUT', 'FAST', 'SLOW',
    'TEST', 'LAMP TEST', 'ALARM', 'SILENCE', 'ACKNOWLEDGE', 'FAULT', 'READY', 'POWER ON', 'ENABLE',
    'EMERGENCY STOP'];

  /* Tie-wrap (cable tie) sizes: [label, width in, thickness in]. Nominal; slot clearance is added. */
  const TIE_PRESETS = [
    ['Miniature (2.5 mm / 0.10")', 0.10, 0.04],
    ['Intermediate (3.6 mm / 0.14")', 0.14, 0.045],
    ['Standard (4.8 mm / 0.19")', 0.19, 0.05],
    ['Heavy duty (7.6 mm / 0.30")', 0.30, 0.07],
    ['Extra heavy (8.9 mm / 0.35")', 0.35, 0.08]
  ];
  const TIE_CLEAR_LEN = 1 / 32;     // added to tie width  -> slot length
  const TIE_CLEAR_WID = 1 / 64;     // added to tie thickness -> slot width
  const TIE_MIN_WID = 1 / 16;       // narrowest practical slot
  const TIE_EDGE = 0.125;           // plate edge to slot
  const TIE_BRIDGE = 0.15;          // material between the two slots at each end

  /* Blind rivets: nominal diameter (in) -> drilled hole (in), using the usual clearance drill sizes. */
  const RIVETS = {
    '0.09375': { label: '3/32" (2.4 mm)', hole: 0.096 },   // #41 drill
    '0.125': { label: '1/8" (3.2 mm)', hole: 0.1285 },     // #30 drill
    '0.15625': { label: '5/32" (4.0 mm)', hole: 0.159 },   // #21 drill
    '0.1875': { label: '3/16" (4.8 mm)', hole: 0.191 }     // #11 drill
  };
  /** Hole diameter for screw or rivet mounting; 0 when the tag has no round mounting holes. */
  function holeDiaOf(d) {
    if (d.mount === 'rivets') return (RIVETS[String(d.rivet)] || RIVETS['0.125']).hole;
    if (d.mount === 'holes') return d.holeDia;
    return 0;
  }
  const hasHoles = (d) => (d.mount === 'holes' || d.mount === 'rivets') && d.holes > 0;
  /** Customer-facing colour name: letter colour on face colour, e.g. "Black on White". */
  function comboLabel(key) { const [face, letters] = String(key).split(' / '); return letters ? `${letters} on ${face}` : String(key); }

  const TYPE_NAMES = { nameplate: 'Panel tag / nameplate', pipe: 'Pipe label', valve: 'Valve tag', ring: 'Ring tag (push-button / light)' };

  /*
   * Pipe labels: nominal pipe size -> actual outside diameter (in), per ASME B36.10M.
   * Suggested size follows the ASME A13.1 (2020/2023) table of letter height and colour-field length
   * by outside diameter of pipe or covering. Label height is not set by ASME; we suggest 2 x letter height.
   */
  const PIPE_NPS = [['1/2', 0.840], ['3/4', 1.050], ['1', 1.315], ['1-1/4', 1.660], ['1-1/2', 1.900], ['2', 2.375], ['2-1/2', 2.875],
    ['3', 3.500], ['4', 4.500], ['5', 5.563], ['6', 6.625], ['8', 8.625], ['10', 10.750], ['12', 12.750], ['14', 14.000], ['16', 16.000]];
  const ASME_A131 = [   // [max OD in (inclusive), colour-field length in, letter height in]
    [1.375, 8, 0.5], [2.4375, 8, 0.75], [6.75, 12, 1.25], [10, 24, 2.5], [Infinity, 32, 3.5]];
  /** Suggested pipe label for a nominal size and insulation thickness (in). */
  function pipeSuggestion(nps, insul = 0) {
    const row = PIPE_NPS.find((r) => r[0] === nps);
    if (!row) return null;
    const od = row[1] + 2 * Math.max(0, insul || 0);
    const [, length, letter] = ASME_A131.find((r) => od <= r[0] + 1e-9);
    return { od, length, letter, height: Math.ceil(letter * 2 * 8) / 8, tagRecommended: od < 0.75 };
  }

  /* Per-line text styles (panel tags and pipe labels). */
  const ITALIC_SLANT = Math.tan(12 * Math.PI / 180);   // synthetic oblique, same on screen, proof and laser
  const INV_PAD_X = 0.35, INV_PAD_Y = 0.35;            // inverted box padding, in cap heights
  const UL_OFFSET = 0.14, UL_THICK = 0.08;             // underline position/thickness, in cap heights

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f4 = (n) => (+n).toFixed(4);
  let uid = 0;

  function activeLines(d) {
    const src = d.type === 'valve'
      ? [{ text: d.vTop, scale: 1 }, { text: d.vNum, scale: 2 }, { text: d.vBot, scale: 1 }]
      : d.type === 'ring' ? [{ text: d.rTop, scale: 1, pos: 'top' }, { text: d.rBot, scale: 1, pos: 'bot' }]
        : (d.lines || []);
    return src.filter((l) => l.text && String(l.text).trim())
      .map((l) => ({ text: d.caps || d.type === 'valve' ? String(l.text).toUpperCase() : String(l.text), scale: l.scale, pos: l.pos,
        b: !!l.b, i: !!l.i, u: !!l.u, inv: !!l.inv }));
  }

  /** Tie-wrap slot size for this design. */
  function tieSlot(d) {
    return { len: d.tieW + TIE_CLEAR_LEN, wid: Math.max(TIE_MIN_WID, d.tieT + TIE_CLEAR_WID) };
  }
  /**
   * Slot centre positions. tieX = left/right edge to slot centre, tieY = top/bottom edge to slot centre
   * (valve tags: top edge only). 0 or blank = automatic: 1/8" from the side edges, pair centred on the height.
   */
  function tiePos(d, W, H) {
    const s = tieSlot(d);
    const autoY = d.type === 'valve' ? TIE_EDGE + s.wid / 2 : H / 2 - TIE_BRIDGE / 2 - s.wid / 2;
    return { cx: d.tieX > 0 ? d.tieX : TIE_EDGE + s.len / 2, cy: d.tieY > 0 ? d.tieY : autoY, autoX: !(d.tieX > 0), autoY: !(d.tieY > 0) };
  }
  /** Slot rectangles {x,y,w,h}. Plates: a pair at each end (tie passes behind the plate and over the bridge). Valve: one slot at the top. */
  function tieSlots(d, W, H) {
    const s = tieSlot(d), p = tiePos(d, W, H);
    const rect = (cx, cy) => ({ x: cx - s.len / 2, y: cy - s.wid / 2, w: s.len, h: s.wid });
    if (d.type === 'valve') return [rect(W / 2, p.cy)];
    const out = [];
    [p.cx, W - p.cx].forEach((cx) => [p.cy, H - p.cy].forEach((cy) => out.push(rect(cx, cy))));
    return out;
  }

  const GAP = 0.4;
  const LOGO_PLATE = { s: 0.28, m: 0.4, l: 0.55 };   // logo height as a share of the tag's usable height
  const LOGO_LETTER = { s: 1.5, m: 2.5, l: 4 };       // in letter-height mode: logo height in letter heights

  function ringLayout(d, m, font) {
    const b = RING_BUTTONS[d.button], hr = b.hole / 2 / MM, kd = d.keyed ? b.keyD / MM : 0, g = 0.06;
    let ls = activeLines(d);
    const placeholder = !ls.length;
    if (placeholder) ls = [{ text: 'START', scale: 1, pos: 'top' }];
    const round = d.ringShape === 'round';
    const W = round ? d.ringMM / MM : d.w, H = round ? d.ringMM / MM : d.h, cx = W / 2, cy = H / 2;
    const top = ls.find((l) => l.pos === 'top'), bot = ls.find((l) => l.pos === 'bot');
    const kw = (l) => (l ? m.width(l.text) / m.cap : 0);
    const kT = kw(top), kB = kw(bot);
    let C, lines;
    if (round) {
      // Circular text: top line reads clockwise over the hole, bottom line reads left-to-right under it.
      const R = W / 2, ro = R - Math.max(0.06, 0.05 * W);
      const riT = hr + kd + g, riB = hr + g;
      const bandT = ro - riT, bandB = ro - riB;
      const ANG = (top && bot ? 150 : 170) * Math.PI / 180;   // max arc each line may use
      const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
      // The bottom line's caps point inward, where the circle is shorter, so its letters get extra
      // spacing (fraction f of the text width) to stop them crowding. f depends on C, so iterate.
      let f = 0, rT = 0, rB = 0;
      for (let i = 0; i < 8; i++) {
        const kBe = kB * (1 + f);
        // Largest cap height each line allows (kept to 60% of its band so letters don't touch the edges).
        const capT = top ? Math.min(0.6 * bandT, ro - Math.max(riT, ro / (1 + ANG / kT))) : Infinity;
        const capB = bot ? Math.min(0.6 * bandB, ANG * ro / (kBe + ANG / 2), ro - riB) : Infinity;
        C = Math.max(0, Math.min(capT, capB));
        rT = clamp(riT + (bandT - C) / 2, top ? kT * C / ANG : 0, ro - C);         // top baseline; caps point outward
        rB = clamp(riB + (bandB - C) / 2 + C, bot ? kBe * C / ANG + C / 2 : 0, ro); // bottom baseline; caps point inward
        const fn = bot && rB > C ? (C / 2) / (rB - C) : 0;
        if (Math.abs(fn - f) < 1e-4) break;
        f = fn;
      }
      const nB = bot ? Math.max(1, [...bot.text].length - 1) : 1;
      lines = ls.map((l) => ({ text: l.text, fs: C / m.cap, ls: l.pos === 'bot' ? f * kB * C / nB : 0, arc: { r: l.pos === 'bot' ? rB : rT, dir: l.pos } }));
    } else {
      const mx = Math.max(0.0625, 0.06 * W), my = Math.max(0.0625, 0.06 * H);
      const kW = Math.max(kT, kB);
      C = Math.max(0, Math.min((W - 2 * mx) / kW, H / 2 - hr - kd - g - my, H / 2 - hr - g - my));
      lines = ls.map((l) => ({ text: l.text, fs: C / m.cap, y: l.pos === 'bot' ? cy + hr + g + C : cy - hr - kd - g }));
    }
    return { W, H, C, lines, x: cx, anchor: 'middle', font, arrow: 'none', arrowLen: 0, holeX: 0, placeholder, mx: 0, fits: C > 0, ring: { cx, cy, r: hr, keyed: !!d.keyed, keyW: b.keyW / MM, keyD: kd } };
  }

  /**
   * Lay out a design. m = { cap, width(text) } for the design's font; font = { fam, w }.
   * boldOf() (optional) returns { m, font } for the bold weight of the same family, or null if none.
   */
  function layout(d, m, font, boldOf) {
    // Valve and ring tags have one Bold switch for all their text.
    if ((d.type === 'valve' || d.type === 'ring') && d.boldAll && boldOf) { const bo = boldOf(); if (bo) { m = bo.m; font = bo.font; } }
    if (d.type === 'ring') return ringLayout(d, m, font);
    let ls = activeLines(d);
    const placeholder = !ls.length;
    if (placeholder) ls = [{ text: 'YOUR TEXT', scale: 1 }];
    const bold = boldOf ? boldOf() : null;
    const face = (l) => (l.b && bold ? bold : { m, font });
    const n = ls.length;
    const padY = (l) => (l.inv ? 2 * INV_PAD_Y * l.scale : 0);
    // width of each line in cap heights (of the base font): text + italic overhang + invert padding
    const kw = ls.map((l) => l.scale * (face(l).m.width(l.text) / m.cap + (l.i ? ITALIC_SLANT : 0) + (l.inv ? 2 * INV_PAD_X : 0)));
    const kH = ls.reduce((s, l) => s + l.scale + padY(l), 0) + (n - 1) * GAP;
    const kW = Math.max(...kw);
    const isValve = d.type === 'valve';
    const tie = d.mount === 'tie', screws = hasHoles(d), hd = holeDiaOf(d);
    const slot = tie ? tieSlot(d) : null;
    const tieCX = tie ? (d.tieX > 0 ? d.tieX : TIE_EDGE + slot.len / 2) : 0;
    const holeX = isValve ? 0 : screws ? d.inset + hd / 2 + 0.06 : tie ? tieCX + slot.len / 2 + 0.06 : 0;
    const arrow = d.type === 'pipe' ? d.arrow : 'none';
    const hasL = arrow === 'left' || arrow === 'both', hasR = arrow === 'right' || arrow === 'both';
    let W, H, C, mx, my, arrowLen = 0, resL, resR, top, availW, availH;
    // Logo / artwork above or below the text (panel tags and pipe labels).
    const logo = !isValve && d.logo && d.logo.id ? d.logo : null;
    const aspect = logo ? (logo.aspect || 2) : 1;
    let logoH = 0, logoW = 0, logoGap = 0;

    if (isValve) {
      W = H = d.dia;
      const k = { round: 0.62, octagon: 0.7, square: 0.86 }[d.shape] || 0.7;
      const holeZone = screws ? d.inset + hd / 2 + 0.05 : tie ? (d.tieY > 0 ? d.tieY : TIE_EDGE + slot.wid / 2) + slot.wid / 2 + 0.06 : 0;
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
      if (logo) { logoH = LOGO_LETTER[d.logoSize] * C; logoW = logoH * aspect; logoGap = 0.5 * C; }
      W = Math.max(0.5, d.minW || 0, Math.ceil((Math.max(kW * C, logoW) + resL + resR) * 16) / 16);
      H = Math.max(0.5, d.minH || 0, Math.ceil((kH * C + logoH + logoGap + 2 * my) * 16) / 16);
      if (tie) H = Math.max(H, Math.ceil((d.tieY > 0 ? 2 * d.tieY + slot.wid + 0.1 : 2 * slot.wid + TIE_BRIDGE + 0.16) * 16) / 16);
      availW = W - resL - resR; availH = H - 2 * my; top = my;
    } else {
      W = d.w; H = d.h;
      mx = Math.max(0.0625, 0.06 * W); my = Math.max(0.0625, 0.1 * H);
      arrowLen = arrow !== 'none' ? Math.min(0.9 * H, 0.3 * W) : 0;
      resL = Math.max(mx, holeX) + (hasL ? arrowLen + 0.1 : 0);
      resR = Math.max(mx, holeX) + (hasR ? arrowLen + 0.1 : 0);
      availW = W - resL - resR; availH = H - 2 * my; top = my;
      if (logo) {
        logoGap = Math.max(0.04, 0.06 * availH);
        logoW = Math.min(availW, availH * LOGO_PLATE[d.logoSize] * aspect);
        logoH = logoW / aspect;
      }
      C = Math.max(0.01, Math.min(availW / kW, (availH - logoH - logoGap) / kH));
    }
    const blockH = kH * C;
    const groupH = blockH + logoH + logoGap;
    const start = top + (availH - groupH) / 2;
    let y = logo && d.logoPos === 'above' ? start + logoH + logoGap : start;
    const x = d.align === 'left' ? resL : d.align === 'right' ? W - resR : resL + availW / 2;
    const lines = ls.map((l) => {
      const cap = l.scale * C, f = face(l);
      if (l.inv) y += INV_PAD_Y * cap;
      const tw = l.scale * C * f.m.width(l.text) / m.cap;             // text advance width (in)
      const o = { text: l.text, fs: cap / m.cap, y: y + cap, cap, tw, b: l.b && !!bold, i: l.i, u: l.u, inv: l.inv, font: f.font };
      if (l.inv) {
        const bw = tw + (l.i ? ITALIC_SLANT * cap : 0) + 2 * INV_PAD_X * cap;
        const bx = d.align === 'left' ? x : d.align === 'right' ? x - bw : x - bw / 2;
        o.box = { x: bx, y: y - INV_PAD_Y * cap, w: bw, h: cap * (1 + 2 * INV_PAD_Y) };
        o.tx = d.align === 'left' ? x + INV_PAD_X * cap : d.align === 'right' ? x - INV_PAD_X * cap - (l.i ? ITALIC_SLANT * cap : 0) : x - (l.i ? ITALIC_SLANT * cap / 2 : 0);
        y += INV_PAD_Y * cap;
      } else o.tx = x - (l.i && d.align !== 'left' ? ITALIC_SLANT * cap * (d.align === 'right' ? 1 : 0.5) : 0);
      // underline span (left edge of the text run and its width)
      const left = L_anchor(d.align, o.tx, tw);
      if (l.u) o.ul = { x: left, y: o.y + UL_OFFSET * cap, w: tw, h: UL_THICK * cap };
      y += cap + GAP * C;
      return o;
    });
    const anchor = d.align === 'left' ? 'start' : d.align === 'right' ? 'end' : 'middle';
    const logoBox = logo ? {
      x: d.align === 'left' ? resL : d.align === 'right' ? W - resR - logoW : resL + (availW - logoW) / 2,
      y: d.logoPos === 'above' ? start : start + blockH + logoGap, w: logoW, h: logoH
    } : null;
    return { W, H, C, lines, x, anchor, font, arrow, arrowLen, holeX, placeholder, mx: mx || 0, fits: kW * C <= availW + 1e-6, slot, logo: logoBox };
  }

  const L_anchor = (align, x, w) => (align === 'left' ? x : align === 'right' ? x - w : x - w / 2);

  /** Customer-readable reason the design can't be made, or ''. */
  function fitProblem(d, L, limits) {
    if (L.C < limits.minLetterIn) return `Letters would be ${L.C.toFixed(3)}" high, below the ${limits.minLetterIn}" minimum. Make the tag larger or shorten the text.`;
    if (!L.fits) return 'Text does not fit the tag.';
    if (L.W > limits.maxPlateIn || L.H > limits.maxPlateIn) return `Maximum tag size is ${limits.maxPlateIn}".`;
    if (d.type === 'ring' && d.ringShape === 'rect') {
      const b = RING_BUTTONS[d.button], need = b.hole / MM + (d.keyed ? 2 * b.keyD / MM : 0);
      if (d.w < need + 0.25 || d.h < need + 0.5) return 'Tag is too small for this button size.';
    }
    const hd = holeDiaOf(d);
    if (d.type !== 'ring' && d.type !== 'valve' && hasHoles(d) &&
      (d.inset * 2 + hd > L.W || (d.holes === 4 && d.inset * 2 + hd > L.H))) return `${d.mount === 'rivets' ? 'Rivet' : 'Screw'} holes do not fit this tag size.`;
    if (d.mount === 'tie' && d.type !== 'ring') {
      const s = tieSlot(d), p = tiePos(d, L.W, L.H), EDGE = 0.04, BRIDGE = 0.1;
      if (d.type === 'valve') {
        if (s.len > 0.7 * L.W) return 'Tie-wrap slot is too wide for this valve tag. Use a larger tag or a narrower tie.';
        if (p.cy - s.wid / 2 < EDGE) return 'Tie-wrap slot is too close to the top edge.';
        if (p.cy + s.wid / 2 > L.H / 2) return 'Tie-wrap slot is too far from the top edge (past the middle of the tag).';
      } else {
        if (p.cx - s.len / 2 < EDGE) return 'Tie-wrap slots are too close to the left and right edges.';
        if (2 * (p.cx + s.len / 2) + 0.25 > L.W) return 'Tie-wrap slots do not fit this tag width. Move them closer to the edges or make the tag longer.';
        if (p.cy - s.wid / 2 < EDGE) return 'Tie-wrap slots are too close to the top and bottom edges.';
        if (L.H - 2 * p.cy - s.wid < BRIDGE) return 'Tie-wrap slots at each end would run together. Move them closer to the top and bottom edges or make the tag taller.';
      }
    }
    return '';
  }

  function arrowPoints(xb, aL, cy, H, dir) {
    const hl = 0.45 * aL, hh = 0.3 * H, st = 0.08 * H;
    const p = [[0, -st], [aL - hl, -st], [aL - hl, -hh], [aL, 0], [aL - hl, hh], [aL - hl, st], [0, st]];
    return p.map(([px, py]) => `${f4(dir === 'right' ? xb + px : xb + aL - px)},${f4(cy + py)}`).join(' ');
  }

  /** Button hole outline; keyed holes get a rectangular notch at 12 o'clock. */
  function ringHolePath(rg) {
    const { cx, cy, r } = rg;
    if (!rg.keyed) return `M ${f4(cx - r)} ${f4(cy)} A ${f4(r)} ${f4(r)} 0 1 0 ${f4(cx + r)} ${f4(cy)} A ${f4(r)} ${f4(r)} 0 1 0 ${f4(cx - r)} ${f4(cy)} Z`;
    const hw = rg.keyW / 2, yc = cy - Math.sqrt(r * r - hw * hw), yt = cy - r - rg.keyD;
    return `M ${f4(cx - hw)} ${f4(yc)} L ${f4(cx - hw)} ${f4(yt)} L ${f4(cx + hw)} ${f4(yt)} L ${f4(cx + hw)} ${f4(yc)} A ${f4(r)} ${f4(r)} 0 1 1 ${f4(cx - hw)} ${f4(yc)} Z`;
  }

  /** opts.pt: width/height in points (PDF). opts.faint: draw placeholder text faintly (preview). */
  function plateSVG(d, L, opts = {}) {
    const { W, H } = L, bg = d.bg, fg = d.fg, stroke = 'rgba(0,0,0,.4)', id = 'a' + (++uid);
    const round = (d.type === 'valve' && d.shape === 'round') || (d.type === 'ring' && d.ringShape === 'round');
    let shape;
    if (round) shape = `<circle cx="${W / 2}" cy="${H / 2}" r="${W / 2 - 0.006}" fill="${bg}" stroke="${stroke}" stroke-width="0.012"/>`;
    else if (d.type === 'valve' && d.shape === 'octagon') {
      const c = (W - W / (1 + Math.SQRT2)) / 2;
      const pts = [[c, 0], [W - c, 0], [W, c], [W, H - c], [W - c, H], [c, H], [0, H - c], [0, c]].map((p) => p.map(f4).join(',')).join(' ');
      shape = `<polygon points="${pts}" fill="${bg}" stroke="${stroke}" stroke-width="0.012"/>`;
    } else {
      const r = d.type === 'valve' ? 0 : d.radius || 0;
      shape = `<rect x="0.006" y="0.006" width="${f4(W - 0.012)}" height="${f4(H - 0.012)}" rx="${r}" fill="${bg}" stroke="${stroke}" stroke-width="0.012"/>`;
    }
    const cut = 'fill="#dfe3e8" stroke="rgba(0,0,0,.5)" stroke-width="0.01"';
    let holes = '';
    if (d.type !== 'ring' && hasHoles(d)) {
      const hd = holeDiaOf(d);
      const hc = d.type === 'valve' ? [[W / 2, d.inset]]
        : d.holes === 2 ? [[d.inset, H / 2], [W - d.inset, H / 2]]
          : [[d.inset, d.inset], [W - d.inset, d.inset], [d.inset, H - d.inset], [W - d.inset, H - d.inset]];
      holes = hc.map(([cx, cy]) => `<circle cx="${f4(cx)}" cy="${f4(cy)}" r="${f4(hd / 2)}" ${cut}/>`).join('');
    }
    if (d.type !== 'ring' && d.mount === 'tie') {
      holes += tieSlots(d, W, H).map((s) => `<rect x="${f4(s.x)}" y="${f4(s.y)}" width="${f4(s.w)}" height="${f4(s.h)}" rx="${f4(s.h / 2)}" ${cut}/>`).join('');
    }
    if (L.ring) holes += `<path d="${ringHolePath(L.ring)}" ${cut}/>`;

    const op = L.placeholder && opts.faint ? ' opacity="0.35"' : '';
    const fam = `${esc(L.font.fam)}, sans-serif`;
    let defs = '', txt = '';
    L.lines.forEach((l, i) => {
      const common = `font-family="${fam}" font-weight="${L.font.w}" font-size="${f4(l.fs)}" fill="${fg}"${op}`;
      if (l.arc) {
        const { r } = l.arc, cx = W / 2, cy = H / 2, sweep = l.arc.dir === 'bot' ? 0 : 1;
        defs += `<path id="${id}p${i}" d="M ${f4(cx - r)} ${f4(cy)} A ${f4(r)} ${f4(r)} 0 0 ${sweep} ${f4(cx + r)} ${f4(cy)}" fill="none"/>`;
        txt += `<text ${common}${l.ls ? ` letter-spacing="${f4(l.ls)}"` : ''}><textPath href="#${id}p${i}" startOffset="50%" text-anchor="middle">${esc(l.text)}</textPath></text>`;
      } else {
        const lf = l.font || L.font;
        const ink = l.inv ? bg : fg;
        if (l.box) txt += `<rect x="${f4(l.box.x)}" y="${f4(l.box.y)}" width="${f4(l.box.w)}" height="${f4(l.box.h)}" fill="${fg}"${op}/>`;
        const slant = l.i ? ` transform="matrix(1 0 ${f4(-ITALIC_SLANT)} 1 ${f4(ITALIC_SLANT * l.y)} 0)"` : '';
        txt += `<text x="${f4(l.tx ?? L.x)}" y="${f4(l.y)}" text-anchor="${L.anchor}" font-family="${esc(lf.fam)}, sans-serif" font-weight="${lf.w}" font-size="${f4(l.fs)}" fill="${ink}"${op}${slant}>${esc(l.text)}</text>`;
        if (l.ul) txt += `<rect x="${f4(l.ul.x)}" y="${f4(l.ul.y)}" width="${f4(l.ul.w)}" height="${f4(l.ul.h)}" fill="${ink}"${op}/>`;
      }
    });
    // Logo: shown "as engraved" (one colour, the letter colour) by default; 'placeholder' draws a labelled box.
    let logoSvg = '';
    if (L.logo && d.logo) {
      const b = L.logo, mode = opts.logoMode || 'engraved';
      const box = `x="${f4(b.x)}" y="${f4(b.y)}" width="${f4(b.w)}" height="${f4(b.h)}"`;
      if (mode === 'placeholder' || d.logo.kind === 'pdf') {
        const fs = Math.min(b.h * 0.3, b.w / 6);
        logoSvg = `<rect ${box} fill="none" stroke="${fg}" stroke-width="${f4(Math.max(0.01, b.h / 40))}" stroke-dasharray="${f4(b.h / 10)} ${f4(b.h / 14)}"/>` +
          `<text x="${f4(b.x + b.w / 2)}" y="${f4(b.y + b.h / 2 + fs * 0.35)}" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="${f4(fs)}" fill="${fg}">LOGO</text>`;
      } else if (mode !== 'none') {
        const href = `${opts.uploadBase || '/api/uploads/'}${d.logo.id}`;
        // Composite over white, turn darkness into opacity, then fill with the letter colour.
        defs += `<filter id="${id}lg" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feFlood flood-color="#fff" result="w"/><feComposite in="SourceGraphic" in2="w" operator="over" result="s"/>` +
          `<feColorMatrix in="s" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -0.2126 -0.7152 -0.0722 0 1" result="a"/>` +
          `<feComponentTransfer in="a" result="b"><feFuncA type="linear" slope="1.6" intercept="-0.25"/></feComponentTransfer>` +
          `<feFlood flood-color="${fg}"/><feComposite in2="b" operator="in"/></filter>`;
        logoSvg = `<image href="${href}" ${box} preserveAspectRatio="xMidYMid meet"${mode === 'engraved' ? ` filter="url(#${id}lg)"` : ''}/>`;
      }
    }
    let arr = '';
    if (L.arrow !== 'none') {
      const cy = H / 2, edge = Math.max(L.mx, L.holeX);
      if (L.arrow === 'right' || L.arrow === 'both') arr += `<polygon points="${arrowPoints(W - edge - L.arrowLen, L.arrowLen, cy, H, 'right')}" fill="${fg}"/>`;
      if (L.arrow === 'left' || L.arrow === 'both') arr += `<polygon points="${arrowPoints(edge, L.arrowLen, cy, H, 'left')}" fill="${fg}"/>`;
    }
    const wa = opts.pt ? W * 72 : `${W}in`, ha = opts.pt ? H * 72 : `${H}in`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f4(W)} ${f4(H)}" width="${wa}" height="${ha}">${defs ? '<defs>' + defs + '</defs>' : ''}${shape}${logoSvg}${txt}${arr}${holes}</svg>`;
  }

  /*
   * Drawing scale for a tag on a letter page: 1:1 when it fits, otherwise the next standard
   * reduction (1:1.25, 1:1.5, 1:2, 1:2.5 ...) that fits. Used by the PDF proof and the browser draft proof.
   */
  const STD_SCALES = [1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12.5, 15, 20, 25, 50];
  function drawingScale(wIn, hIn, maxWIn, maxHIn) {
    const fit = Math.min(maxWIn / wIn, maxHIn / hIn);
    if (fit >= 1) return { scale: 1, ratio: 1 };
    const ratio = STD_SCALES.find((n) => 1 / n <= fit + 1e-9) || Math.ceil(1 / fit);
    return { scale: 1 / ratio, ratio };
  }
  const ratioText = (n) => `1:${Number.isInteger(n) ? n : n.toFixed(2).replace(/0+$/, '')}`;
  /** Caption for a drawing at this scale. */
  const scaleNote = (s) => (s.scale < 1
    ? `Scale ${ratioText(s.ratio)} (${+(s.scale * 100).toFixed(1)}% of actual size): too large for letter paper at full size. Do not measure this drawing; use the dimensions given.`
    : 'Scale 1:1 (actual size). Print at 100% / "Actual size", not "Fit to page".');

  return { MM, drawingScale, ratioText, scaleNote, tiePos, PIPE_NPS, pipeSuggestion, ITALIC_SLANT, COMBOS, RIVETS, holeDiaOf, comboLabel, RING_BUTTONS, RING_ROUND_MM, RING_PRESETS, TIE_PRESETS, TYPE_NAMES, esc, activeLines, tieSlot, tieSlots, layout, fitProblem, plateSVG };
});
