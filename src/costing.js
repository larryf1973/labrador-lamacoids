/*
 * Back-office job costing: input costs -> cost, suggested price and net price per lamacoid, plus
 * sheet nesting by colour for material use. One copy of the arithmetic, used by the server (saving
 * and publishing quotes) and by the back office page for live updates (served at
 * /admin/assets/costing.js, behind the admin login). Never loaded on the public site.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Costing = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // key, label, unit shown after the box, maximum, default, kind. Order = order on the page.
  var FIELDS = [
    ['sheetCost', '2-ply ABS sheet, 1.3 mm', '$/sheet', 100000, 0],
    ['sheetL', 'Sheet length (L)', 'in', 200, 24],
    ['sheetW', 'Sheet width (W)', 'in', 200, 12],
    ['fullSheet', 'Charge for full sheets (all offcut charged to this order)', '', 1, 0, 'bool'],
    ['gap', 'Spacing between tags on the sheet', 'in', 2, 0.125],
    ['margin', 'Sheet edge margin', 'in', 6, 0.25],
    ['adhesive', 'Adhesive backing', '$/sq in', 100, 0],
    ['laserRate', 'Laser machine rate (Omtech Polar)', '$/h', 1000, 0],
    ['engSpeed', 'Engrave speed', 'mm/s', 2000, 300, 'laser'],
    ['engPower', 'Engrave power (record only, does not change time)', '%', 100, 20, 'laser'],
    ['engInterval', 'Engrave line interval', 'mm', 2, 0.1, 'laser'],
    ['overscan', 'Overscan / turnaround per line', 'mm', 50, 3, 'laser'],
    ['cutSpeed', 'Cut speed', 'mm/s', 500, 15, 'laser'],
    ['cutPower', 'Cut power (record only, does not change time)', '%', 100, 55, 'laser'],
    ['cutPasses', 'Cut passes', 'passes', 10, 1, 'laser'],
    ['tagOverhead', 'Travel and pierce time per tag', 's/tag', 600, 5, 'laser'],
    ['laserCal', 'Time calibration factor (actual / calculated)', 'x', 10, 1, 'laser'],
    ['labourRate', 'Labour rate', '$/h', 1000, 0],
    ['setupHours', 'Design and setup time for the order (spread over tags by area)', 'h/order', 1000, 0],
    ['adminHours', 'Order admin time (spread over tags by area)', 'h/order', 1000, 0],
    ['markup', 'Mark-up on cost', '%', 1000, 0],
    ['discount', 'Item discount (all items unless set per item)', '%', 100, 0]
  ];
  var KEYS = FIELDS.map(function (f) { return f[0]; });
  var DEFAULTS = {};
  FIELDS.forEach(function (f) { DEFAULTS[f[0]] = f[4]; });

  var r2 = function (n) { return Math.round((n + Number.EPSILON) * 100) / 100; };
  function num(v, max) {
    var n = typeof v === 'number' ? v : parseFloat(String(v == null ? '' : v).replace(/[$,%\s]/g, ''));
    return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : null;
  }

  /** Bounded numbers for every field; anything missing or invalid falls back to `fallback`, then the default. */
  function cleanInputs(raw, fallback) {
    var out = {}, fb = fallback || {};
    FIELDS.forEach(function (f) {
      var n = num(raw && raw[f[0]], f[3]);
      if (n == null) n = num(fb[f[0]], f[3]);
      if (n == null) n = f[4];
      out[f[0]] = f[5] === 'bool' ? (n ? 1 : 0) : n;
    });
    return out;
  }
  /** Per-item overrides, e.g. { "0": 10 }: item 1 gets 10 instead of the job value. Blank = job value. */
  function cleanOverrides(raw, count, max) {
    var out = {};
    if (!raw || typeof raw !== 'object') return out;
    Object.keys(raw).forEach(function (k) {
      var i = parseInt(k, 10), n = num(raw[k], max || 100);
      if (Number.isInteger(i) && i >= 0 && i < count && n != null && String(raw[k]).trim() !== '') out[i] = n;
    });
    return out;
  }

  /**
   * Nest rectangles on sheets, one colour at a time (a sheet is one colour of stock).
   * Method: first-fit decreasing height shelves. Each tag is laid long side along the sheet
   * length when it fits that way (turned 90 degrees otherwise), tallest first; it goes on the
   * first shelf of any open sheet with room, else a new shelf, else a new sheet.
   * pieces: [{ item (0-based), w, h, combo }] (one entry per tag, quantity expanded)
   * Returns { groups: [{ combo, sheets: [{ placed: [{ item, x, y, w, h, turned }] }], area, util }], oversize: [item] }
   */
  function nest(pieces, sheet) {
    var L = sheet.L, W = sheet.W, g = sheet.gap || 0, m = sheet.margin || 0;
    var uL = L - 2 * m, uW = W - 2 * m, EPS = 1e-6;
    var byCombo = {}, order = [], oversize = [];
    pieces.forEach(function (p) {
      var a = Math.max(p.w, p.h), b = Math.min(p.w, p.h), w, h;
      if (a <= uL + EPS && b <= uW + EPS) { w = a; h = b; }          // long side along the sheet length
      else if (a <= uW + EPS && b <= uL + EPS) { w = b; h = a; }     // only fits the other way
      else { if (oversize.indexOf(p.item) < 0) oversize.push(p.item); return; }
      if (!byCombo[p.combo]) { byCombo[p.combo] = []; order.push(p.combo); }
      byCombo[p.combo].push({ item: p.item, w: w, h: h, turned: w !== p.w, area: p.w * p.h });
    });
    function place(sh, p, x, y) { sh.placed.push({ item: p.item, x: x, y: y, w: p.w, h: p.h, turned: p.turned }); }
    var groups = order.map(function (combo) {
      var list = byCombo[combo].slice().sort(function (a, b) { return b.h - a.h || b.w - a.w || a.item - b.item; });
      var sheets = [];
      list.forEach(function (p) {
        for (var s = 0; s < sheets.length; s++) {
          var sh = sheets[s];
          for (var k = 0; k < sh.shelves.length; k++) {
            var row = sh.shelves[k];
            if (p.h <= row.h + EPS && row.x + p.w <= m + uL + EPS) { place(sh, p, row.x, row.y); row.x += p.w + g; return; }
          }
          if (sh.nextY + p.h <= m + uW + EPS) {
            var nr = { y: sh.nextY, h: p.h, x: m }; sh.shelves.push(nr); sh.nextY += p.h + g;
            place(sh, p, nr.x, nr.y); nr.x += p.w + g; return;
          }
        }
        var ns = { shelves: [], nextY: m + p.h + g, placed: [] }; sheets.push(ns);
        var r0 = { y: m, h: p.h, x: m }; ns.shelves.push(r0); place(ns, p, m, m); r0.x += p.w + g;
      });
      var area = list.reduce(function (s, p) { return s + p.area; }, 0);
      return {
        combo: combo, sheets: sheets.map(function (s) { return { placed: s.placed }; }),
        area: area, util: sheets.length ? area / (sheets.length * L * W) : 0
      };
    });
    return { groups: groups, oversize: oversize };
  }

  /**
   * Laser minutes for one tag from the engrave and cut settings.
   *   engrave: each raster block w x h (in): ceil(h / line interval) lines x (w + 2 x overscan) / speed
   *   cut:     cut length x passes / cut speed
   *   plus a fixed travel / pierce allowance per tag, all x the calibration factor.
   * laser: { engrave: [{ w, h }], cutIn } from src/laser.js. Power does not enter the time.
   */
  function laserMinutes(laser, p) {
    if (!laser) return 0;
    var MM = 25.4, sec = 0;
    if (p.engSpeed > 0 && p.engInterval > 0) (laser.engrave || []).forEach(function (b) {
      sec += Math.ceil(b.h * MM / p.engInterval) * (b.w * MM + 2 * p.overscan) / p.engSpeed;
    });
    if (p.cutSpeed > 0) sec += (laser.cutIn || 0) * MM * Math.max(1, Math.round(p.cutPasses)) / p.cutSpeed;
    sec += p.tagOverhead;
    return Math.round(sec * (p.laserCal || 1) / 60 * 100) / 100;
  }

  /**
   * items: [{ w, h, areaSqIn, combo, adhesive (bool), qty, webUnit, laser }]   (w, h in inches)
   * ov: { discount: { i: % }, laserMin: { i: min } }
   * Per tag:
   *   material = area x sheet cost / (L x W)                                  (pay for the area used)
   *        or  colour's sheets x sheet cost x (tag area / colour's tag area)  ("full sheets" ticked)
   *   adhesive = area x adhesive rate
   *   laser    = laser min per tag (calculated, or entered per item) / 60 x laser rate
   *   setup    = (setup + admin hours) x labour rate x (tag area / total area of all tags in the order, qty included)
   *   cost     = material + adhesive + laser + setup
   *   suggested = cost x (1 + mark-up)        net = suggested x (1 - discount)
   * Prices are rounded to the cent per tag, then multiplied by quantity.
   */
  function compute(inputs, items, ov) {
    var p = cleanInputs(inputs), o = ov || {}, od = o.discount || {}, ol = o.laserMin || {};
    var sheetArea = p.sheetL * p.sheetW, perSqIn = sheetArea > 0 ? p.sheetCost / sheetArea : 0;
    var pieces = [];
    items.forEach(function (it, i) { for (var q = 0; q < it.qty; q++) if (it.w > 0 && it.h > 0) pieces.push({ item: i, w: it.w, h: it.h, combo: it.combo }); });
    var nested = nest(pieces, { L: p.sheetL, W: p.sheetW, gap: p.gap, margin: p.margin });
    var groupOf = {};
    nested.groups.forEach(function (gr) { groupOf[gr.combo] = gr; });
    var areaAll = items.reduce(function (s, it) { return s + it.areaSqIn * it.qty; }, 0);
    var setupAll = (p.setupHours + p.adminHours) * p.labourRate;
    var rows = items.map(function (it, i) {
      var area = it.areaSqIn, gr = groupOf[it.combo];
      var oversize = nested.oversize.indexOf(i) >= 0;
      var material = p.fullSheet && gr && !oversize && gr.area > 0
        ? gr.sheets.length * p.sheetCost * area / gr.area
        : area * perSqIn;
      var backing = it.adhesive ? area * p.adhesive : 0;
      var calcMin = laserMinutes(it.laser, p);
      var minutes = ol[i] != null ? ol[i] : calcMin;
      var laser = minutes / 60 * p.laserRate;
      var setup = areaAll > 0 ? setupAll * area / areaAll : 0;
      var cost = material + backing + laser + setup;
      var suggested = r2(cost * (1 + p.markup / 100));
      var disc = od[i] != null ? od[i] : p.discount;
      var unit = r2(suggested * (1 - disc / 100));
      return {
        areaSqIn: area, qty: it.qty, material: r2(material + backing), laser: r2(laser), laserMin: minutes, laserCalcMin: calcMin, setup: r2(setup),
        cost: r2(cost), suggested: suggested, discountPct: disc, unit: unit, line: r2(unit * it.qty),
        perSqIn: area > 0 ? unit / area : 0, webUnit: it.webUnit, oversize: oversize
      };
    });
    var sum = function (f) { return r2(rows.reduce(function (s, r) { return s + f(r); }, 0)); };
    var cost = sum(function (r) { return r.cost * r.qty; });
    var list = sum(function (r) { return r.suggested * r.qty; });
    var subtotal = sum(function (r) { return r.line; });
    var sheets = nested.groups.reduce(function (s, gr) { return s + gr.sheets.length; }, 0);
    return {
      inputs: p, rows: rows,
      nest: {
        groups: nested.groups.map(function (gr) {
          return { combo: gr.combo, sheets: gr.sheets, count: gr.sheets.length, area: gr.area, util: gr.util,
            cost: r2(p.fullSheet ? gr.sheets.length * p.sheetCost : gr.area * perSqIn) };
        }),
        oversize: nested.oversize, sheets: sheets
      },
      totals: {
        cost: cost, setup: r2(setupAll), designSetup: r2(p.setupHours * p.labourRate), admin: r2(p.adminHours * p.labourRate), list: list, discount: r2(list - subtotal), items: subtotal, subtotal: subtotal,
        profit: r2(subtotal - cost), marginPct: subtotal > 0 ? (subtotal - cost) / subtotal * 100 : 0,
        areaSqIn: areaAll, avgPerSqIn: areaAll > 0 ? subtotal / areaAll : 0,
        laserMin: rows.reduce(function (s, r) { return s + r.laserMin * r.qty; }, 0),
        sheets: sheets, materialPerSqIn: perSqIn
      }
    };
  }

  var escx = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  /**
   * Graphic of material use: one block per sheet colour, each sheet drawn to scale with its tags
   * (face colour, letter-colour outline, item number) and the % of the sheet used.
   * colours: { combo: [face, letters] }
   */
  function nestSVG(result, colours) {
    var p = result.inputs, n = result.nest;
    if (!n.groups.length && !n.oversize.length) return '<p class="mut">No tags to nest.</p>';
    if (!(p.sheetL > 0 && p.sheetW > 0)) return '<p class="mut">Enter the sheet length and width.</p>';
    var k = Math.min(300 / p.sheetL, 170 / p.sheetW), sw = p.sheetL * k, sh = p.sheetW * k;
    var money = function (v) { return '$' + v.toFixed(2); };
    return n.groups.map(function (gr) {
      var col = colours[gr.combo] || ['#ddd', '#333'];
      var svgs = gr.sheets.map(function (s, si) {
        var used = s.placed.reduce(function (a, t) { return a + t.w * t.h; }, 0) / (p.sheetL * p.sheetW);
        var tags = s.placed.map(function (t) {
          var fs = Math.max(7, Math.min(12, Math.min(t.w, t.h) * k * 0.6));
          return '<rect x="' + (t.x * k).toFixed(1) + '" y="' + (t.y * k).toFixed(1) + '" width="' + (t.w * k).toFixed(1) + '" height="' + (t.h * k).toFixed(1) +
            '" fill="' + col[0] + '" stroke="' + col[1] + '" stroke-width="0.8"/>' +
            (Math.min(t.w, t.h) * k >= 8 ? '<text x="' + ((t.x + t.w / 2) * k).toFixed(1) + '" y="' + ((t.y + t.h / 2) * k + fs * 0.35).toFixed(1) + '" font-size="' + fs.toFixed(1) +
            '" text-anchor="middle" fill="' + col[1] + '" font-family="Arial,sans-serif">' + (t.item + 1) + '</text>' : '');
        }).join('');
        return '<figure style="display:inline-block;margin:0 10px 8px 0;vertical-align:top"><svg xmlns="http://www.w3.org/2000/svg" width="' + Math.ceil(sw + 2) + '" height="' + Math.ceil(sh + 2) +
          '" viewBox="-1 -1 ' + (sw + 2).toFixed(1) + ' ' + (sh + 2).toFixed(1) + '" role="img" aria-label="' + escx(gr.combo) + ' sheet ' + (si + 1) + '">' +
          '<rect x="0" y="0" width="' + sw.toFixed(1) + '" height="' + sh.toFixed(1) + '" fill="#eef1f4" stroke="#8a94a3" stroke-dasharray="4 3"/>' + tags +
          '</svg><figcaption class="mut" style="font-size:12px">Sheet ' + (si + 1) + ': ' + Math.round(used * 100) + '% used</figcaption></figure>';
      }).join('');
      return '<div style="margin-bottom:10px"><b><span style="display:inline-block;width:14px;height:14px;border:2px solid ' + col[1] + ';background:' + col[0] + ';vertical-align:-2px"></span> ' + escx(gr.combo) + '</b> ' +
        '<span class="mut">' + gr.count + ' sheet' + (gr.count === 1 ? '' : 's') + ' of ' + p.sheetL + ' x ' + p.sheetW + ' in, ' + Math.round(gr.util * 100) + '% used (' +
        gr.area.toFixed(1) + ' of ' + (gr.count * p.sheetL * p.sheetW).toFixed(0) + ' sq in), material ' + money(gr.cost) + (p.fullSheet ? ' (full sheets)' : ' (area used)') + '</span><br>' + svgs + '</div>';
    }).join('') + (n.oversize.length ? '<p class="err" style="padding:6px 10px;border-radius:6px">Larger than the sheet, not nested (material priced by area): item ' + n.oversize.map(function (i) { return i + 1; }).join(', ') + '.</p>' : '');
  }

  return { FIELDS: FIELDS, KEYS: KEYS, DEFAULTS: DEFAULTS, cleanInputs: cleanInputs, cleanOverrides: cleanOverrides, laserMinutes: laserMinutes, nest: nest, compute: compute, nestSVG: nestSVG, r2: r2 };
});
