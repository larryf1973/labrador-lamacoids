/* ===================================================================
   CUSTOMER ACCOUNT + JOBS
   Loaded before app.js; uses its shared globals (items, currentJob, me, $, esc, ...).
   =================================================================== */

async function api(method, path, body) {
  const opt = { method, headers: { Accept: 'application/json' }, credentials: 'same-origin' };
  if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  const r = await fetch('/api' + path, opt);
  let out = {};
  try { out = await r.json(); } catch (e) { /* not JSON */ }
  if (!r.ok) { const err = new Error(out.error || `Request failed (${r.status})`); err.status = r.status; throw err; }
  return out;
}

/* ---------- dialog ---------- */
function showDialog(html) {
  const d = $('dlg');
  $('dlgBody').innerHTML = `<div class="dlg">${html}</div>`;
  if (!d.open) d.showModal();
  $('dlgBody').querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => d.close()));
  return $('dlgBody');
}
const closeDialog = () => $('dlg').close();
const dlgMsg = (root, text, ok) => { const m = root.querySelector('.msg'); if (m) { m.className = 'msg ' + (ok ? 'ok' : 'err'); m.textContent = text; } };
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' }) : '');

/* ---------- account ---------- */
async function initAccount() {
  try { me = (await api('GET', '/account/me')).user; } catch (e) { me = null; }
  updateAccountBtn(); prefillQuoteForm(); updateJobBar();
  if (me && currentJob && currentJob.id && !jobDirty) {
    try { const r = await api('GET', `/jobs/${currentJob.id}`); setCurrentJob(r.job, { keepItems: true }); } catch (e) { /* job gone */ }
  }
  $('btnAccount').addEventListener('click', () => (me ? accountMenu() : signInDialog()));
  $('btnNewJob').addEventListener('click', newJob);
  $('btnOpenJob').addEventListener('click', openJobDialog);
  $('btnEditJob').addEventListener('click', editJobDialog);
  $('btnJobDetails').addEventListener('click', jobDetailsDialog);
  $('btnSaveJob').addEventListener('click', () => saveJob());
}
function updateAccountBtn() { $('btnAccount').textContent = me ? `My account (${me.name || me.email})` : 'Sign in / Create account'; }
function prefillQuoteForm() {
  if (!me) return;
  [['cName', me.name], ['cEmail', me.email], ['cCompany', me.company], ['cPhone', me.phone]].forEach(([id, v]) => { if (v && !$(id).value) $(id).value = v; });
}

/** Sign-in / register / forgot-password dialog. then() runs after a successful sign-in. */
function signInDialog(mode = 'signin', note = '', then = null) {
  const titles = { signin: 'Sign in', register: 'Create an account', forgot: 'Reset your password' };
  const root = showDialog(`
    <h3>${titles[mode]}</h3>
    ${note ? `<p class="note">${esc(note)}</p>` : ''}
    <form id="authForm" novalidate>
      ${mode === 'register' ? `<div class="row"><label>Name<input id="aName" autocomplete="name" maxlength="120"></label><label>Company<input id="aCompany" autocomplete="organization" maxlength="120"></label></div>
        <div class="row"><label>Phone<input id="aPhone" type="tel" autocomplete="tel" maxlength="40"></label></div>` : ''}
      <div class="row"><label>Email<input id="aEmail" type="email" autocomplete="email" required maxlength="160"></label></div>
      ${mode !== 'forgot' ? `<div class="row"><label>Password${mode === 'register' ? ' (8+ characters)' : ''}<input id="aPass" type="password" autocomplete="${mode === 'register' ? 'new-password' : 'current-password'}" required minlength="8"></label>
        ${mode === 'register' ? '<label>Confirm password<input id="aPass2" type="password" autocomplete="new-password" required minlength="8"></label>' : ''}</div>` : ''}
      <div class="msg"></div>
      <div class="acts">
        ${mode === 'signin' ? '<button type="button" class="lnk" data-mode="forgot">Forgot password?</button><button type="button" class="lnk" data-mode="register">Create an account</button>' : '<button type="button" class="lnk" data-mode="signin">Back to sign in</button>'}
        <button type="button" data-close>Cancel</button>
        <button class="pri">${mode === 'signin' ? 'Sign in' : mode === 'register' ? 'Create account' : 'Send reset link'}</button>
      </div>
    </form>`);
  root.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => signInDialog(b.dataset.mode, note, then)));
  root.querySelector('#aEmail').focus();
  root.querySelector('#authForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = (id) => (root.querySelector('#' + id) || { value: '' }).value.trim();
    try {
      if (mode === 'forgot') { const r = await api('POST', '/account/forgot', { email: v('aEmail') }); dlgMsg(root, r.message, true); return; }
      const body = { email: v('aEmail'), password: root.querySelector('#aPass').value };
      if (mode === 'register') {
        if (body.password.length < 8) return dlgMsg(root, 'Use a password of at least 8 characters.');
        if (body.password !== root.querySelector('#aPass2').value) { root.querySelector('#aPass2').focus(); return dlgMsg(root, 'The passwords do not match. Please type them again.'); }
        Object.assign(body, { password2: root.querySelector('#aPass2').value, name: v('aName'), company: v('aCompany'), phone: v('aPhone') });
      }
      me = (await api('POST', mode === 'register' ? '/account/register' : '/account/login', body)).user;
      updateAccountBtn(); prefillQuoteForm(); closeDialog();
      if (then) then();
    } catch (err) { dlgMsg(root, err.message); }
  });
}

function accountMenu() {
  const root = showDialog(`
    <h3>My account</h3>
    <form id="profForm">
      <div class="row"><label>Email<input value="${esc(me.email)}" disabled></label></div>
      <div class="row"><label>Name<input id="pName" value="${esc(me.name || '')}" maxlength="120"></label><label>Company<input id="pCompany" value="${esc(me.company || '')}" maxlength="120"></label></div>
      <div class="row"><label>Phone<input id="pPhone" value="${esc(me.phone || '')}" maxlength="40"></label></div>
      <div class="msg"></div>
      <div class="acts">
        <button type="button" id="btnMyJobs">My jobs &amp; orders</button>
        <button type="button" id="btnSignOut">Sign out</button>
        <button type="button" data-close>Close</button>
        <button class="pri">Save details</button>
      </div>
    </form>`);
  root.querySelector('#btnMyJobs').addEventListener('click', openJobDialog);
  root.querySelector('#btnSignOut').addEventListener('click', async () => {
    try { await api('POST', '/account/logout', {}); } catch (e) { /* ignore */ }
    me = null; currentJob = currentJob && !currentJob.id ? currentJob : null; updateAccountBtn(); saveItems(true); closeDialog();
  });
  root.querySelector('#profForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      me = (await api('PUT', '/account/me', { name: root.querySelector('#pName').value, company: root.querySelector('#pCompany').value, phone: root.querySelector('#pPhone').value })).user;
      updateAccountBtn(); dlgMsg(root, 'Saved.', true);
    } catch (err) { dlgMsg(root, err.message); }
  });
}

/* ---------- jobs ---------- */
function setCurrentJob(job, { keepItems = false } = {}) {
  currentJob = { id: job.id, name: job.name, reference: job.reference || '', notes: job.notes || '', editable: !!job.editable, quote: job.quote || null };
  if (!keepItems) items = (job.items || []).map((d) => ({ id: uid(), d: normalizeDesign(Object.assign(clone(DEFAULT), d)) }));
  jobDirty = false;
  saveItems(true); renderList();
}
function updateJobBar() {
  const j = currentJob;
  $('jobName').textContent = j ? j.name : 'New job';
  const pill = $('jobStatus');
  if (!j || !j.id) { pill.className = 'pill draft'; pill.textContent = me ? 'not saved' : 'not saved · sign in to save'; }
  else if (j.editable) { pill.className = 'pill draft'; pill.textContent = jobDirty ? 'draft · unsaved changes' : 'draft · saved'; }
  else { const st = j.quote ? j.quote.statusLabel : 'submitted'; pill.className = 'pill sub'; pill.textContent = `${j.quote ? j.quote.number + ' · ' : ''}${st}`; }
}
const needSignIn = (why, then) => signInDialog('signin', why, then);

function newJob() {
  if (items.length && jobDirty && !confirm('Start a new job? Unsaved changes to the current list will be lost.')) return;
  items = []; currentJob = null; jobDirty = false; editId = null;
  saveItems(true); renderList();
  editJobDialog(true);
}

function editJobDialog(isNew) {
  const j = currentJob || { name: '', reference: '', notes: '', editable: true };
  const locked = j.id && !j.editable;
  const root = showDialog(`
    <h3>${isNew === true ? 'New job' : 'Edit job'}</h3>
    ${locked ? `<p class="note">This job was submitted as quote <b>${esc(j.quote ? j.quote.number : '')}</b>, so its tags are kept exactly as quoted. You can rename it, or copy it to a new job to change or reorder the tags.</p>` : ''}
    <form id="jobForm">
      <div class="row"><label>Job name<input id="jName" value="${esc(j.name)}" maxlength="100" placeholder="e.g. Pump house MCC relabel"></label></div>
      <div class="row"><label>Your reference / PO<input id="jRef" value="${esc(j.reference || '')}" maxlength="80"></label></div>
      <div class="row"><label>Notes<textarea id="jNotes" rows="3" maxlength="2000">${esc(j.notes || '')}</textarea></label></div>
      <div class="msg"></div>
      <div class="acts">
        ${locked ? '<button type="button" id="btnCopyJob">Copy to a new job</button>' : ''}
        <button type="button" data-close>${isNew === true ? 'Skip' : 'Cancel'}</button>
        <button class="pri">${me ? 'Save job' : 'OK'}</button>
      </div>
    </form>`);
  root.querySelector('#jName').focus();
  if (locked) root.querySelector('#btnCopyJob').addEventListener('click', () => copyJob(j.id));
  root.querySelector('#jobForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = root.querySelector('#jName').value.trim() || 'Untitled job';
    currentJob = Object.assign({}, j, { name, reference: root.querySelector('#jRef').value.trim(), notes: root.querySelector('#jNotes').value.trim() });
    if (!$('cPO').value && currentJob.reference) $('cPO').value = currentJob.reference;
    if (me) await saveJob({ quiet: true, root });
    else { jobDirty = true; saveItems(true); closeDialog(); }
  });
}

async function saveJob({ quiet = false, root = null } = {}) {
  if (!me) return needSignIn('Sign in or create a free account to save jobs, reopen them later and track your orders.', () => saveJob());
  if (!currentJob) currentJob = { name: `Job ${new Date().toISOString().slice(0, 10)}`, reference: '', notes: '', editable: true };
  const body = { name: currentJob.name, reference: currentJob.reference, notes: currentJob.notes, items: items.map((it) => it.d) };
  try {
    let r;
    if (currentJob.id && !currentJob.editable) {
      // Submitted job: only rename here; changed tags go to a new job so the quote record stays intact.
      if (jobDirty) {
        if (!confirm(`This job was already submitted as quote ${currentJob.quote ? currentJob.quote.number : ''}. Save your changes as a new job?`)) return;
        r = await api('POST', '/jobs', { ...body, name: body.name + ' (revised)' });
      } else r = await api('PUT', `/jobs/${currentJob.id}`, body);
    } else if (currentJob.id) r = await api('PUT', `/jobs/${currentJob.id}`, body);
    else r = await api('POST', '/jobs', body);
    setCurrentJob(r.job, { keepItems: true });
    if (root) closeDialog();
    if (!quiet || root) flashJobBar('Job saved');
  } catch (err) {
    if (err.status === 401) { me = null; updateAccountBtn(); return needSignIn('Your session has ended. Please sign in again.', () => saveJob()); }
    if (root) dlgMsg(root, err.message); else alert(err.message);
  }
}
function flashJobBar(text) {
  const p = $('jobStatus'), old = p.textContent; p.textContent = text; p.className = 'pill sub';
  setTimeout(updateJobBar, 1600); void old;
}

async function copyJob(id) {
  try { const r = await api('POST', `/jobs/${id}/copy`, {}); setCurrentJob(r.job); closeDialog(); flashJobBar('Copied to a new job'); }
  catch (err) { alert(err.message); }
}

async function openJobDialog() {
  if (!me) return needSignIn('Sign in to open your saved jobs and see pending and past orders.', openJobDialog);
  let jobs;
  try { jobs = (await api('GET', '/jobs')).jobs; } catch (err) { return alert(err.message); }
  const groups = { pending: jobs.filter((j) => j.status !== 'draft' && !j.past), drafts: jobs.filter((j) => j.status === 'draft'), past: jobs.filter((j) => j.past) };
  const render = (tab) => {
    const list = groups[tab];
    const rows = list.map((j) => `<tr class="${currentJob && currentJob.id === j.id ? 'cur' : ''}">
      <td><b>${esc(j.name)}</b>${j.reference ? `<br><span class="note">${esc(j.reference)}</span>` : ''}</td>
      <td><span class="pill ${j.status === 'draft' ? 'draft' : j.past ? 'past' : 'sub'}">${esc(j.statusLabel)}</span>${j.quoteNumber ? `<br><span class="note">${esc(j.quoteNumber)}</span>` : ''}</td>
      <td class="num">${j.itemCount}</td><td>${fmtDate(j.updatedAt)}</td>
      <td style="white-space:nowrap"><button class="sm pri" data-open="${j.id}">Open</button> <button class="sm" data-det="${j.id}">Details</button> <button class="sm" data-copy="${j.id}" title="Copy as a new job to reorder or change">Reorder</button>${j.status === 'draft' ? ` <button class="sm" data-del="${j.id}" title="Delete draft">✕</button>` : ''}</td></tr>`).join('');
    root.querySelector('#jobTable').innerHTML = rows ? `<table class="joblist"><tr><th>Job</th><th>Status</th><th class="num">Tags</th><th>Updated</th><th></th></tr>${rows}</table>` : '<p class="note">Nothing here yet.</p>';
    root.querySelectorAll('.tabs2 button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    root.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openJob(+b.dataset.open)));
    root.querySelectorAll('[data-det]').forEach((b) => b.addEventListener('click', () => jobDetailsDialog(+b.dataset.det)));
    root.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => copyJob(+b.dataset.copy)));
    root.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Delete this draft job?')) return;
      try { await api('DELETE', `/jobs/${b.dataset.del}`); if (currentJob && currentJob.id === +b.dataset.del) { currentJob = null; saveItems(true); } openJobDialog(); } catch (err) { alert(err.message); }
    }));
  };
  const root = showDialog(`<h3>My jobs &amp; orders</h3>
    <div class="tabs2"><button data-tab="pending">Pending orders (${groups.pending.length})</button><button data-tab="drafts">Saved drafts (${groups.drafts.length})</button><button data-tab="past">Past orders (${groups.past.length})</button></div>
    <div id="jobTable"></div><div class="acts"><button type="button" data-close>Close</button></div>`);
  root.querySelectorAll('.tabs2 button').forEach((b) => b.addEventListener('click', () => render(b.dataset.tab)));
  render(groups.pending.length ? 'pending' : groups.drafts.length ? 'drafts' : 'past');
}

async function openJob(id) {
  if (items.length && jobDirty && !confirm('Open this job? Unsaved changes to the current list will be lost.')) return;
  try { const r = await api('GET', `/jobs/${id}`); setCurrentJob(r.job); closeDialog(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  catch (err) { alert(err.message); }
}

async function jobDetailsDialog(id) {
  if (typeof id !== 'number') {
    if (!currentJob || !currentJob.id) {
      return showDialog(`<h3>Job details</h3><p><b>${esc(currentJob ? currentJob.name : 'New job')}</b> · ${items.length} tag${items.length === 1 ? '' : 's'} in the list.</p>
        <p class="note">This job hasn't been saved yet. ${me ? 'Press <b>Save job</b> to keep it in your account.' : 'Sign in to save it and track its status.'}</p>
        <div class="acts"><button type="button" data-close>Close</button></div>`);
    }
    id = currentJob.id;
  }
  if (!me) return needSignIn('Sign in to see job details.', () => jobDetailsDialog(id));
  let j;
  try { j = (await api('GET', `/jobs/${id}`)).job; } catch (err) { return alert(err.message); }
  const q = j.quote;
  const kv = (rows) => `<table class="kv">${rows.filter(Boolean).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v}</td></tr>`).join('')}</table>`;
  const tagRows = j.items.map((d, i) => { const info = describe(Object.assign(clone(DEFAULT), d)); return `<tr><td>${i + 1}</td><td>${esc(info.kind)}<br><span class="note">${esc(info.txt)}</span></td><td>${esc(info.size)}</td><td class="num">${d.qty}</td></tr>`; }).join('');
  showDialog(`<h3>${esc(j.name)}</h3>
    ${kv([
      ['Status', q ? `<b>${esc(q.statusLabel)}</b>` : 'Draft (not submitted)'],
      q && ['Quote number', esc(q.number)],
      j.reference && ['Reference / PO', esc(j.reference)],
      ['Created', esc(fmtDate(j.createdAt))], ['Last updated', esc(fmtDate(j.updatedAt))],
      q && ['Website estimate', money(q.estimate) + ' <span class="note">(before shipping)</span>'],
      q && q.priced && ['Quoted price', `${money(q.subtotal)}${q.shipping ? ` + shipping ${money(q.shipping)}` : ''}${q.tax ? ` + ${esc(q.taxLabel)} ${money(q.tax)}` : ''} = <b>${money(q.total)}</b>`],
      q && q.tracking && ['Tracking', esc(`${q.tracking.carrier} ${q.tracking.number}`.trim())],
      q && q.invoices.length && ['Invoices', q.invoices.map((inv) => `<a href="/api/jobs/${j.id}/invoices/${encodeURIComponent(inv.number)}.pdf" target="_blank" rel="noopener">${esc(inv.number)}</a> ${money(inv.total)} <span class="pill ${inv.status === 'paid' ? 'sub' : 'draft'}">${esc(inv.status)}</span>`).join('<br>')],
      q && ['Proof sheet', `<a href="/api/jobs/${j.id}/proof.pdf" target="_blank" rel="noopener">Download PDF</a>`],
      j.notes && ['Notes', esc(j.notes)]
    ])}
    ${q && q.history.length ? `<h4 style="margin:12px 0 4px">History</h4><table>${q.history.map((h) => `<tr><td>${esc(fmtDate(h.at))}</td><td>${esc(h.status)}</td></tr>`).join('')}</table>` : ''}
    <h4 style="margin:12px 0 4px">Tags (${j.items.length})</h4>
    <table><tr><th>#</th><th>Tag</th><th>Size</th><th class="num">Qty</th></tr>${tagRows}</table>
    <div class="acts">
      <button type="button" id="dCopy">Reorder / copy as new job</button>
      <button type="button" data-close>Close</button>
      <button type="button" class="pri" id="dOpen">Open in designer</button>
    </div>`);
  $('dCopy').addEventListener('click', () => copyJob(j.id));
  $('dOpen').addEventListener('click', () => openJob(j.id));
}
