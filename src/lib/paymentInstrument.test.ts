import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractInstrumentIdentifierFromText,
  normalizePaymentInstrumentInput,
  resolveTransactionInstrument,
} from './paymentInstrument';
import { computeMonthlySummaryFromTransactions } from './localDb';
import type { Transaction } from '../types';

test('extracts credit card and UPI bank account masks while ignoring payee VPAs and years', () => {
  assert.equal(
    extractInstrumentIdentifierFromText(
      'Rs.485.00 has been debited from account **4821 to VPA swiggy@axisbank SWIGGY INDIA.',
      'UPI'
    ),
    '••4821'
  );

  assert.equal(
    extractInstrumentIdentifierFromText(
      'Your ICICI Bank Credit Card XX4019 has been used for INR 2,499.00 on 16-12-2026.',
      'Credit Card'
    ),
    '••4019'
  );

  assert.equal(
    extractInstrumentIdentifierFromText(
      'Dear SBI User, your A/c X7721-debited by Rs.1,299.00 trf to BESCOM.',
      'UPI'
    ),
    '••7721'
  );

  assert.equal(
    extractInstrumentIdentifierFromText(
      'Thank you for using your HDFC Bank Credit Card ending 9012 at Zomato on 2026.',
      'Credit Card'
    ),
    '••9012'
  );

  // Must not extract payee VPA or calendar year as user's payment instrument
  assert.equal(
    extractInstrumentIdentifierFromText(
      'Paid Rs. 250 via Credit Card in 2026 to VPA merchant@okaxis.',
      'UPI'
    ),
    null
  );
});

test('normalizes manual mask entries and separates credit cards from UPI accounts on the same bank', () => {
  assert.equal(normalizePaymentInstrumentInput('4821'), '••4821');
  assert.equal(normalizePaymentInstrumentInput('XX4019'), '••4019');
  assert.equal(normalizePaymentInstrumentInput('HDFC Regalia 4821'), 'HDFC Regalia 4821');

  const hdfcUpi = resolveTransactionInstrument({
    bank_name: 'HDFC Bank',
    payment_mode: 'UPI',
    payment_instrument: null,
    raw_email_snippet: 'Rs.485.00 debited from account **4821 to VPA swiggy@axisbank.',
    notes: null,
  });

  const hdfcCard = resolveTransactionInstrument({
    bank_name: 'HDFC Bank',
    payment_mode: 'Credit Card',
    payment_instrument: '4821',
    raw_email_snippet: null,
    notes: null,
  });

  assert.equal(hdfcUpi.label, 'HDFC Bank · UPI ••4821');
  assert.equal(hdfcCard.label, 'HDFC Bank · Credit Card ••4821');
  assert.notEqual(hdfcUpi.instrumentKey, hdfcCard.instrumentKey);
});

test('computeMonthlySummaryFromTransactions separates spends per instrument and scopes metrics when filtered', () => {
  const sampleMonthTx: Transaction[] = [
    {
      id: 'tx_1',
      user_id: 'u1',
      message_id: 'm1',
      amount: 500,
      currency: 'INR',
      transaction_type: 'DEBIT',
      merchant: 'Swiggy',
      category: 'Food & Dining',
      payment_mode: 'UPI',
      bank_name: 'HDFC Bank',
      payment_instrument: '••4821',
      transaction_date: '2026-12-10T12:00:00.000Z',
      raw_email_snippet: 'Debited from account **4821 to VPA swiggy@axisbank',
      parser_source: 'local:hdfc:v11',
      notes: null,
      exclude_from_totals: false,
      created_at: '2026-12-10T12:00:00.000Z',
      updated_at: '2026-12-10T12:00:00.000Z',
    },
    {
      id: 'tx_2',
      user_id: 'u1',
      message_id: 'm2',
      amount: 1500,
      currency: 'INR',
      transaction_type: 'DEBIT',
      merchant: 'Amazon',
      category: 'Shopping',
      payment_mode: 'Credit Card',
      bank_name: 'ICICI Bank',
      payment_instrument: '••4019',
      transaction_date: '2026-12-11T12:00:00.000Z',
      raw_email_snippet: 'ICICI Bank Credit Card XX4019 used at AMAZON',
      parser_source: 'local:icici:v11',
      notes: null,
      exclude_from_totals: false,
      created_at: '2026-12-11T12:00:00.000Z',
      updated_at: '2026-12-11T12:00:00.000Z',
    },
    {
      id: 'tx_3',
      user_id: 'u1',
      message_id: 'm3',
      amount: 1000,
      currency: 'INR',
      transaction_type: 'DEBIT',
      merchant: 'Zomato',
      category: 'Food & Dining',
      payment_mode: 'Credit Card',
      bank_name: 'HDFC Bank',
      payment_instrument: '••9012',
      transaction_date: '2026-12-12T12:00:00.000Z',
      raw_email_snippet: 'HDFC Credit Card ending 9012 used at Zomato',
      parser_source: 'local:hdfc:v11',
      notes: null,
      exclude_from_totals: false,
      created_at: '2026-12-12T12:00:00.000Z',
      updated_at: '2026-12-12T12:00:00.000Z',
    },
  ];

  const full = computeMonthlySummaryFromTransactions(sampleMonthTx, '2026-12');
  assert.equal(full.totalDebit, 3000);
  assert.equal(full.instrumentBreakdown.length, 3);
  assert.equal(full.instrumentBreakdown[0].label, 'ICICI Bank · Credit Card ••4019');
  assert.equal(full.instrumentBreakdown[0].amount, 1500);
  assert.equal(full.instrumentBreakdown[0].percentage, 50);

  const iciciKey = full.instrumentBreakdown[0].instrumentKey;
  const scoped = computeMonthlySummaryFromTransactions(sampleMonthTx, '2026-12', iciciKey);
  assert.equal(scoped.totalDebit, 1500);
  assert.equal(scoped.transactionCount, 1);
  assert.equal(scoped.categoryBreakdown.length, 1);
  assert.equal(scoped.categoryBreakdown[0].category, 'Shopping');
  // Full month instrumentBreakdown remains available for switching cards/UPI accounts
  assert.equal(scoped.instrumentBreakdown.length, 3);
});
