'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const pricing = require('../lib/pricing');
const tax = require('../lib/tax');
const invoice = require('../lib/invoice');
const reports = require('../lib/reports');

test('Invoice reflects the billed order total and HSN GST breakdown', () => {
  const order = {
    subtotal: 1210,
    discount: 60.5,
    tax: 155.61,
    total: 1305.11,
    coupon: 'WELCOME',
    items: [
      { id: 6, name: 'Ghee', sku: 'DRY-001', hsn: '0405', price: 450, qty: 2 },
      { id: 9, name: 'Coffee', sku: 'BEV-002', hsn: '0901', price: 310, qty: 1 }
    ]
  };

  const billed = pricing.computeTotals(order.items, order.coupon);
  const figures = invoice.computeInvoiceFigures(order);
  assert.deepEqual(
    { subtotal: figures.subtotal, discount: figures.discount, tax: figures.tax, cgst: figures.cgst, sgst: figures.sgst, total: figures.total },
    { subtotal: billed.subtotal, discount: billed.discount, tax: billed.tax, cgst: billed.cgst, sgst: billed.sgst, total: billed.total }
  );
  assert.deepEqual(figures.rows.map((row) => row.gstPercent), billed.lines.map((line) => line.gstPercent));
  assert.deepEqual(figures.rows.map((row) => row.lineTax), billed.lines.map((line) => line.tax));
});

test('CURRENT BEHAVIOUR: order pricing applies coupon before HSN GST and splits GST', () => {
  const items = [
    { id: 6, name: 'Ghee', hsn: '0405', price: 450, qty: 2 },
    { id: 9, name: 'Coffee', hsn: '0901', price: 310, qty: 1 }
  ];

  assert.deepEqual(pricing.computeTotals(items, 'WELCOME'), {
    subtotal: 1210,
    discount: 60.5,
    taxable: 1149.5,
    tax: 155.61,
    cgst: 77.81,
    sgst: 77.8,
    total: 1305.11,
    lines: [
      { id: 6, name: 'Ghee', hsn: '0405', gstPercent: 12, gross: 900, discount: 45, taxable: 855, tax: 102.6, net: 957.6 },
      { id: 9, name: 'Coffee', hsn: '0901', gstPercent: 18, gross: 310, discount: 15.5, taxable: 294.5, tax: 53.01, net: 347.51 }
    ]
  });
});

test('Invoice uses HSN slabs when stored order lines omit gstRate', () => {
  const order = {
    id: 1006,
    coupon: 'WELCOME',
    items: [
      { id: 6, name: 'Ghee', sku: 'DRY-001', hsn: '0405', price: 450, qty: 2 },
      { id: 9, name: 'Coffee', sku: 'BEV-002', hsn: '0901', price: 310, qty: 1 }
    ]
  };

  const figures = invoice.computeInvoiceFigures(order);
  assert.deepEqual({
    subtotal: figures.subtotal,
    discount: figures.discount,
    tax: figures.tax,
    cgst: figures.cgst,
    sgst: figures.sgst,
    total: figures.total,
    rowRates: figures.rows.map((row) => row.gstPercent)
  }, {
    subtotal: 1210,
    discount: 60.5,
    tax: 155.61,
    cgst: 77.81,
    sgst: 77.8,
    total: 1305.11,
    rowRates: [12, 18]
  });
});

test('Invoice honors decimal gstRate using the pricing tax resolver', () => {
  const line = { name: 'Reduced slab item', price: 100, qty: 1, gstRate: 0.05 };

  assert.equal(tax.getRateForItem(line), 0.05);
  assert.deepEqual(
    { tax: invoice.computeInvoiceFigures({ items: [line] }).tax, rowRate: invoice.computeInvoiceFigures({ items: [line] }).rows[0].gstPercent },
    { tax: 5, rowRate: 5 }
  );
});

test('Invoice uses the order coupon cap and discount base', () => {
  const order = {
    coupon: 'SAVE10',
    items: [{ name: 'Groundnut oil', hsn: '1508', price: 1120, qty: 2 }]
  };

  const orderTotals = pricing.computeTotals(order.items, order.coupon);
  const invoiceFigures = invoice.computeInvoiceFigures(order);
  assert.deepEqual(
    { orderDiscount: orderTotals.discount, orderTax: orderTotals.tax, orderTotal: orderTotals.total },
    { orderDiscount: 150, orderTax: 104.5, orderTotal: 2194.5 }
  );
  assert.deepEqual(
    { invoiceDiscount: invoiceFigures.discount, invoiceTax: invoiceFigures.tax, invoiceTotal: invoiceFigures.total },
    { invoiceDiscount: 150, invoiceTax: 104.5, invoiceTotal: 2194.5 }
  );
});

test('CURRENT BEHAVIOUR: GST reconciliation can report a mismatch with zero total delta and skips cancelled orders', () => {
  const db = {
    orders: [
      {
        id: 1,
        date: '01/01/2022',
        customer: 'In memory',
        status: 'completed',
        subtotal: 100,
        discount: 0,
        tax: 20,
        total: 118,
        items: [{ name: 'Item', price: 100, qty: 1 }]
      },
      {
        id: 2,
        date: '02/01/2022',
        status: 'cancelled',
        subtotal: 100,
        discount: 0,
        tax: 0,
        total: 0,
        items: [{ name: 'Cancelled item', price: 100, qty: 1 }]
      }
    ],
    products: [],
    customers: []
  };

  assert.deepEqual(reports.getGstReconciliation(db), {
    totalChecked: 1,
    mismatchCount: 1,
    totalDelta: 0,
    rows: [{
      orderId: 1,
      date: '01/01/2022',
      customer: 'In memory',
      coupon: '',
      ledgerSubtotal: 100,
      ledgerDiscount: 0,
      ledgerTax: 20,
      ledgerTotal: 118,
      invoiceDiscount: 0,
      invoiceTax: 18,
      invoiceTotal: 118,
      delta: 0,
      matched: false
    }]
  });
});
