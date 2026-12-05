# Labrador Lamacoids: tag designer & quote request

Static website (HTML/CSS/JS, no build step) hosted on GitHub Pages at https://biglandventures.ca

![screenshot](docs-screenshot.png)

## Files
| File | Purpose |
|---|---|
| `index.html` | Page layout |
| `css/styles.css` | Styling |
| `js/config.js` | **Edit this**: form endpoint, email, sizes, colours, letter heights |
| `js/builder.js` | Designer, quote list, bulk entry, CSV export, submit |
| `CNAME` | Custom domain for GitHub Pages |

## 1. Quote submissions
1. Create a free form at https://formspree.io and set its notification email.
2. Paste the endpoint (`https://formspree.io/f/xxxxxxx`) into `formEndpoint` in `js/config.js`.
3. Without an endpoint the site falls back to opening the customer's email program.

## 2. Publish on GitHub Pages
```bash
git remote add origin https://github.com/<your-username>/labrador-lamacoids.git
git push -u origin main
```
GitHub → repo → Settings → Pages → Source: *Deploy from a branch*, `main` / root.
Custom domain: `biglandventures.ca` → Save → tick **Enforce HTTPS** once the certificate is issued.

## 3. DNS at your domain registrar
| Type | Host | Value |
|---|---|---|
| A | @ | 185.199.108.153 |
| A | @ | 185.199.109.153 |
| A | @ | 185.199.110.153 |
| A | @ | 185.199.111.153 |
| CNAME | www | `<your-username>.github.io` |

Delete any existing A/CNAME records for `@` and `www` (e.g. registrar parking page) first.
Recommended: verify the domain under GitHub → Settings (account) → Pages to prevent takeover.
