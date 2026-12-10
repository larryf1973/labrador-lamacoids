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
    ['mat16', '2-ply acrylic, 1/16"', '$/sq in', 100],
    ['mat18', '2-ply acrylic, 1/8"', '$/sq in', 100],
    ['adhesive', 'Adhesive backing', '$/sq in', 100],
    ['waste', 'Material waste / offcut allowance', '%', 200],
    ['labourRate', 'Labour rate', '$/h', 1000],
    ['labourPerTag', 'Labour per tag (load, clean, inspect, pack)', 'min/tag', 600],
    ['labourPerSqIn', 'Engrave and cut time', 'min/sq in', 60],
    ['markup', 'Mark-up on cost', '%', 1000],
    ['discount', 'Item discount (all items unless set per item)', '%', 100],
    ['setupFee', 'Design / setup fee (once per job, not discounted)', '$', 100000]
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
  /** Per-item discount overrides: { "0": 10 } means item 1 gets 10 % instead of the job discount. Blank = job discount. */
  function cleanOverrides(raw, count) {
    var out = {};
    if (!raw || typeof raw !== 'object') return out;
    Object.keys(raw).forEach(function (k) {
      var i = parseInt(k, 10), n = num(raw[k], 100);
      if (Number.isInteger(i) && i >= 0 && i < count && n != null && String(raw[k]).trim() !== '') out[i] = n;
    });
    return out;
  }

  /**
   * items: [{ areaSqIn, thick (0.0625 | 0.125), adhesive (bool), qty, webUnit }]
   * Per tag:
   *   material = area x (1 + waste) x acrylic rate (+ adhesive rate when backed)
   *   labour   = (min per tag + min per sq in x area) / 60 x labour rate
   *   cost     = material + labour
   *   suggested = cost x (1 + mark-up)        final = suggested x (1 - discount)
   * Prices are rounded to the cent per tag, then multiplied by quantity.
   */
  function compute(inputs, items, overrides) {
    var p = cleanInputs(inputs), ov = overrides || {};
    var w = 1 + p.waste / 100;
    var rows = items.map(function (it, i) {
      var area = it.areaSqIn;
      var acrylic = area * w * (it.thick === 0.125 ? p.mat18 : p.mat16);
      var backing = it.adhesive ? area * w * p.adhesive : 0;
      var minutes = p.labourPerTag + p.labourPerSqIn * area;
      var labour = minutes / 60 * p.labourRate;
      var cost = acrylic + backing + labour;
      var suggested = r2(cost * (1 + p.markup / 100));
      var disc = ov[i] != null ? ov[i] : p.discount;
      var unit = r2(suggested * (1 - disc / 100));
      return {
        areaSqIn: area, qty: it.qty, material: r2(acrylic + backing), labour: r2(labour), minutes: Math.round(minutes * 10) / 10,
        cost: r2(cost), suggested: suggested, discountPct: disc, unit: unit, line: r2(unit * it.qty),
        perSqIn: area > 0 ? unit / area : 0, webUnit: it.webUnit
      };
    });
    var sum = function (f) { return r2(rows.reduce(function (s, r) { return s + f(r); }, 0)); };
    var cost = sum(function (r) { return r.cost * r.qty; });
    var list = sum(function (r) { return r.suggested * r.qty; });
    var items$ = sum(function (r) { return r.line; });
    var subtotal = r2(items$ + p.setupFee);
    var area = rows.reduce(function (s, r) { return s + r.areaSqIn * r.qty; }, 0);
    return {
      inputs: p, rows: rows,
      totals: {
        cost: cost, list: list, discount: r2(list - items$), items: items$, setupFee: p.setupFee, subtotal: subtotal,
        profit: r2(subtotal - cost), marginPct: subtotal > 0 ? (subtotal - cost) / subtotal * 100 : 0,
        areaSqIn: area, avgPerSqIn: area > 0 ? items$ / area : 0
      }
    };
  }

  return { FIELDS: FIELDS, KEYS: KEYS, DEFAULTS: DEFAULTS, cleanInputs: cleanInputs, cleanOverrides: cleanOverrides, compute: compute, r2: r2 };
});
