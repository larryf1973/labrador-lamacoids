'use strict';
require('dotenv').config();
const path = require('path');

const env = process.env;
module.exports = {
  port: parseInt(env.PORT, 10) || 3000,
  brand: env.BRAND_NAME || 'Labrador Lamacoids',
  pickupText: env.PICKUP_TEXT || 'Local pickup can be arranged. We will confirm details with your quote.',
  baseUrl: (env.BASE_URL || 'http://localhost:3000').replace(/\/+$/, ''),
  dataDir: path.resolve(env.DATA_DIR || path.join(__dirname, '..', 'data')),
  shopEmail: env.SHOP_EMAIL || '',
  mailFrom: env.MAIL_FROM || '',
  // GST/HST: off by default (small supplier, not registered). Set CHARGE_TAX=true once registered.
  chargeTax: env.CHARGE_TAX === 'true',
  // Proof revisions included in the price. 0 = unlimited (the default). When set, the approval page
  // tells the customer once they have used them that further changes may be charged.
  freeRevisions: Math.max(0, parseInt(env.FREE_REVISIONS, 10) || 0),
  homeProvince: (env.HOME_PROVINCE || 'NL').toUpperCase(),          // used for tax on pickup orders
  businessAddress: env.BUSINESS_ADDRESS || '',        // shown on invoices; separate lines with |
  gstNumber: env.GST_NUMBER || '',                    // GST/HST registration number for invoices (leave blank if not registered)
  paymentTerms: env.PAYMENT_TERMS || 'Payment is due within 30 days of the invoice date.',
  invoiceDueDays: parseInt(env.INVOICE_DUE_DAYS, 10) || 30,
  // Laser sheet for LightBurn export, "width x height" in inches (width = laser X axis).
  laserSheet: (() => { const m = /^\s*([\d.]+)\s*x\s*([\d.]+)\s*$/i.exec(env.LASER_SHEET_IN || '19x12'); return m ? { w: +m[1], h: +m[2] } : { w: 19, h: 12 }; })(),
  resendKey: env.RESEND_API_KEY || '',               // email over HTTPS (works on any host); takes priority over SMTP
  sendCustomerCopy: env.SEND_CUSTOMER_COPY !== 'false',
  smtp: {
    host: env.SMTP_HOST || '',
    port: parseInt(env.SMTP_PORT, 10) || 587,
    secure: env.SMTP_SECURE === 'true',
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || ''
  },
  admin: { user: env.ADMIN_USER || '', pass: env.ADMIN_PASS || '' },
  corsOrigin: env.CORS_ORIGIN || '',                 // only if the page is hosted on another origin
  trustProxy: env.TRUST_PROXY ? parseInt(env.TRUST_PROXY, 10) : 0,   // 1 when behind nginx / a load balancer
  quoteRateLimitPerHour: parseInt(env.QUOTE_RATE_LIMIT, 10) || 10,
  limits: {
    maxPlateIn: 24,
    minLetterIn: 0.1,        // PLACEHOLDER: your engraver's practical minimum letter height (in)
    maxItems: 200
  }
};
