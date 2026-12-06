# Labrador Lamacoids: designer and quote requests

Website at **labrador-lamacoids.biglandventures.ca**. Customers design lamacoid tags, see a live preview and price, then request a quote. You get an email with a PDF proof sheet and the full specifications.

**Deploying for the first time?** Follow [DEPLOY.md](DEPLOY.md) step by step.

## What it does
- **Four tag types:** panel tags (nameplates), pipe tags (with flow arrows), valve tags (round, square or octagon, numbered in runs), and ring tags for 22 mm and 30 mm push-buttons and pilot lights.
- **Materials:** 1/16" and 1/8" two-ply laminate in ten standard industrial colour pairs.
- **Live price** as the customer designs. Pricing runs on the server only (`src/pricing.json`):
  - engraved laminate: $1.40 per sq in for 1/16", $1.90 per sq in for 1/8"
  - plus $0.50 per sq in when adhesive backing is chosen
  - area = overall width × height. Round, octagon and ring tags use their bounding rectangle.
  - holes, radius corners and bevel are free. No minimums and no quantity breaks.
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
| Colours offered | `COMBOS` in **both** `src/engine.js` and `public/app.js` | commit and push |
| Brand name, pickup text, emails | Render dashboard → Environment | Render restarts |
| Minimum letter height | `limits.minLetterIn` in `src/config.js` | commit and push |
| Fonts used for proofs | add TTF files to `fonts/` (see fonts/README.md) | commit and push |

`src/engine.js` (server) and `public/app.js` (browser preview) each contain a copy of the layout code. Change both together. The server's result is the one that gets priced and proofed.

## Run on your own computer (optional)
Needs Node.js 22.13 or newer.

    npm install
    cp .env.example .env      # edit if you like; works as-is for testing
    npm start                 # open http://localhost:3000
    npm test                  # automated checks

With no email settings, emails are saved as `.eml` files in `data/outbox/`, so you can test without sending anything.

## Known limits
- Prices are estimates before HST and shipping. You confirm the final quote by email. There are no payments, shipping rates or customer accounts.
- Ring tags have straight text above and below a centred hole. There is no curved text and no anti-rotation tab.
- The pipe colour classes are a reference only. Confirm them against the standard your customer's site uses.
- English only.
