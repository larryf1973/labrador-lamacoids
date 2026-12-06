'use strict';
const cfg = require('./src/config');
const fonts = require('./src/fonts');
const { createApp } = require('./src/app');

fonts.verifyAll();                         // fail fast if a font file is missing
const { app } = createApp(cfg);
const mail = cfg.resendKey ? 'Resend API' : cfg.smtp.host ? 'SMTP ' + cfg.smtp.host : 'DEV - writing .eml files to data/outbox';
app.listen(cfg.port, () => {
  console.log(`${cfg.brand} listening on :${cfg.port}  (mail: ${mail}; shop email: ${cfg.shopEmail || 'NOT SET'})`);
  if (!cfg.admin.user) console.log('Admin disabled (set ADMIN_USER / ADMIN_PASS to enable /admin).');
});
