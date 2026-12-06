# Labrador Lamacoids: designer and quote requests

Website at **labrador-lamacoids.biglandventures.ca**. Customers design lamacoid tags, see a live preview and price, then request a quote. You get an email with a PDF proof sheet and the full specifications.

**Deploying for the first time?** Follow [DEPLOY.md](DEPLOY.md) step by step.

## What it does
- **Four tag types:**
  - panel tags (nameplates)
  - pipe tags, with flow arrows
  - valve tags: round, square or octagon, numbered as a series from a start number to an end number
  - ring tags for 22 mm and 30 mm push-buttons and pilot lights. Round ring tags come in 60 mm or 90 mm with curved text; rectangular ones have straight text. The button hole can be plain or keyed, and there are quick-pick legends (START, STOP, RESET, …).
- **Mounting:** screw holes, tie-wrap slots (the customer enters the tie width and thickness, and slot clearance is added automatically), or none.
- **Materials:** 1/16" and 1/8" two-ply laminate in six colour pairs: White/Black, Black/White, Red/White, Yellow/Black, Blue/White and Green/White. No bevelled edges.
- **Live price** as the customer designs. Pricing runs on the server only (`src/pricing.json`):
  - engraved laminate: $1.40 per sq in for 1/16", $1.90 per sq in for 1/8"
  - plus $0.50 per sq in when adhesive backing is chosen
  - area = overall width × height. Round, octagon and ring tags use their bounding rectangle.
  - holes, tie-wrap slots and radius corners are free. No minimums and no quantity breaks.
- **Quote form:** contact details, plus questions about the application and environment (purpose, indoor/outdoor, UV, temperature, exposure, mounting surface, hazardous location, standard, needed-by date).
- **On submit:**
  - the quote is saved with a number such as `Q20261206-0001`
  - a PDF proof sheet is built: a cover page with customer details, application answers and an order summary, then one section per tag type with each tag drawn at actual size and its full specifications
  - **you** receive an email with the details, the PDF and the quote data (JSON)
  - the **customer** receives the PDF and an "approve artwork" link (turn this off with `SEND_CUSTOMER_COPY=false`)
- **Admin page:** `/admin` (password protected) lists quotes and downloads proofs.

## Changing things
| To change | Edit | Then |
|---|---|---|
| Prices | `src/pricing.json` | commit and push to GitHub; Render redeploys |
| Colours, ring sizes, ring legends, tie-wrap sizes, keyway sizes | top of `public/geometry.js` | commit and push |
| Site colours (Labrador flag) | `:root` at the top of `public/style.css` | commit and push |
| Brand name, pickup text, emails | Render dashboard → Environment | Render restarts |
| Minimum letter height | `limits.minLetterIn` in `src/config.js` | commit and push |
| Fonts used for proofs | add TTF files to `fonts/` (see fonts/README.md) | commit and push |

All layout and drawing code is in **one file, `public/geometry.js`**. The browser preview and the server (pricing and PDF) both use it, so they can't drift apart. `src/engine.js` holds the input checks and pricing, and `public/app.js` holds the page controls.

## Run on your own computer (optional)
Needs Node.js 22.13 or newer.

    npm install
    cp .env.example .env      # edit if you like; works as-is for testing
    npm start                 # open http://localhost:3000
    npm test                  # automated checks

With no email settings, emails are saved as `.eml` files in `data/outbox/`, so you can test without sending anything.

## Known limits
- Prices are estimates before HST and shipping. You confirm the final quote by email. There are no payments, shipping rates or customer accounts.
- The keyway (anti-rotation notch) sizes are typical values: 22 mm uses a 3.2 × 1.7 mm notch, 30 mm uses 4.8 × 3.2 mm. Check them against the manufacturer's cut-out drawing for the operators.
- The pipe colour classes are a reference only. Confirm them against the standard your customer's site uses.
- English only.
