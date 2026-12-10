'use strict';
/* Order workflow and sales-tax defaults, shared by the customer pages, back office and emails. */

// [key, back-office label, customer-facing label]
const STATUSES = [
  ['new', 'New request', 'Quote requested'],
  ['proof_sent', 'Proof sent', 'Quote requested'],          // older quotes only
  ['reviewing', 'Reviewing', 'Under review'],
  ['quoted', 'Quoted', 'Quote sent - awaiting your approval'],
  ['changes_requested', 'Changes requested', 'Changes requested - we are revising your proof'],
  ['approved', 'Approved', 'Approved'],
  ['in_production', 'In production', 'In production'],
  ['shipped', 'Shipped / ready', 'Shipped / ready for pickup'],
  ['completed', 'Completed', 'Completed'],
  ['cancelled', 'Cancelled', 'Cancelled']
];
const KEYS = STATUSES.map((s) => s[0]);
const adminLabel = (k) => (STATUSES.find((s) => s[0] === k) || [k, k])[1];
const customerLabel = (k) => (STATUSES.find((s) => s[0] === k) || [k, k, k])[2];
const PAST = ['completed', 'cancelled'];
// Once the customer approves, the design is locked: any change after that needs a new quote.
const LOCKED = ['approved', 'in_production', 'shipped', 'completed'];
const isLocked = (k) => LOCKED.includes(k);

/*
 * GST/HST by province (combined rate). PST/QST are not included. Defaults only: the back office
 * lets you change the rate on each order. Confirm current rates with the CRA before invoicing.
 */
const TAX = {
  NL: ['HST', 0.15], NB: ['HST', 0.15], NS: ['HST', 0.14], PE: ['HST', 0.15], ON: ['HST', 0.13],
  AB: ['GST', 0.05], BC: ['GST', 0.05], MB: ['GST', 0.05], QC: ['GST', 0.05], SK: ['GST', 0.05],
  NT: ['GST', 0.05], NU: ['GST', 0.05], YT: ['GST', 0.05]
};
function taxFor(quote, homeProvince = 'NL') {
  // Small supplier: no GST/HST unless CHARGE_TAX=true. The rate can still be set on each order.
  if (!require('./config').chargeTax) return { taxLabel: 'GST/HST (not charged)', taxRate: 0 };
  const prov = quote.delivery && quote.delivery.method === 'ship' ? quote.delivery.province : homeProvince;
  const [label, rate] = TAX[prov] || TAX[homeProvince] || ['HST', 0.15];
  return { taxLabel: `${label} (${prov})`, taxRate: rate };
}

module.exports = { STATUSES, KEYS, adminLabel, customerLabel, PAST, LOCKED, isLocked, TAX, taxFor };

const r2 = (n) => Math.round(n * 100) / 100;
/** Final order figures: the back office's prices when set, otherwise the website estimate. */
function orderTotals(quote, homeProvince = 'NL') {
  const f = quote.final || {};
  const dflt = taxFor(quote, homeProvince);
  const subtotal = r2(Number.isFinite(f.subtotal) ? f.subtotal : quote.subtotal);
  const shipping = r2(Number.isFinite(f.shipping) ? f.shipping : 0);
  const taxRate = Number.isFinite(f.taxRate) ? f.taxRate : dflt.taxRate;
  const taxLabel = f.taxLabel || dflt.taxLabel;
  const tax = r2((subtotal + shipping) * taxRate);
  return { estimate: r2(quote.subtotal), subtotal, shipping, taxLabel, taxRate, tax, total: r2(subtotal + shipping + tax), priced: Number.isFinite(f.subtotal) };
}
module.exports.orderTotals = orderTotals;
