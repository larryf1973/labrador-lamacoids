# Labrador Lamacoids: designer and quote requests

Website at **labrador-lamacoids.biglandventures.ca**. Customers design lamacoid tags, see a live preview and price, then request a quote. You get an email with a PDF proof sheet and the full specifications.

**Deploying for the first time?** Follow [DEPLOY.md](DEPLOY.md) step by step.

## What it does
- **Four tag types:**
  - panel tags (nameplates)
  - pipe labels, with flow arrows, a size suggested from the pipe size (ASME A13.1), and tie-wrap mounting by default
  - valve tags: round, square or octagon, numbered as a series from a start number to an end number
  - ring tags for 22 mm and 30 mm push-buttons and pilot lights. Round ring tags come in 60 mm or 90 mm with curved text; rectangular ones have straight text. The button hole can be plain or keyed, and there are quick-pick legends (START, STOP, RESET, …).
- **Mounting:** screw holes, rivet holes (3/32" to 3/16" rivets, drilled to the usual clearance sizes), tie-wrap slots (the customer enters the tie width and thickness, and slot clearance is added automatically), or none.
- **Logo or artwork** (panel tags and pipe labels): customers drag a file onto the page or click to choose one (SVG, PDF, PNG, JPG or WEBP, up to 10 MB). They place it above or below the text, small, medium or large. The preview shows it in the letter colour, as it will engrave. The proof sheet draws PNG, JPG and SVG artwork; PDF artwork shows as a labelled box.
- **Reference photo:** on any tag, customers can add a photo of an existing tag they want copied (JPG, PNG, WEBP or HEIC). It goes on the proof sheet. The logo and photo files are attached to your quote email, and linked from the order page in the back office.
- **Fonts:** Arimo, Roboto, Montserrat, Oswald (condensed), Tinos (serif) and Cousine (mono), regular weight. Bold is a per-line style on panel tags and pipe labels, and a single **Bold text** switch on valve and ring tags. Older saved designs that used a bold or stencil font are switched over automatically.
- **Tie-wrap slot positions:** optional distances from the left/right edges and the top/bottom edges to the slot centres. Valve tags take the top edge only. Leave them blank for automatic placement.
- **Colour swatches:** customers click a sample showing the letter colour on the face colour (Black on White, White on Black, Black on Yellow, and so on).
- **Inches or millimetres:** a switch at the top of the Size section shows every size and input in the customer's choice of unit. Prices stay per square inch.
- **Customer accounts:** one account per email address, with a password and a "Forgot password" email link. The **New job / Open job / Edit job / Job details / Save job** buttons save tag lists, reopen them, and show pending and past orders with their status, price, tracking, proof and invoices. **Reorder** copies a past job. A submitted job keeps its tags exactly as quoted; changes go into a copy.
- **Material:** 1.3 mm (0.051") two-ply ABS only, in six colour pairs: White/Black, Black/White, Red/White, Yellow/Black, Blue/White and Green/White. No bevelled edges.
- **Live price** as the customer designs. Pricing runs on the server only (`src/pricing.json`):
  - engraved 1.3 mm ABS: $1.40 per sq in
  - plus $0.07 per sq in when adhesive backing is chosen (shown next to the checkbox, from `src/pricing.json`)
  - area = overall width × height. Round, octagon and ring tags use their bounding rectangle.
  - holes, tie-wrap slots and radius corners are free. No minimums and no quantity breaks.
- **Quote form:** contact details, plus questions about the application and environment (purpose, indoor/outdoor, UV, temperature, exposure, mounting surface, hazardous location, standard, needed-by date).
- **On submit:**
  - the quote is saved with a number such as `Q20261206-0001`
  - a PDF proof sheet is built: a cover page with customer details, application answers and an order summary, then one section per tag type with each tag and its full specifications. Tags that fit a letter page are drawn at 1:1; larger ones are drawn at the next standard scale that fits (1:1.25, 1:1.5, 1:2, 1:2.5, 1:3, 1:4 ...). The scale and a 1 in check bar are printed under every drawing.
  - **you** receive an email with the details, the PDF and the quote data (JSON)
  - the **customer** receives the PDF and an "approve artwork" link (turn this off with `SEND_CUSTOMER_COPY=false`)
- **Back office at `/admin`** (ADMIN_USER / ADMIN_PASS):
  - quotes and orders, with filters by status and a search box
  - each order page shows the customer, application answers and tags (with drawings), and lets you set your price, shipping, tax, status (New → Reviewing → Quoted → Approved → In production → Shipped → Completed, or Cancelled), carrier and tracking number, internal notes, and an optional email to the customer
  - **Invoices:** create one from an order's totals (numbered `INV-2026-0001`), view the PDF, email it to the customer, mark it paid or void it. The invoice list shows the amount outstanding.
  - **Cost calculator** on each order page (back office only; costs and mark-up never reach the public site or the customer):
    - inputs per job: 1.3 mm 2-ply ABS sheet price ($/sheet) and sheet size (L x W in), a "charge for full sheets" option, tag spacing and sheet edge margin, adhesive backing $/sq in, laser machine rate $/h, Omtech Polar engrave and cut settings for 1.3 mm ABS (speeds, line interval, overscan, cut passes, per-tag travel time, a calibration factor; power is recorded but does not change time), labour rate $/h, design and setup hours and order admin hours for the order, mark-up % on cost, item discount % (job-wide, or per item)
    - design, setup and admin labour is spread over the tags in proportion to each tag's area
    - laser minutes per tag are calculated: engrave lines (letter height / line interval) x (text width + 2 x overscan) / engrave speed, plus cut length x passes / cut speed, plus travel time, x the calibration factor. Arrows and logos count as their boxes; curved ring text is estimated. Any item can be overridden by typing minutes
    - tags are nested on sheets one stock colour at a time (shelf packing, long side along the sheet length), with a to-scale drawing of each sheet and its % used. Material is the sheet price per sq in x tag area, or with "full sheets" ticked, every sheet used shared over that colour's tags by area
    - each field opens with the values you used last (stored on the server, so any computer you sign in from gets them)
    - per tag: material, laser, share of setup, cost, suggested price (cost x (1 + mark-up)), final price after discount, final $/sq in, and the website estimate for comparison; job totals with gross profit and margin
    - **Create customer quote** saves the price as your price, builds a quote-and-proof PDF (net prices only), sets the status to Quoted, and emails the customer the PDF with an approval link. The approval page shows the priced items and totals. Invoices created afterwards use the quoted unit prices.
  - **Proof revisions & change requests:** on each order page.
    - On the approval link the customer can **click** a tag to drop a numbered pin, or **drag** to draw an arrow, type a note for each, add general comments, and press **Request changes**. The notes are saved to the order, the status becomes *Changes requested*, and the shop gets an email.
    - The order page shows the marked-up drawings, the notes and a change log (revision, date, what, who asked).
    - **Edit design and issue Rev B** opens the designer with the order's tags (back-office login). Edit them, describe what changed, and save: the order moves to the next revision letter (A, B, C ...), the proof PDF is rebuilt with the letter and the revision history, and the open requests are marked addressed. Then re-check the price and use **Create customer quote** to send the new revision.
    - **Approval locks the design.** After the customer approves, change requests and edits are refused; **Start a new quote from this design** copies it into a new quote (Rev A) for the change.
    - Revisions are unlimited by default. To include a set number in the price, set `FREE_REVISIONS` (e.g. `2`) in Render; once they are used, the approval page tells the customer further changes may be charged.
  - **Customers:** registered accounts and their quote counts.
  - **Production file for LightBurn:** on each order page, **Download SVG** nests the order's tags (each repeated by its quantity) on laser sheets, one stock colour per sheet. The file is in millimetres with text converted to outlines. Black fill is engrave; red hairline is cut (outline, holes, slots, button holes). Orders too big for one sheet get one download per sheet. Sheet size is set by `LASER_SHEET_IN` (default `19x12`, width x height in inches, width along the laser's X axis). Raster logos come in as images; SVG logos come in their own colours, so check their layer. PDF artwork shows as a blue dashed box (set to no output) for you to import by hand.

## Page layout
The design steps run down the left: type, size (with the inch/mm switch), colour, text, logo, then options. The preview, tag list and quote form stay in view on the right; that column scrolls on its own when the pointer is over it.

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

## Settings for invoices (Render → Environment)
| Key | Example | Notes |
|---|---|---|
| `BUSINESS_ADDRESS` | `Big Land Ventures \| Churchill Falls, NL A0R 1A0` | shown on invoices; use `\|` between lines |
| `GST_NUMBER` | `123456789 RT0001` | leave blank if you are not GST/HST registered |
| `PAYMENT_TERMS` | `Due within 30 days. E-transfer to …` | printed on invoices and in the invoice email |
| `HOME_PROVINCE` | `NL` | sets the tax on pickup orders |
| `INVOICE_DUE_DAYS` | `30` | |

Tax defaults to **0%** (small supplier, not GST/HST registered); invoices, quotes and emails then show no tax line. Once registered, set `CHARGE_TAX=true` in Render and tax defaults to GST/HST by ship-to province (NL 15%, NS 14%, ON 13%, NB/PE 15%, other provinces 5% GST). You can change the rate on each order. PST/QST are not handled. Confirm current rates and whether you need to register with the CRA.

## Run on your own computer (optional)
Needs Node.js 22.13 or newer.

    npm install
    cp .env.example .env      # edit if you like; works as-is for testing
    npm start                 # open http://localhost:3000
    npm test                  # automated checks

With no email settings, emails are saved as `.eml` files in `data/outbox/`, so you can test without sending anything.

## Known limits
- Prices are estimates before shipping. You confirm the final quote by email. There are no payments, shipping rates or customer accounts.
- The keyway (anti-rotation notch) sizes are typical values: 22 mm uses a 3.2 × 1.7 mm notch, 30 mm uses 4.8 × 3.2 mm. Check them against the manufacturer's cut-out drawing for the operators.
- The pipe colour classes are a reference only. Confirm them against the standard your customer's site uses.
- English only.
