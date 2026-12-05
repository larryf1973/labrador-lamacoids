/* =====================================================================
   Labrador Lamacoids: tag designer + quote request
   Plain JavaScript, no build step. Internal dimensions are INCHES.
   ===================================================================== */
(function () {
  "use strict";

  const C = window.LL_CONFIG;
  const MM_PER_IN = 25.4;          // unit conversion: 1 in = 25.4 mm (exact)
  const SVG_SCALE = 100;           // SVG user units per inch
  const CAP_RATIO = 0.716;         // cap height / font size (Arial); approx. for other fonts
  const EDGE_MARGIN = 0.125;       // in, clear margin around text
  const HOLE_DIA = 0.125;          // in
  const HOLE_INSET = 0.25;         // in, hole centre from edge
  const LINE_GAP = 0.45;           // gap between lines as fraction of the larger cap height
  const STORE_KEY = "ll_quote_list_v1";

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ---------------- state ---------------- */
  const defaultDesign = () => ({
    width: 3, height: 1,
    material: "indoor", thickness: "1/16",
    colour: C.colours[0].id,
    font: "Arial, Helvetica, sans-serif", align: "middle",
    corners: "square", border: "none", mounting: "none",
    qty: 1, ref: "",
    lines: [{ text: "EQUIPMENT TAG", h: 0.25, bold: true }]
  });

  let design = defaultDesign();
  let units = "in";
  let cart = loadCart();
  let editingId = null;

  /* ---------------- units ---------------- */
  const toDisp = (inch) => units === "mm" ? +(inch * MM_PER_IN).toFixed(1) : +inch.toFixed(4);
  const fromDisp = (v) => units === "mm" ? v / MM_PER_IN : v;
  const fmtLen = (inch, u = units) => u === "mm" ? `${(inch * MM_PER_IN).toFixed(1)} mm` : `${(+inch.toFixed(3))} in`;
  const fracIn = (inch) => {
    const map = { 0.125: "1/8", 0.1875: "3/16", 0.25: "1/4", 0.3125: "5/16", 0.375: "3/8", 0.5: "1/2", 0.75: "3/4", 1: "1" };
    return map[inch] ? `${map[inch]} in` : `${inch} in`;
  };
  const fmtLetter = (inch) => units === "mm" ? `${(inch * MM_PER_IN).toFixed(1)} mm` : fracIn(inch);

  /* ---------------- SVG rendering ---------------- */
  const colourById = (id) => C.colours.find((c) => c.id === id) || C.colours[0];

  function holePositions(d) {
    const { width: W, height: H, mounting: m } = d;
    if (m.startsWith("2holes")) return [[HOLE_INSET, H / 2], [W - HOLE_INSET, H / 2]];
    if (m === "4holes") return [[HOLE_INSET, HOLE_INSET], [W - HOLE_INSET, HOLE_INSET], [HOLE_INSET, H - HOLE_INSET], [W - HOLE_INSET, H - HOLE_INSET]];
    return [];
  }

  // Horizontal space available for text (inches), accounting for holes.
  function textBox(d) {
    let x0 = EDGE_MARGIN, x1 = d.width - EDGE_MARGIN;
    if (d.mounting.startsWith("2holes") || d.mounting === "4holes") {
      const clear = HOLE_INSET + HOLE_DIA / 2 + 0.0625;
      x0 = Math.max(x0, clear); x1 = Math.min(x1, d.width - clear);
    }
    if (d.border === "engraved") { x0 = Math.max(x0, 0.18); x1 = Math.min(x1, d.width - 0.18); }
    return { x0, x1, y0: EDGE_MARGIN, y1: d.height - EDGE_MARGIN };
  }

  function layoutLines(d) {
    const lines = d.lines.filter((l) => l.text.trim() !== "");
    const maxCap = Math.max(0, ...lines.map((l) => l.h));
    const gap = maxCap * LINE_GAP;
    const blockH = lines.reduce((s, l) => s + l.h, 0) + gap * Math.max(0, lines.length - 1);
    let y = (d.height - blockH) / 2;
    return {
      blockH,
      items: lines.map((l) => { y += l.h; const base = y; y += gap; return { ...l, baseline: base }; })
    };
  }

  const measureCtx = document.createElement("canvas").getContext("2d");
  function textWidthIn(text, capIn, font, bold) {
    const px = (capIn / CAP_RATIO) * SVG_SCALE;
    measureCtx.font = `${bold ? "bold " : ""}${px}px ${font}`;
    return measureCtx.measureText(text).width / SVG_SCALE;
  }

  function checkFit(d) {
    const box = textBox(d);
    const { blockH, items } = layoutLines(d);
    const avail = box.x1 - box.x0;
    const tooWide = items.some((l) => textWidthIn(l.text, l.h, d.font, l.bold) > avail + 1e-6);
    const tooTall = blockH > box.y1 - box.y0 + 1e-6;
    return { ok: !tooWide && !tooTall, tooWide, tooTall };
  }

  function renderSVG(d, opts = {}) {
    const S = SVG_SCALE, W = d.width * S, H = d.height * S;
    const col = colourById(d.colour);
    const r = d.corners === "round" ? Math.min(0.125, d.height / 4) * S : 0;
    const box = textBox(d);
    const { items } = layoutLines(d);
    const anchorX = d.align === "start" ? box.x0 : d.align === "end" ? box.x1 : d.width / 2;
    const fontAttr = esc(d.font);
    const fit = checkFit(d);

    let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-6} ${-6} ${W + 12} ${H + 12}" preserveAspectRatio="xMidYMid meet"${opts.cls ? ` class="${opts.cls}"` : ""}>`;
    s += `<defs><filter id="sh" x="-5%" y="-5%" width="110%" height="120%"><feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-opacity="0.25"/></filter></defs>`;
    s += `<rect x="0" y="0" width="${W}" height="${H}" rx="${r}" ry="${r}" fill="${col.face}" stroke="rgba(0,0,0,.25)" stroke-width="1" filter="url(#sh)"/>`;
    if (d.border === "engraved") {
      const inset = 0.08 * S;
      s += `<rect x="${inset}" y="${inset}" width="${W - 2 * inset}" height="${H - 2 * inset}" rx="${Math.max(0, r - inset)}" fill="none" stroke="${col.core}" stroke-width="${0.02 * S}"/>`;
    }
    for (const l of items) {
      const fs = (l.h / CAP_RATIO) * S;
      s += `<text x="${anchorX * S}" y="${l.baseline * S}" text-anchor="${d.align}" font-family="${fontAttr}" font-size="${fs.toFixed(2)}" font-weight="${l.bold ? 700 : 400}" fill="${col.core}">${esc(l.text)}</text>`;
    }
    for (const [x, y] of holePositions(d)) {
      s += `<circle cx="${x * S}" cy="${y * S}" r="${(HOLE_DIA / 2) * S}" fill="#d9dde1" stroke="rgba(0,0,0,.35)" stroke-width="1"/>`;
    }
    if (!fit.ok && opts.showFit !== false) {
      s += `<rect x="0" y="0" width="${W}" height="${H}" rx="${r}" fill="none" stroke="#e11d48" stroke-width="3" stroke-dasharray="8 6"/>`;
    }
    return s + `</svg>`;
  }

  /* ---------------- builder UI ---------------- */
  function buildStaticControls() {
    const preset = $("preset");
    preset.innerHTML = `<option value="">Custom</option>` + C.presets.map((p, i) => `<option value="${i}">${esc(p[0])}</option>`).join("");

    const sw = $("swatches");
    C.colours.forEach((c) => {
      const lab = document.createElement("label");
      lab.className = "swatch";
      lab.title = c.name;
      lab.innerHTML = `<input type="radio" name="colour" value="${c.id}"><span class="chip" style="background:${c.face};color:${c.core}">Aa</span><span class="sw-name">${esc(c.name)}</span>`;
      sw.appendChild(lab);
    });
  }

  function renderLineControls() {
    const wrap = $("lines");
    const heightOpts = (sel) => C.letterHeights.map((h) => `<option value="${h}"${h === sel ? " selected" : ""}>${fmtLetter(h)}</option>`).join("");
    wrap.innerHTML = design.lines.map((l, i) => `
      <div class="line-row" data-i="${i}">
        <input type="text" class="lt" value="${esc(l.text)}" maxlength="80" placeholder="Line ${i + 1}" aria-label="Line ${i + 1} text">
        <select class="lh" aria-label="Line ${i + 1} letter height">${heightOpts(l.h)}</select>
        <label class="bold-toggle" title="Bold"><input type="checkbox" class="lb"${l.bold ? " checked" : ""}><b>B</b></label>
        <button type="button" class="icon-btn ldel" aria-label="Remove line ${i + 1}"${design.lines.length <= 1 ? " disabled" : ""}>×</button>
      </div>`).join("");
    $("addLineBtn").disabled = design.lines.length >= C.maxLines;
  }

  function syncFormFromDesign() {
    $("units").value = units;
    const step = units === "mm" ? 1 : 0.125;
    $("width").step = step; $("height").step = step;
    $("width").value = toDisp(design.width);
    $("height").value = toDisp(design.height);
    const pi = C.presets.findIndex((p) => Math.abs(p[1] - design.width) < 1e-6 && Math.abs(p[2] - design.height) < 1e-6);
    $("preset").value = pi >= 0 ? String(pi) : "";
    ["material", "thickness", "font", "align", "corners", "border", "mounting"].forEach((k) => ($(k).value = design[k]));
    $("qty").value = design.qty;
    $("ref").value = design.ref;
    const radio = document.querySelector(`input[name="colour"][value="${design.colour}"]`);
    if (radio) radio.checked = true;
    renderLineControls();
  }

  function updatePreview() {
    $("previewStage").innerHTML = renderSVG(design);
    $("dimLabel").textContent = `${fmtLen(design.width)} × ${fmtLen(design.height)}  ·  ${colourById(design.colour).name}`;
    const fit = checkFit(design);
    const w = $("fitWarning");
    w.hidden = fit.ok;
    w.textContent = fit.tooTall ? "Text block is taller than the plate. Reduce letter height or lines, or enlarge the plate."
      : "A line is wider than the plate. Shorten text, reduce letter height, or widen the plate.";
    $("addBtn").textContent = editingId ? "Update item in quote list" : "Add to quote list";
  }

  function clampDims() {
    design.width = Math.min(C.maxWidthIn, Math.max(C.minWidthIn, design.width || C.minWidthIn));
    design.height = Math.min(C.maxHeightIn, Math.max(C.minHeightIn, design.height || C.minHeightIn));
  }

  function wireBuilder() {
    $("units").addEventListener("change", (e) => { units = e.target.value; syncFormFromDesign(); updatePreview(); renderCart(); });
    $("preset").addEventListener("change", (e) => {
      const p = C.presets[+e.target.value];
      if (p) { design.width = p[1]; design.height = p[2]; syncFormFromDesign(); updatePreview(); }
    });
    ["width", "height"].forEach((k) => $(k).addEventListener("input", (e) => {
      const v = parseFloat(e.target.value);
      if (!isNaN(v) && v > 0) { design[k] = fromDisp(v); updatePreview(); $("preset").value = ""; }
    }));
    ["width", "height"].forEach((k) => $(k).addEventListener("change", () => { clampDims(); syncFormFromDesign(); updatePreview(); }));
    ["material", "thickness", "font", "align", "corners", "border", "mounting"].forEach((k) =>
      $(k).addEventListener("change", (e) => { design[k] = e.target.value; updatePreview(); }));
    $("qty").addEventListener("input", (e) => { design.qty = Math.max(1, parseInt(e.target.value, 10) || 1); });
    $("ref").addEventListener("input", (e) => { design.ref = e.target.value; });
    $("swatches").addEventListener("change", (e) => { if (e.target.name === "colour") { design.colour = e.target.value; updatePreview(); } });

    const lines = $("lines");
    lines.addEventListener("input", (e) => {
      const row = e.target.closest(".line-row"); if (!row) return;
      const l = design.lines[+row.dataset.i];
      if (e.target.classList.contains("lt")) l.text = e.target.value;
      updatePreview();
    });
    lines.addEventListener("change", (e) => {
      const row = e.target.closest(".line-row"); if (!row) return;
      const l = design.lines[+row.dataset.i];
      if (e.target.classList.contains("lh")) l.h = parseFloat(e.target.value);
      if (e.target.classList.contains("lb")) l.bold = e.target.checked;
      updatePreview();
    });
    lines.addEventListener("click", (e) => {
      if (!e.target.classList.contains("ldel")) return;
      const i = +e.target.closest(".line-row").dataset.i;
      design.lines.splice(i, 1); renderLineControls(); updatePreview();
    });
    $("addLineBtn").addEventListener("click", () => {
      if (design.lines.length >= C.maxLines) return;
      const lastH = design.lines[design.lines.length - 1]?.h || 0.1875;
      design.lines.push({ text: "", h: Math.min(lastH, 0.1875), bold: false });
      renderLineControls(); updatePreview();
      $("lines").querySelector(`.line-row[data-i="${design.lines.length - 1}"] .lt`).focus();
    });
    $("resetBtn").addEventListener("click", () => { design = defaultDesign(); editingId = null; syncFormFromDesign(); updatePreview(); });
    $("addBtn").addEventListener("click", addCurrentToCart);
  }

  /* ---------------- cart ---------------- */
  function loadCart() { try { return JSON.parse(localStorage.getItem(STORE_KEY)) || []; } catch { return []; } }
  function saveCart() { localStorage.setItem(STORE_KEY, JSON.stringify(cart)); }
  const uid = () => Math.random().toString(36).slice(2, 10);
  const clone = (o) => JSON.parse(JSON.stringify(o));

  function addCurrentToCart() {
    if (!design.lines.some((l) => l.text.trim())) { flash("Enter at least one line of text."); return; }
    const fit = checkFit(design);
    if (!fit.ok && !confirm("The text does not fit this plate as shown. Add it anyway? We will confirm layout on the proof.")) return;
    if (editingId) {
      const idx = cart.findIndex((c) => c.id === editingId);
      if (idx >= 0) cart[idx] = { id: editingId, ...clone(design) };
      editingId = null;
    } else {
      cart.push({ id: uid(), ...clone(design) });
    }
    saveCart(); renderCart(); updatePreview();
    flash("Added to quote list.");
  }

  function describe(d) {
    const mountTxt = { none: "No mounting", adhesive: "Adhesive back", "2holes": "2 holes", "4holes": "4 holes", "2holes+adhesive": "2 holes + adhesive" }[d.mounting];
    return [
      `${fmtLen(d.width)} × ${fmtLen(d.height)}`,
      colourById(d.colour).name,
      d.material === "outdoor" ? "UV/outdoor" : "Indoor",
      `${d.thickness} in thick`,
      d.corners === "round" ? "Rounded corners" : "Square corners",
      d.border === "engraved" ? "Border" : null,
      mountTxt
    ].filter(Boolean).join(" · ");
  }

  function renderCart() {
    $("cartCount").textContent = cart.reduce((s, c) => s + (+c.qty || 0), 0);
    $("cartEmpty").hidden = cart.length > 0;
    $("cartActions").hidden = cart.length === 0;
    $("cartList").innerHTML = cart.map((c, i) => `
      <div class="cart-item card" data-id="${c.id}">
        <div class="ci-thumb">${renderSVG(c, { showFit: false })}</div>
        <div class="ci-body">
          <div class="ci-title">#${i + 1} ${c.ref ? `<span class="ref">${esc(c.ref)}</span>` : ""}</div>
          <div class="ci-text">${c.lines.filter((l) => l.text.trim()).map((l) => `${esc(l.text)} <span class="muted">(${fmtLetter(l.h)}${l.bold ? ", bold" : ""})</span>`).join("<br>")}</div>
          <div class="ci-spec small">${esc(describe(c))}</div>
        </div>
        <div class="ci-actions">
          <label class="small">Qty <input type="number" class="ci-qty" min="1" value="${c.qty}"></label>
          <button type="button" class="btn ghost small-btn ci-edit">Edit</button>
          <button type="button" class="btn ghost small-btn ci-dup">Duplicate</button>
          <button type="button" class="btn ghost small-btn danger ci-del">Remove</button>
        </div>
      </div>`).join("");
  }

  function wireCart() {
    const list = $("cartList");
    list.addEventListener("change", (e) => {
      if (!e.target.classList.contains("ci-qty")) return;
      const item = cart.find((c) => c.id === e.target.closest(".cart-item").dataset.id);
      item.qty = Math.max(1, parseInt(e.target.value, 10) || 1);
      saveCart(); renderCart();
    });
    list.addEventListener("click", (e) => {
      const el = e.target.closest(".cart-item"); if (!el) return;
      const idx = cart.findIndex((c) => c.id === el.dataset.id);
      if (e.target.classList.contains("ci-del")) { cart.splice(idx, 1); if (editingId === el.dataset.id) editingId = null; }
      else if (e.target.classList.contains("ci-dup")) cart.splice(idx + 1, 0, { ...clone(cart[idx]), id: uid() });
      else if (e.target.classList.contains("ci-edit")) {
        const { id, ...rest } = clone(cart[idx]);
        design = rest; editingId = id; syncFormFromDesign(); updatePreview();
        $("builder").scrollIntoView({ behavior: "smooth" });
        return;
      } else return;
      saveCart(); renderCart(); updatePreview();
    });
    $("clearCartBtn").addEventListener("click", () => { if (confirm("Remove all items from the quote list?")) { cart = []; editingId = null; saveCart(); renderCart(); updatePreview(); } });
    $("exportCsvBtn").addEventListener("click", () => download(`lamacoid-quote-list.csv`, toCSV(), "text/csv"));
    $("cartPill").addEventListener("click", () => $("quote").scrollIntoView({ behavior: "smooth" }));
  }

  /* ---------------- bulk entry ---------------- */
  function wireBulk() {
    $("bulkFile").addEventListener("change", async (e) => {
      const f = e.target.files[0]; if (!f) return;
      const txt = await f.text();
      // Accept CSV (comma separated) or pipe separated; strip quotes.
      $("bulkText").value = txt.split(/\r?\n/).map((r) => r.includes("|") ? r : r.split(",").map((x) => x.replace(/^"|"$/g, "").trim()).filter(Boolean).join(" | ")).join("\n");
      e.target.value = "";
    });
    $("bulkAddBtn").addEventListener("click", () => {
      const rows = $("bulkText").value.split(/\r?\n/).map((r) => r.trim()).filter(Boolean);
      if (!rows.length) { flash("Paste or load at least one row."); return; }
      const template = design.lines;
      let misfit = 0;
      rows.forEach((row) => {
        const parts = row.split("|").map((x) => x.trim()).slice(0, C.maxLines);
        const lines = parts.map((t, i) => ({ text: t, h: (template[i] || template[template.length - 1]).h, bold: (template[i] || {}).bold ?? false }));
        const item = { id: uid(), ...clone(design), lines, ref: "", qty: design.qty };
        if (!checkFit(item).ok) misfit++;
        cart.push(item);
      });
      saveCart(); renderCart();
      $("bulkText").value = "";
      flash(`${rows.length} tag(s) added.` + (misfit ? ` ${misfit} may not fit; check them in the list.` : ""));
    });
  }

  /* ---------------- export + submit ---------------- */
  const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  function toCSV() {
    const head = ["Item", "Qty", "Ref", "Width_in", "Height_in", "Width_mm", "Height_mm", "Colour", "Material", "Thickness_in", "Corners", "Border", "Mounting", "Font", "Align",
      ...Array.from({ length: C.maxLines }, (_, i) => [`Line${i + 1}`, `Line${i + 1}_height_in`, `Line${i + 1}_bold`]).flat()];
    const rows = cart.map((c, i) => [i + 1, c.qty, c.ref, c.width, c.height, (c.width * MM_PER_IN).toFixed(1), (c.height * MM_PER_IN).toFixed(1),
      colourById(c.colour).name, c.material, c.thickness, c.corners, c.border, c.mounting, c.font.split(",")[0].replace(/'/g, ""), c.align,
      ...Array.from({ length: C.maxLines }, (_, k) => c.lines[k] ? [c.lines[k].text, c.lines[k].h, c.lines[k].bold ? "Y" : "N"] : ["", "", ""]).flat()]);
    return [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
  }

  function itemsAsText() {
    return cart.map((c, i) => `#${i + 1}  Qty ${c.qty}${c.ref ? `  [${c.ref}]` : ""}\n   ${describe(c)}\n` +
      c.lines.filter((l) => l.text.trim()).map((l) => `   "${l.text}"  (${fracIn(l.h)}${l.bold ? ", bold" : ""})`).join("\n")).join("\n\n");
  }

  function quoteRef() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `LL-${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  }

  function download(name, content, type) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function wireQuoteForm() {
    const form = $("quoteForm"), status = $("quoteStatus"), btn = $("submitQuoteBtn");
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      status.className = "status";
      if (!cart.length) { status.textContent = "Add at least one tag to your quote list first."; status.classList.add("err"); return; }
      if (!form.checkValidity()) { form.reportValidity(); return; }
      const fd = Object.fromEntries(new FormData(form).entries());
      if (fd._gotcha) return; // bot
      const ref = quoteRef();
      const totalQty = cart.reduce((s, c) => s + (+c.qty || 0), 0);
      const summary = itemsAsText();
      const payload = {
        _subject: `Lamacoid quote request ${ref} – ${fd.company || fd.name} (${cart.length} designs, ${totalQty} pcs)`,
        quote_reference: ref,
        name: fd.name, company: fd.company, email: fd.email, phone: fd.phone,
        ship_to: fd.shipTo, postal_code: fd.postal, required_by: fd.requiredBy, delivery: fd.delivery, po: fd.po, notes: fd.notes,
        design_count: cart.length, total_pieces: totalQty,
        items: summary,
        items_csv: toCSV()
      };

      if (!C.formEndpoint) {
        // mailto fallback: some mail clients truncate very long links (~2,000 characters).
        const body = `Quote reference: ${ref}\n\nName: ${fd.name}\nCompany: ${fd.company}\nEmail: ${fd.email}\nPhone: ${fd.phone}\nShip to: ${fd.shipTo} ${fd.postal}\nRequired by: ${fd.requiredBy}\nDelivery: ${fd.delivery}\nPO: ${fd.po}\nNotes: ${fd.notes}\n\n--- ITEMS ---\n${summary}`;
        location.href = `mailto:${C.contactEmail}?subject=${encodeURIComponent(payload._subject)}&body=${encodeURIComponent(body)}`;
        status.textContent = `Your email program should open with the request (${ref}). If the list is long, also attach the CSV from "Download list".`;
        status.classList.add("ok");
        return;
      }

      btn.disabled = true; btn.textContent = "Sending…";
      try {
        const res = await fetch(C.formEndpoint, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(payload) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        status.innerHTML = `Thank you. Your request <strong>${ref}</strong> has been sent. A copy of your list was downloaded for your records.`;
        status.classList.add("ok");
        download(`${ref}.csv`, toCSV(), "text/csv");
        cart = []; saveCart(); renderCart(); form.reset();
      } catch (err) {
        status.textContent = `Sending failed (${err.message}). Please download the CSV and email it to ${C.contactEmail}.`;
        status.classList.add("err");
      } finally {
        btn.disabled = false; btn.textContent = "Submit quote request";
      }
    });
  }

  /* ---------------- misc ---------------- */
  let flashTimer;
  function flash(msg) {
    let t = document.querySelector(".toast");
    if (!t) { t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
    t.textContent = msg; t.classList.add("show");
    clearTimeout(flashTimer); flashTimer = setTimeout(() => t.classList.remove("show"), 2600);
  }

  function init() {
    buildStaticControls();
    syncFormFromDesign();
    wireBuilder(); wireCart(); wireBulk(); wireQuoteForm();
    updatePreview(); renderCart();
    $("contactEmail").href = `mailto:${C.contactEmail}`;
    $("contactEmail").textContent = C.contactEmail;
    $("contactPhone").textContent = C.contactPhone;
    $("yr").textContent = new Date().getFullYear();
    // Re-measure once web fonts settle.
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(updatePreview);
  }

  init();
})();
