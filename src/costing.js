/*
 * Back-office job costing: input costs -> cost, suggested price and discounted price per lamacoid.
 * One copy of the arithmetic, used by the server (saving and publishing quotes) and by the back
 * office page for live updates (served at /admin/assets/costing.js, behind the admin login).
 * Never loaded on the public site.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Costing = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // key, label, unit shown after the box, maximum. Order = order on the page.
  var FIELDS = [
    ['matThin', '2-ply ABS, thin (1/16" option)', '$/sq in', 100],
    ['matThick', '2-ply ABS, thick (1/8" option)', '$/sq in', 100],
    ['adhesive', 'Adhesive backing', '$/sq in', 100],
    ['waste', 'Material waste / offcut allowance', '%', 200],
    ['laserRate', 'Laser machine rate (Omtech Polar)', '$/h', 1000],
    ['laserMin', 'Laser time per tag, engrave + cut (default; set per item below)', 'min/tag', 600],
    ['labourRate', 'Labour rate', '$/h', 1000],
    ['setupHours', 'Design and setup time for the order (spread over tags by area)', 'h/order', 1000],
    ['markup', 'Mark-up on cost', '%', 1000],
    ['discount', 'Item discount (all items unless set per item)', '%', 100]
  ];
  var KEYS = FIELDS.map(function (f) { return f[0]; });
  var DEFAULTS = {};
  KEYS.forEach(function (k) { DEFAULTS[k] = 0; });

  var r2 = function (n) { return Math.round((n + Number.EPSILON) * 100) / 100; };
  function num(v, max) {
    var n = typeof v === 'number' ? v : parseFloat(String(v == null ? '' : v).replace(/[$,%\s]/g, ''));
    return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : null;
  }

  /** Bounded numbers for every field; anything missing or invalid falls back to `fallback`. */
  function cleanInputs(raw, fallback) {
    var out = {}, fb = fallback || DEFAULTS;
    FIELDS.forEach(function (f) {
      var n = num(raw && raw[f[0]], f[3]);
      out[f[0]] = n == null ? (num(fb[f[0]], f[3]) || 0) : n;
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
   * items: [{ areaSqIn, thick (0.0625 | 0.125), adhesive (bool), qty, webUnit }]
   * ov: { discount: { i: % }, laserMin: { i: min } }
   * Per tag:
   *   material = area x (1 + waste) x (ABS rate + adhesive rate when backed)
   *   laser    = laser min per tag / 60 x laser rate
   *   setup    = setup hours x labour rate x (tag area / total area of all tags in the order, qty included)
   *   cost     = material + laser + setup
   *   suggested = cost x (1 + mark-up)        final = suggested x (1 - discount)
   * Prices are rounded to the cent per tag, then multiplied by quantity.
   */
  function compute(inputs, items, ov) {
    var p = cleanInputs(inputs), o = ov || {}, od = o.discount || {}, ol = o.laserMin || {};
    var w = 1 + p.waste / 100;
    var areaAll = items.reduce(function (s, it) { return s + it.areaSqIn * it.qty; }, 0);
    var setupAll = p.setupHours * p.labourRate;
    var rows = items.map(function (it, i) {
      var area = it.areaSqIn;
      var material = area * w * ((it.thick === 0.125 ? p.matThick : p.matThin) + (it.adhesive ? p.adhesive : 0));
      var minutes = ol[i] != null ? ol[i] : p.laserMin;
      var laser = minutes / 60 * p.laserRate;
      var setup = areaAll > 0 ? setupAll * area / areaAll : 0;
      var cost = material + laser + setup;
      var suggested = r2(cost * (1 + p.markup / 100));
      var disc = od[i] != null ? od[i] : p.discount;
      var unit = r2(suggested * (1 - disc / 100));
      return {
        areaSqIn: area, qty: it.qty, material: r2(material), laser: r2(laser), laserMin: minutes, setup: r2(setup),
        cost: r2(cost), suggested: suggested, discountPct: disc, unit: unit, line: r2(unit * it.qty),
        perSqIn: area > 0 ? unit / area : 0, webUnit: it.webUnit
      };
    });
    var sum = function (f) { return r2(rows.reduce(function (s, r) { return s + f(r); }, 0)); };
    var cost = sum(function (r) { return r.cost * r.qty; });
    var list = sum(function (r) { return r.suggested * r.qty; });
    var subtotal = sum(function (r) { return r.line; });
    return {
      inputs: p, rows: rows,
      totals: {
        cost: cost, setup: r2(setupAll), list: list, discount: r2(list - subtotal), items: subtotal, subtotal: subtotal,
        profit: r2(subtotal - cost), marginPct: subtotal > 0 ? (subtotal - cost) / subtotal * 100 : 0,
        areaSqIn: areaAll, avgPerSqIn: areaAll > 0 ? subtotal / areaAll : 0,
        laserMin: rows.reduce(function (s, r) { return s + r.laserMin * r.qty; }, 0)
      }
    };
  }

  return { FIELDS: FIELDS, KEYS: KEYS, DEFAULTS: DEFAULTS, cleanInputs: cleanInputs, cleanOverrides: cleanOverrides, compute: compute, r2: r2 };
});
