'use strict';
/*
 * What the laser has to do for one tag, from its layout: the raster (engrave) blocks and the
 * total cut length. The back-office cost calculator turns this into minutes using the engrave
 * and cut settings (src/costing.js laserMinutes). Approximate by design: text is taken as its
 * line width x letter height, arrows and logos as their boxes.
 */
const geo = require('../public/geometry.js');

function laserGeom(d, L) {
  const W = L.W, H = L.H, engrave = [];
  if (!L.placeholder) {
    (L.lines || []).forEach((l) => {
      if (!l.text) return;
      if (l.box) engrave.push({ w: l.box.w, h: l.box.h });                       // inverted line: whole box engraved
      else if (l.arc) {
        // Curved ring text: about 0.62 em per character plus letter spacing; the curve adds height.
        const w = l.text.length * (0.62 * l.fs + (l.ls || 0));
        engrave.push({ w: Math.min(w, 2 * l.arc.r + l.fs), h: 1.4 * l.fs });
      } else engrave.push({ w: l.tw || 0, h: Math.max(l.cap || 0, 0.75 * (l.fs || 0)) });
    });
  }
  if (L.arrow && L.arrow !== 'none') {
    const n = L.arrow === 'both' ? 2 : 1;
    for (let i = 0; i < n; i++) engrave.push({ w: L.arrowLen, h: 0.6 * H });
  }
  if (L.logo && d.logo) engrave.push({ w: L.logo.w, h: L.logo.h });

  // Cut length (in): outline + holes + slots + button hole.
  let cut;
  const roundTag = (d.type === 'valve' && d.shape === 'round') || (d.type === 'ring' && d.ringShape === 'round');
  if (roundTag) cut = Math.PI * W;
  else if (d.type === 'valve' && d.shape === 'octagon') cut = 8 * W / (1 + Math.SQRT2);
  else { const r = d.type === 'valve' ? 0 : (d.radius || 0); cut = 2 * (W + H) - (8 - 2 * Math.PI) * r; }
  let shapes = 1;
  const hd = geo.holeDiaOf(d);
  if (d.type !== 'ring' && (d.mount === 'holes' || d.mount === 'rivets') && d.holes > 0) { cut += d.holes * Math.PI * hd; shapes += d.holes; }
  if (d.type !== 'ring' && d.mount === 'tie') {
    geo.tieSlots(d, W, H).forEach((s) => { const a = Math.max(s.w, s.h), b = Math.min(s.w, s.h); cut += 2 * (a - b) + Math.PI * b; shapes += 1; });
  }
  if (L.ring) { cut += 2 * Math.PI * L.ring.r + (L.ring.keyed ? 2 * L.ring.keyD : 0); shapes += 1; }
  return { engrave: engrave.filter((e) => e.w > 0 && e.h > 0), cutIn: cut, shapes };
}

module.exports = { laserGeom };
