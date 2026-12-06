# Putting Labrador Lamacoids online: step by step

Goal: the site live at **https://labrador-lamacoids.biglandventures.ca**, with quote emails reaching you.

How the pieces fit:

```
GitHub (stores the code)  ──auto-deploy──►  Render (runs the app, keeps quotes on a disk)
                                                 ▲                       │
CanSpace DNS: subdomain points here ─────────────┘                       ▼
                                                    Resend (sends the emails and PDFs)
```

You need about 1–2 hours, a credit card for Render (about US$7/month plus about US$0.25/month for a 1 GB disk; check render.com/pricing), and access to your CanSpace account.

---

## Step 1: Code on GitHub
Done when the files in this folder show up at `github.com/larryf1973/labrador-lamacoids`.

If Claude pushed the code for you, skip to Step 2. Otherwise:
1. Sign in to github.com, click **+** → **New repository**, name it `labrador-lamacoids`, choose **Private**, leave every box unticked, and click **Create repository**.
2. On the empty repo page, click **uploading an existing file**.
3. Unzip `labrador-lamacoids.zip` on your computer. Open the folder and drag **everything inside it** into the browser, including the `public`, `src`, `test` and `fonts` folders. Don't drag the folder itself.
4. Click **Commit changes**.

## Step 2: Create the Render service
1. Go to render.com, sign up, and choose **Sign in with GitHub**.
2. Allow Render to see the `labrador-lamacoids` repo. You can limit it to that one repo.
3. In the Render dashboard, click **New** → **Blueprint**, then pick the `labrador-lamacoids` repo. Render reads `render.yaml` and shows one web service with a 1 GB disk on the Starter plan.
4. Render asks for the values marked secret:
   - `SHOP_EMAIL` is already set to larry.flemming@gmail.com in `render.yaml`.
   - `ADMIN_USER`: any username, for the `/admin` page.
   - `MAIL_FROM` and `RESEND_API_KEY`: leave blank for now (Step 4).
5. Click **Apply** / **Deploy**. The first build takes a few minutes.
6. When it says **Live**, open the `https://labrador-lamacoids-xxxx.onrender.com` address Render shows. You should see the designer.
7. Find your admin password: service → **Environment** → `ADMIN_PASS`. Render generated it; reveal it and save it in your password manager.

## Step 3: Point your subdomain at Render (CanSpace)
1. In Render: service → **Settings** → **Custom Domains**. `labrador-lamacoids.biglandventures.ca` should already be listed from `render.yaml`. If it isn't, add it. Render shows the DNS record to create, normally a **CNAME** pointing to `labrador-lamacoids-xxxx.onrender.com`. **Use the exact value Render shows.**
2. Sign in to CanSpace. Find the DNS settings for `biglandventures.ca`. Depending on your package this is a **DNS Management / Manage DNS** page in the client area, or the **Zone Editor** in cPanel. I haven't seen CanSpace's current screens; send a screenshot if you can't find it.
3. Add a record:
   | Type | Name / Host | Value / Points to | TTL |
   |---|---|---|---|
   | CNAME | `labrador-lamacoids` | the value Render showed | default (e.g. 3600) |

   Some panels want the full name `labrador-lamacoids.biglandventures.ca.` (with a trailing dot) instead of just `labrador-lamacoids`.
4. Back in Render, click **Verify**. DNS can take from a few minutes to a few hours. Render then issues the HTTPS certificate automatically.
5. Done when https://labrador-lamacoids.biglandventures.ca loads with a padlock.

## Step 4: Email (Resend)
Without this step, quotes are still saved and appear in `/admin`, but no emails go out.

1. Sign up at resend.com (it has a free tier; check the current limits there).
2. **Domains** → **Add domain** → `biglandventures.ca`. Resend lists 2–4 DNS records (TXT/MX for SPF and DKIM). Add each one in CanSpace DNS exactly as shown, then click **Verify** in Resend.
   - If biglandventures.ca already has an SPF record (a TXT starting `v=spf1`), don't add a second one. Merge them, and ask if you're unsure.
3. **API Keys** → **Create API key** with **Sending access**. Copy it; it's shown only once.
4. In Render: service → **Environment** → set:
   - `RESEND_API_KEY` = the key
   - `MAIL_FROM` = `Labrador Lamacoids <quotes@biglandventures.ca>` (any address on the verified domain works for sending; replies go to `SHOP_EMAIL`)
5. Save. Render restarts the service.

## Step 5: Test end to end
1. Open the site on your computer and on your phone.
2. Design one of each type (panel, pipe, valve, ring) and add them to the list. Check that the prices make sense:
   - a 3" × 1" panel tag, 1/16" = 3 sq in × $1.40 = **$4.20**
   - the same in 1/8" = 3 × $1.90 = **$5.70**
   - 1/16" with adhesive = 3 × ($1.40 + $0.50) = **$5.70**; 1/8" with adhesive = 3 × $2.40 = **$7.20**
3. Fill in the quote form using **your own** email as the customer, and submit.
4. You should receive **two** emails: the shop copy (to `SHOP_EMAIL`) and the customer copy, each with `Proof-Q….pdf`. Check spam.
5. Open the PDF and check the drawings and specs. Print one page at 100% and measure a tag with a ruler.
6. Click **approve** in the customer email. You should get an "Artwork APPROVED" email.
7. Open `https://labrador-lamacoids.biglandventures.ca/admin` and sign in. The quote should be listed.

## Making changes later
Edit a file on GitHub (open it → pencil icon → **Commit changes**). Render redeploys automatically in a couple of minutes. Prices are in `src/pricing.json`.

## If something goes wrong
- **Site won't load:** Render → service → **Logs**. Copy the red lines and send them to Claude.
- **No emails:** check the Logs for `Resend 4xx`. The usual causes are a domain that isn't verified yet in Resend, or a `MAIL_FROM` that isn't on the verified domain.
- **Quotes disappeared after a deploy:** check that `DATA_DIR` is `/var/data` and that the disk is attached (service → **Disks**).
- **Backups:** quotes live in `/var/data/quotes.db` on the Render disk. Render takes disk snapshots (see Disks → Snapshots), and every quote is also in your email as JSON plus PDF.

## Before you take real orders
- Confirm the colour list in `COMBOS` matches your laminate stock.
- Set your engraver's real minimum letter height (`src/config.js`, currently 0.1").
- Add a short privacy notice. You're collecting names, emails and addresses, so Canadian privacy law (PIPEDA) applies; get advice if unsure.
