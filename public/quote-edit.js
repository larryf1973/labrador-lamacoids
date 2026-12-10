/*
 * Back-office edit mode for a submitted quote: /?editQuote=Q20261210-0001
 * Loads the quote's tags into the designer (admin login required), shows the customer's open change
 * notes, and saves the edited tags as the next proof revision (Rev B, C ...). Does nothing otherwise.
 */
(function () {
  'use strict';
  if (typeof EDIT_QUOTE === 'undefined' || !EDIT_QUOTE) return;
  var num = EDIT_QUOTE, base = '/admin/quotes/' + num;
  var h = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var form = document.getElementById('quoteForm');
  if (form) form.classList.add('hide');                     // never send a customer quote request from edit mode
  var card = document.createElement('div');
  card.className = 'card qe';
  card.innerHTML = '<h2>Back office: editing quote ' + h(num) + '</h2><p id="qeInfo" class="note">Loading the quote...</p><div id="qeReq"></div>' +
    '<label>What changed (shown to the customer in the change log) *<textarea id="qeNote" rows="2" maxlength="1000"></textarea></label>' +
    '<div class="row" style="margin-top:8px"><button id="qeSave" class="pri" type="button" disabled>Save as new revision</button> <a href="' + base + '">Back to the quote</a></div><p id="qeMsg" class="note hide"></p>';
  var side = document.getElementById('side');
  (side || document.body).insertBefore(card, (side || document.body).firstChild);
  var info = document.getElementById('qeInfo'), save = document.getElementById('qeSave'), msg = document.getElementById('qeMsg'), note = document.getElementById('qeNote');
  var say = function (t, bad) { msg.textContent = t; msg.classList.remove('hide'); msg.classList.toggle('err', !!bad); };

  fetch(base + '/items.json', { credentials: 'same-origin' })
    .then(function (r) { if (!r.ok) throw new Error(r.status === 401 ? 'Sign in to the back office first, then reload this page.' : 'Could not load the quote (' + r.status + ').'); return r.json(); })
    .then(function (j) {
      items = j.items.map(function (d) { return { id: uid(), d: normalizeDesign(Object.assign(clone(DEFAULT), d)) }; });
      saveItems(true); renderList();
      if (j.locked) { info.textContent = 'Rev ' + j.revision + ' was approved and is locked. Go back and use "Start a new quote from this design".'; info.classList.add('err'); return; }
      info.textContent = 'Loaded Rev ' + j.revision + ' (' + j.items.length + ' tag' + (j.items.length === 1 ? '' : 's') + '). Edit tags with the Edit buttons in the list, then save to issue Rev ' + j.nextRev + '.';
      save.textContent = 'Save as Rev ' + j.nextRev; save.disabled = false;
      document.getElementById('qeReq').innerHTML = j.requests.map(function (q) {
        return '<div class="qe-req"><b>' + h(q.by) + '</b> asked for changes to Rev ' + h(q.rev) + ':<ol>' +
          q.notes.map(function (n) { return '<li value="' + n.n + '">Item ' + n.item + ': ' + h(n.text) + '</li>'; }).join('') + '</ol>' +
          (q.comment ? '<p>General: ' + h(q.comment) + '</p>' : '') + '</div>';
      }).join('') + (j.requests.length ? '<p class="mut">The marked-up drawings are on the quote page in the back office.</p>' : '');
    })
    .catch(function (e) { info.textContent = e.message; info.classList.add('err'); });

  save.addEventListener('click', function () {
    if (!note.value.trim()) { note.classList.add('invalid'); say('Describe what changed first.', true); return; }
    if (!items.length) { say('The list is empty.', true); return; }
    save.disabled = true; say('Saving...');
    fetch(base + '/items', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: items.map(function (x) { return x.d; }), note: note.value.trim() }) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Save failed.'); return j; }); })
      .then(function (j) { try { localStorage.removeItem(CONFIG.storageKey); localStorage.removeItem(CONFIG.storageKey + '-job'); } catch (e) { /* ignore */ } location.href = j.url; })
      .catch(function (e) { save.disabled = false; say(e.message, true); });
  });
  note.addEventListener('input', function () { note.classList.remove('invalid'); });
})();
