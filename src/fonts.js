'use strict';
/*
 * Font registry shared by the layout engine (text measurement) and the PDF proof renderer.
 * Keys must match the font names offered in the browser UI.
 *
 * Production: drop full TTF/OTF files into ./fonts named "<Family>-<weight>.ttf",
 * e.g. fonts/Arimo-700.ttf, fonts/SairaStencilOne-400.ttf. These override the bundled
 * @fontsource files (Latin subset, fine for English/French) and should be the SAME files
 * your engraving software uses, otherwise proofs will not match production.
 */
const fs = require('fs');
const path = require('path');
const fontkit = require('fontkit');

const FONTS = {
  'Arimo': { fam: 'Arimo', w: 400, pkg: 'arimo' },
  'Arimo Bold': { fam: 'Arimo', w: 700, pkg: 'arimo' },
  'Roboto': { fam: 'Roboto', w: 400, pkg: 'roboto' },
  'Roboto Bold': { fam: 'Roboto', w: 700, pkg: 'roboto' },
  'Montserrat': { fam: 'Montserrat', w: 400, pkg: 'montserrat' },
  'Montserrat Bold': { fam: 'Montserrat', w: 700, pkg: 'montserrat' },
  'Oswald (condensed)': { fam: 'Oswald', w: 400, pkg: 'oswald' },
  'Oswald Bold (condensed)': { fam: 'Oswald', w: 700, pkg: 'oswald' },
  'Tinos (serif)': { fam: 'Tinos', w: 400, pkg: 'tinos' },
  'Tinos Bold (serif)': { fam: 'Tinos', w: 700, pkg: 'tinos' },
  'Cousine (mono)': { fam: 'Cousine', w: 400, pkg: 'cousine' },
  'Cousine Bold (mono)': { fam: 'Cousine', w: 700, pkg: 'cousine' },
  'Saira Stencil One': { fam: 'Saira Stencil One', w: 400, pkg: 'saira-stencil-one' },
  'Allerta Stencil': { fam: 'Allerta Stencil', w: 400, pkg: 'allerta-stencil' }
};

/*
 * Fonts offered to customers: regular weights only (bold is a per-line style that uses the family's
 * bold file above). Bold and stencil entries stay registered so older saved designs still render.
 */
const MENU = ['Arimo', 'Roboto', 'Montserrat', 'Oswald (condensed)', 'Tinos (serif)', 'Cousine (mono)'];

const FONT_DIR = path.join(__dirname, '..', 'fonts');
const cache = new Map();

function resolveFile(key) {
  const f = FONTS[key];
  const base = `${f.fam.replace(/ /g, '')}-${f.w}`;
  for (const ext of ['ttf', 'otf', 'woff']) {
    const p = path.join(FONT_DIR, `${base}.${ext}`);
    if (fs.existsSync(p)) return p;
  }
  const p = path.join(__dirname, '..', 'node_modules', '@fontsource', f.pkg, 'files', `${f.pkg}-latin-${f.w}-normal.woff`);
  if (fs.existsSync(p)) return p;
  throw new Error(`Font file for "${key}" not found. Put ${base}.ttf in ./fonts or run npm install.`);
}

function load(key) {
  if (!FONTS[key]) key = 'Arimo';
  if (!cache.has(key)) {
    const file = resolveFile(key);
    const font = fontkit.openSync(file);
    const upm = font.unitsPerEm;
    const h = font.glyphForCodePoint(72).bbox;           // 'H' cap height, same basis as the browser preview
    cache.set(key, {
      key, file, font,
      cap: (h && h.maxY ? h.maxY : font.capHeight || 0.72 * upm) / upm,
      width: (t) => font.layout(t).advanceWidth / upm
    });
  }
  return cache.get(key);
}

function metrics(key) { return load(key); }
function filePath(key) { return load(key).file; }
/** Verify every font loads; call at startup so a missing file fails fast. */
function verifyAll() { Object.keys(FONTS).forEach(load); }

/** Key of the bold (700) weight of a font's family, or null if the family has no bold. */
function boldKey(key) {
  const f = FONTS[key]; if (!f) return null;
  return Object.keys(FONTS).find((k) => FONTS[k].fam === f.fam && FONTS[k].w === 700) || null;
}

module.exports = { FONTS, MENU, metrics, filePath, verifyAll, boldKey };
