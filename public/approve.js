/* Customer proof mark-up on /approve/:token: click for a numbered pin, drag for an arrow callout. */
(function () {
  'use strict';
  var root = document.getElementById('mk');
  if (!root || !window.LamMarkup) return;
  var M = window.LamMarkup, marks = [], token = root.getAttribute('data-token');
  var list = document.getElementById('mkNotes'), msg = document.getElementById('mkMsg'), send = document.getElementById('mkSend');
  var draws = Array.prototype.slice.call(root.querySelectorAll('.mk-draw'));

  function paint(extra) {
    var all = extra ? marks.concat([extra]) : marks, by = M.numbered(all);
    draws.forEach(function (el) {
      var old = el.querySelector('.mk-over'); if (old) old.parentNode.removeChild(old);
      var W = +el.getAttribute('data-w'), H = +el.getAttribute('data-h');
      el.insertAdjacentHTML('beforeend', M.overlaySVG(by[el.getAttribute('data-item')] || [], W, H, { r: 12 * W / (el.clientWidth || 300) }));
    });
  }
  function renderList(focusLast) {
    list.innerHTML = marks.map(function (m, i) {
      return '<li><span class="n">' + (i + 1) + '</span><textarea rows="2" maxlength="500" data-i="' + i + '" placeholder="Item ' + (m.item + 1) + ': what should change here?">' + M.esc(m.text) + '</textarea><button type="button" class="x" data-x="' + i + '" title="Remove this note">Remove</button></li>';
    }).join('');
    Array.prototype.forEach.call(list.querySelectorAll('textarea'), function (t) {
      t.addEventListener('input', function () { marks[+t.getAttribute('data-i')].text = t.value; t.classList.remove('invalid'); });
    });
    Array.prototype.forEach.call(list.querySelectorAll('[data-x]'), function (b) {
      b.addEventListener('click', function () { marks.splice(+b.getAttribute('data-x'), 1); paint(); renderList(); });
    });
    if (focusLast) { var ts = list.querySelectorAll('textarea'); if (ts.length) ts[ts.length - 1].focus(); }
  }
  function pos(el, e) {
    var r = el.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)), px: e.clientX, py: e.clientY };
  }
  draws.forEach(function (el) {
    var item = +el.getAttribute('data-item'), start = null;
    el.addEventListener('pointerdown', function (e) {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault(); start = pos(el, e);
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* older browsers */ }
    });
    el.addEventListener('pointermove', function (e) {
      if (!start) return;
      var p = pos(el, e);
      if (Math.abs(p.px - start.px) + Math.abs(p.py - start.py) > 12) paint({ item: item, x: p.x, y: p.y, ax: start.x, ay: start.y, text: '' });
    });
    el.addEventListener('pointerup', function (e) {
      if (!start) return;
      var p = pos(el, e), m = { item: item, x: start.x, y: start.y, text: '' };
      if (Math.abs(p.px - start.px) + Math.abs(p.py - start.py) > 12) m = { item: item, x: p.x, y: p.y, ax: start.x, ay: start.y, text: '' };
      start = null;
      if (marks.length >= 60) { msg.textContent = '60 notes at most. Use the general comments box.'; paint(); return; }
      marks.push(m); paint(); renderList(true);
    });
    el.addEventListener('pointercancel', function () { start = null; paint(); });
  });

  send.addEventListener('click', function () {
    var comment = document.getElementById('mkComment').value.trim(), missing = false;
    Array.prototype.forEach.call(list.querySelectorAll('textarea'), function (t) { if (!t.value.trim()) { t.classList.add('invalid'); missing = true; } });
    if (missing) { msg.textContent = 'Type a note for every number, or remove it.'; return; }
    if (!marks.length && !comment) { msg.textContent = 'Click the proof to add a note, or write a comment first.'; return; }
    send.disabled = true; msg.textContent = 'Sending...';
    fetch('/approve/' + token + '/changes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ marks: marks, comment: comment }) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Could not send.'); return j; }); })
      .then(function (j) {
        root.innerHTML = '<h3>Thank you, your changes were sent</h3><p class="ok">We received your notes on Rev ' + M.esc(j.rev) + '. We will update the design and send you Rev ' + M.esc(j.next) + ' to approve.</p>';
        var ap = document.querySelector('.approve'); if (ap) ap.parentNode.removeChild(ap);
      })
      .catch(function (err) { send.disabled = false; msg.textContent = err.message; });
  });
  window.addEventListener('resize', function () { paint(); });
  renderList();
})();
