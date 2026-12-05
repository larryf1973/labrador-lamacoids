/* =====================================================================
   Labrador Lamacoids: site configuration
   Edit this file only; builder.js reads everything from here.
   ===================================================================== */
window.LL_CONFIG = {
  // Where quote requests are sent.
  // 1. Create a free form at https://formspree.io (or Web3Forms / Basin).
  // 2. Paste its endpoint URL below, e.g. "https://formspree.io/f/abcdwxyz".
  // If left empty, the Submit button opens the customer's email program
  // with the full request pre-filled (mailto fallback).
  formEndpoint: "",

  // Shown in footer and used for the mailto fallback.
  contactEmail: "quotes@biglandventures.ca",
  contactPhone: "",

  // Size presets, in inches [width, height].
  presets: [
    ["1 × 3 in", 3, 1],
    ["1 × 4 in", 4, 1],
    ["1.5 × 4 in", 4, 1.5],
    ["2 × 5 in", 5, 2],
    ["3 × 6 in", 6, 3],
    ["4 × 8 in", 8, 4]
  ],

  // Face colour / letter (core) colour combinations.
  colours: [
    { id: "wht-blk", name: "White / Black",  face: "#f6f6f3", core: "#111111" },
    { id: "blk-wht", name: "Black / White",  face: "#151515", core: "#f6f6f3" },
    { id: "red-wht", name: "Red / White",    face: "#b3191f", core: "#f6f6f3" },
    { id: "blu-wht", name: "Blue / White",   face: "#1f4e9c", core: "#f6f6f3" },
    { id: "grn-wht", name: "Green / White",  face: "#1d6b3a", core: "#f6f6f3" },
    { id: "yel-blk", name: "Yellow / Black", face: "#f2c419", core: "#111111" },
    { id: "org-blk", name: "Orange / Black", face: "#e8701a", core: "#111111" },
    { id: "gry-wht", name: "Grey / White",   face: "#6b6e70", core: "#f6f6f3" },
    { id: "wht-red", name: "White / Red",    face: "#f6f6f3", core: "#b3191f" }
  ],

  // Letter heights offered (inches, capital height).
  letterHeights: [0.125, 0.1875, 0.25, 0.3125, 0.375, 0.5, 0.75, 1.0],

  maxLines: 6,
  minWidthIn: 0.5,  maxWidthIn: 24,
  minHeightIn: 0.375, maxHeightIn: 12
};
