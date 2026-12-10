/* Back office cost calculator: live recalculation as inputs change. The server repeats the same
 * calculation (src/costing.js) when the form is saved, so this script only updates the display. */
(function () {
  'use strict';
  var form = document.getElementById('costing');
  var data = document.getElementById('costing-items');
  if (!form || !data || !window.Costing) return;
  var items = JSON.parse(data.textContent);
  var colours = JSON.parse((document.getElementById('costing-colours') || {}).textContent || '{}');
  var money = function (n) { return new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n); };
  var set = function (sel, html) { var el = form.querySelector(sel); if (el) el.innerHTML = html; };

  function recalc() {
    var inputs = {}, disc = {}, laser = {};
    form.querySelectorAll('[data-in]').forEach(function (el) { inputs[el.getAttribute('data-in')] = el.type === 'checkbox' ? (el.checked ? 1 : 0) : el.value; });
    var res0 = window.Costing.cleanInputs(inputs);
    form.querySelectorAll('[data-ov]').forEach(function (el) {
      el.placeholder = String(res0.discount);
      if (el.value.trim() !== '') disc[el.getAttribute('data-ov')] = el.value;
    });
    form.querySelectorAll('[data-ovl]').forEach(function (el) {
      if (el.value.trim() !== '') laser[el.getAttribute('data-ovl')] = el.value;
    });
    var C = window.Costing;
    var res = C.compute(res0, items, { discount: C.cleanOverrides(disc, items.length), laserMin: C.cleanOverrides(laser, items.length, 600) });
    res.rows.forEach(function (x, i) {
      var lc = form.querySelector('[data-calc="' + i + '"]'); if (lc) lc.placeholder = x.laserCalcMin.toFixed(2);
      set('[data-o="material-' + i + '"]', money(x.material));
      set('[data-o="laser-' + i + '"]', money(x.laser));
      set('[data-o="setup-' + i + '"]', money(x.setup));
      set('[data-o="cost-' + i + '"]', money(x.cost));
      set('[data-o="suggested-' + i + '"]', money(x.suggested));
      set('[data-o="unit-' + i + '"]', '<b>' + money(x.unit) + '</b>');
      set('[data-o="perSqIn-' + i + '"]', money(x.perSqIn));
      set('[data-o="line-' + i + '"]', money(x.line));
    });
    var t = res.totals;
    ['designSetup', 'admin', 'cost', 'list', 'discount', 'subtotal', 'profit'].forEach(function (k) { set('[data-t="' + k + '"]', money(t[k])); });
    set('[data-t="marginPct"]', t.marginPct.toFixed(1) + '%');
    set('[data-t="avgPerSqIn"]', money(t.avgPerSqIn) + '/sq in');
    set('[data-t="laserMin"]', (t.laserMin / 60).toFixed(2) + ' h');
    set('[data-t="materialPerSqIn"]', money(t.materialPerSqIn));
    set('[data-o="nest"]', C.nestSVG(res, colours));
  }
  form.addEventListener('input', recalc);
  form.addEventListener('submit', function (e) {
    var b = e.submitter;
    if (b && b.value === 'publish') {
      var total = form.querySelector('[data-t="subtotal"]').textContent;
      // window.confirm is fine here: a deliberate check before emailing the customer.
      if (!window.confirm('Email the customer a quote for ' + total + ' (before shipping and tax) with an approval link?')) e.preventDefault();
    }
  });
})();
