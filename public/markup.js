/*
 * Proof markup: numbered pins and arrow callouts drawn over a tag drawing.
 * A mark is { item, x, y, ax?, ay?, text }: (x, y) is the point being marked, as fractions
 * (0..1) of the tag's width and height. An arrow callout also has (ax, ay), where its
 * numbered bubble sits. Shared by the customer approval page and the back office.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LamMarkup = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var f = function (n) { return (Math.round(n * 1000) / 1000).toString(); };
  var clamp = function (v) { v = Number(v); return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null; };

  /** Checks marks sent by a browser. Returns a clean array, or throws a message. */
  function cleanMarks(raw, itemCount) {
    if (raw == null || raw === '') return [];
    var list = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(list)) throw new Error('Invalid markup.');
    if (list.length > 60) throw new Error('Too many notes (60 at most).');
    return list.map(function (m) {
      var item = parseInt(m && m.item, 10), x = clamp(m && m.x), y = clamp(m && m.y);
      if (!(item >= 0 && item < itemCount) || x == null || y == null) throw new Error('Invalid markup position.');
      var out = { item: item, x: x, y: y, text: String((m && m.text) || '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, 500) };
      var ax = clamp(m.ax), ay = clamp(m.ay);
      if (ax != null && ay != null) { out.ax = ax; out.ay = ay; }
      return out;
    });
  }

  /**
   * Overlay for one item: an SVG in the tag's own inch coordinates (viewBox 0 0 W H), laid
   * exactly over the tag drawing. marks: that item's marks with their numbers ({ n, ... }).
 * opts.r: bubble radius in inches (pass about 11 px / pixels-per-inch so bubbles are the same size on every tag).
   */
  function overlaySVG(marks, W, H, opts) {
    var o = opts || {}, r = o.r || 0.032 * Math.max(W, H), sw = r * 0.22, col = o.colour || '#d0021b';
    var body = marks.map(function (m) {
      var x = m.x * W, y = m.y * H, bx = x, by = y, s = '';
      if (m.ax != null) {
        bx = m.ax * W; by = m.ay * H;
        var dx = x - bx, dy = y - by, L = Math.sqrt(dx * dx + dy * dy) || 1, ux = dx / L, uy = dy / L;
        var hx = x - ux * r * 1.1, hy = y - uy * r * 1.1;                         // base of the arrow head
        s += '<line x1="' + f(bx + ux * r) + '" y1="' + f(by + uy * r) + '" x2="' + f(hx) + '" y2="' + f(hy) + '" stroke="' + col + '" stroke-width="' + f(sw) + '"/>' +
          '<polygon points="' + f(x) + ',' + f(y) + ' ' + f(hx - uy * r * 0.55) + ',' + f(hy + ux * r * 0.55) + ' ' + f(hx + uy * r * 0.55) + ',' + f(hy - ux * r * 0.55) + '" fill="' + col + '"/>';
      }
      s += '<circle cx="' + f(bx) + '" cy="' + f(by) + '" r="' + f(r) + '" fill="' + col + '" stroke="#fff" stroke-width="' + f(sw * 0.6) + '"' + (o.selected === m.n ? ' style="filter:drop-shadow(0 0 2px #000)"' : '') + '/>' +
        '<text x="' + f(bx) + '" y="' + f(by + r * 0.36) + '" font-size="' + f(r * 1.05) + '" font-family="Arial,sans-serif" font-weight="700" text-anchor="middle" fill="#fff">' + esc(m.n) + '</text>';
      return '<g data-n="' + esc(m.n) + '">' + s + '</g>';
    }).join('');
    return '<svg xmlns="http://www.w3.org/2000/svg" class="mk-over" viewBox="0 0 ' + f(W) + ' ' + f(H) + '" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none">' + body + '</svg>';
  }

  /** Number marks 1, 2, 3 ... in order and group them by item. */
  function numbered(marks) {
    var by = {};
    marks.forEach(function (m, i) { var x = Object.assign({ n: i + 1 }, m); (by[m.item] = by[m.item] || []).push(x); });
    return by;
  }

  /** Next revision letter: A -> B ... Z -> AA. */
  function nextRev(rev) {
    var s = String(rev || 'A').toUpperCase();
    if (!/^[A-Z]+$/.test(s)) return 'B';
    var a = s.split(''), i = a.length - 1;
    while (i >= 0) { if (a[i] !== 'Z') { a[i] = String.fromCharCode(a[i].charCodeAt(0) + 1); return a.join(''); } a[i] = 'A'; i--; }
    return 'A' + a.join('');
  }

  return { cleanMarks: cleanMarks, overlaySVG: overlaySVG, numbered: numbered, nextRev: nextRev, esc: esc };
});
