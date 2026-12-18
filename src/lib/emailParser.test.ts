import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMAIL_PARSER_VERSION,
  isOutdatedPromotionalFalsePositive,
  parseEmailLocally,
  reconcileLedgerBillPayments,
  reconcileOutdatedEmailTransaction,
} from './emailParser';
import type { Transaction } from '../types';

test('parses HDFC UPI debit alert', () => {
  const res = parseEmailLocally({
    from: 'alerts@hdfcbank.net',
    to: 'expenses@gmail.com',
    subject: 'HDFC Bank UPI txn alert',
    text: 'Dear Customer, Rs.540.00 has been debited from account **4821 to VPA thirdwave@icici THIRD WAVE COFFEE on 03-12-26.',
  });
  assert.equal(res.kind, 'transaction');
  if (res.kind === 'transaction') {
    assert.equal(res.transaction.amount, 540);
    assert.equal(res.transaction.transaction_type, 'DEBIT');
    assert.equal(res.transaction.bank_name, 'HDFC Bank');
    assert.equal(res.transaction.payment_mode, 'UPI');
    assert.equal(res.transaction.payment_instrument, '••4821');
    assert.equal(res.transaction.category, 'Food & Dining');
  }
});

test('parses HTML-only email with rupee numeric entity and promotional footer when text/plain is boilerplate', () => {
  const res = parseEmailLocally({
    from: 'alerts@icicibank.com',
    to: 'expenses@gmail.com',
    subject: 'Transaction alert',
    text: 'Please view this email in HTML format.',
    html: `
      <div>
        <p>Dear Customer,</p>
        <p>Your ICICI Bank Credit Card XX4019 has been used for a transaction of &#8377;2,499.00 at AMAZON PAY INDIA.</p>
        <hr />
        <p>Exclusive offer: Apply now for a pre-approved card upgrade and cashback offer! To unsubscribe click here.</p>
      </div>
    `,
  });
  assert.equal(res.kind, 'transaction');
  if (res.kind === 'transaction') {
    assert.equal(res.transaction.amount, 2499);
    assert.equal(res.transaction.currency, 'INR');
    assert.equal(res.transaction.bank_name, 'ICICI Bank');
    assert.equal(res.transaction.payment_mode, 'Credit Card');
    assert.equal(res.transaction.transaction_type, 'DEBIT');
  }
});

test('classifies Credit Card expenses like Rs 200 (EatClub/Swiggy) as DEBIT Food & Dining', () => {
  const eatclub = parseEmailLocally({
    from: 'alerts@bank.in',
    to: 'expenses@gmail.com',
    subject: 'Credit Card Transaction Alert',
    text: 'Alert: INR 200.00 spent on your Credit Card ending 4019 at EATCLUB BRANDS PRIVATE on 04-12-26.',
  });
  assert.equal(eatclub.kind, 'transaction');
  if (eatclub.kind === 'transaction') {
    assert.equal(eatclub.transaction.amount, 200);
    assert.equal(eatclub.transaction.transaction_type, 'DEBIT');
    assert.equal(eatclub.transaction.payment_mode, 'Credit Card');
    assert.equal(eatclub.transaction.category, 'Food & Dining');
    assert.equal(eatclub.transaction.exclude_from_totals, false);
  }

  const res2 = parseEmailLocally({
    from: 'cards@sbicard.com',
    to: 'expenses@gmail.com',
    subject: 'SBI Credit Card spend alert',
    text: 'Your SBI Credit Card XX9912 was charged INR 200.00 at ZOMATO. Available credit limit is INR 40,000.',
  });
  assert.equal(res2.kind, 'transaction');
  if (res2.kind === 'transaction') {
    assert.equal(res2.transaction.amount, 200);
    assert.equal(res2.transaction.transaction_type, 'DEBIT');
  }

  const refundRes = parseEmailLocally({
    from: 'alerts@hdfcbank.net',
    to: 'expenses@gmail.com',
    subject: 'Credit Card Refund Alert',
    text: 'Rs. 200.00 has been refunded to your HDFC Credit Card ending 4019 from AMAZON PAY.',
  });
  assert.equal(refundRes.kind, 'transaction');
  if (refundRes.kind === 'transaction') {
    assert.equal(refundRes.transaction.transaction_type, 'CREDIT');
    assert.equal(refundRes.transaction.exclude_from_totals, false);
  }
});

test('flags Credit Card Bill Payments (e.g. 8878, 497, 27081.52) as excluded and strips boilerplate footers', () => {
  const bankDebitBill = parseEmailLocally({
    from: 'alerts@hdfcbank.net',
    to: 'expenses@gmail.com',
    subject: 'Account Debit Alert',
    text: 'Rs. 8,878.00 has been debited from account **4821 towards HDFC Credit Card Bill Payment.',
  });
  assert.equal(bankDebitBill.kind, 'transaction');
  if (bankDebitBill.kind === 'transaction') {
    assert.equal(bankDebitBill.transaction.amount, 8878);
    assert.equal(bankDebitBill.transaction.category, 'Credit Card Payment');
    assert.equal(bankDebitBill.transaction.exclude_from_totals, true);
  }

  // ICICI UPI debit to CRED with "registered mobile number" & "send a confirmation message" fraud footer
  const iciciCredDebit = parseEmailLocally({
    from: 'credit_cards@icicibank.com',
    to: 'expenses@gmail.com',
    subject: 'ICICI Bank Account Debit Alert',
    text: 'Dear Customer, Acct XX4821 is debited with INR 27,081.52 on 01-Dec-26. Info: UPI/433591827364/CRED. Current balance is INR 12,000.00. If not done by you, call from your registered mobile number to send a confirmation message.',
  });
  assert.equal(iciciCredDebit.kind, 'transaction');
  if (iciciCredDebit.kind === 'transaction') {
    assert.equal(iciciCredDebit.transaction.amount, 27081.52);
    assert.equal(iciciCredDebit.transaction.category, 'Credit Card Payment');
    assert.equal(iciciCredDebit.transaction.exclude_from_totals, true);
    assert.notEqual(iciciCredDebit.transaction.merchant.toLowerCase(), 'send a confirmation message');
  }

  // SBI debit alert with "current balance" (previously matched /rent/) & fraud footer
  const sbiUpiDebit = parseEmailLocally({
    from: 'sbi.alerts@sbi.co.in',
    to: 'expenses@gmail.com',
    subject: 'SBI Debit Alert',
    text: 'Dear SBI User, your A/c X7721 is debited for INR 8,878.00 on 04Dec26 by UPI. Your current balance is INR 50,000.00. If you did not authorize, to send a confirmation message reply BLOCK.',
  });
  assert.equal(sbiUpiDebit.kind, 'transaction');
  if (sbiUpiDebit.kind === 'transaction') {
    assert.equal(sbiUpiDebit.transaction.amount, 8878);
    assert.equal(sbiUpiDebit.transaction.bank_name, 'SBI');
    assert.notEqual(sbiUpiDebit.transaction.merchant.toLowerCase(), 'send a confirmation message');
    assert.notEqual(sbiUpiDebit.transaction.category, 'Bills & Utilities');
  }

  // CRED executed payment confirmation containing "avoid interest charges & protect your credit score"
  const credPayment = parseEmailLocally({
    from: 'no-reply@cred.club',
    to: 'expenses@gmail.com',
    subject: 'Payment received for your credit card',
    text: 'Your payment of Rs. 497.00 for your card has been received via UPI. Pay on time to avoid interest charges & protect your credit score.',
  });
  assert.equal(credPayment.kind, 'transaction');
  if (credPayment.kind === 'transaction') {
    assert.equal(credPayment.transaction.amount, 497);
    assert.equal(credPayment.transaction.category, 'Credit Card Payment');
    assert.equal(credPayment.transaction.exclude_from_totals, true);
  }
});

test('reconcileOutdatedEmailTransaction + reconcileLedgerBillPayments repairs legacy v3 records and excludes all card bill legs', () => {
  const legacyRows: Transaction[] = [
    {
      id: 'tx_eatclub_200',
      user_id: 'user_1',
      message_id: 'gmail:m_eat',
      amount: 200,
      currency: 'INR',
      transaction_type: 'DEBIT',
      merchant: 'EATCLUB BRANDS PRIVATE',
      category: 'Other',
      payment_mode: 'Credit Card',
      bank_name: 'Bank Alert',
      transaction_date: '2026-12-04T12:00:00.000Z',
      raw_email_snippet: 'INR 200.00 spent on Credit Card at EATCLUB BRANDS PRIVATE.',
      parser_source: 'local:generic:v3',
      notes: null,
      created_at: '2026-12-04T12:00:00.000Z',
      updated_at: '2026-12-04T12:00:00.000Z',
    },
    {
      id: 'tx_sbi_upi_8878',
      user_id: 'user_1',
      message_id: 'gmail:m_sbi_debit',
      amount: 8878,
      currency: 'INR',
      transaction_type: 'DEBIT',
      merchant: 'send a confirmation message',
      category: 'Bills & Utilities',
      payment_mode: 'UPI',
      bank_name: 'SBI',
      transaction_date: '2026-12-04T14:00:00.000Z',
      raw_email_snippet: 'Your SBI A/c X1234 debited for INR 8878.00 via UPI. Current balance INR 10000.',
      parser_source: 'local:generic:v3',
      notes: null,
      created_at: '2026-12-04T14:00:00.000Z',
      updated_at: '2026-12-04T14:00:00.000Z',
    },
    {
      id: 'tx_sbi_card_8878',
      user_id: 'user_1',
      message_id: 'gmail:m_sbi_card',
      amount: 8878,
      currency: 'INR',
      transaction_type: 'CREDIT',
      merchant: 'avoid interest charges & protect your credit score',
      category: 'Salary & Income',
      payment_mode: 'Credit Card',
      bank_name: 'SBI',
      transaction_date: '2026-12-04T15:00:00.000Z',
      raw_email_snippet: 'Payment received of Rs 8878.00 to avoid interest charges & protect your credit score.',
      parser_source: 'local:generic:v3',
      notes: null,
      created_at: '2026-12-04T15:00:00.000Z',
      updated_at: '2026-12-04T15:00:00.000Z',
    },
    {
      id: 'tx_upi_497',
      user_id: 'user_1',
      message_id: 'gmail:m_upi_497',
      amount: 497,
      currency: 'INR',
      transaction_type: 'DEBIT',
      merchant: 'send a confirmation message',
      category: 'Bills & Utilities',
      payment_mode: 'UPI',
      bank_name: 'Bank Alert',
      transaction_date: '2026-12-03T10:00:00.000Z',
      raw_email_snippet: 'INR 497.00 debited via UPI. If not done by you, send a confirmation message.',
      parser_source: 'local:generic:v3',
      notes: null,
      created_at: '2026-12-03T10:00:00.000Z',
      updated_at: '2026-12-03T10:00:00.000Z',
    },
    {
      id: 'tx_cred_497',
      user_id: 'user_1',
      message_id: 'gmail:m_cred_497',
      amount: 497,
      currency: 'INR',
      transaction_type: 'CREDIT',
      merchant: 'avoid interest charges & protect your credit score',
      category: 'Salary & Income',
      payment_mode: 'Credit Card',
      bank_name: 'CRED',
      transaction_date: '2026-12-02T18:00:00.000Z',
      raw_email_snippet: 'Credited Rs 497 to your card via CRED. Avoid interest charges & protect your credit score.',
      parser_source: 'local:generic:v3',
      notes: null,
      created_at: '2026-12-02T18:00:00.000Z',
      updated_at: '2026-12-02T18:00:00.000Z',
    },
  ];

  const afterOutdated = legacyRows.map((row) => reconcileOutdatedEmailTransaction(row) ?? row);
  const billMatches = reconcileLedgerBillPayments(afterOutdated);
  const billMap = new Map(billMatches.map((tx) => [tx.id, tx]));
  const finalRows = afterOutdated.map((row) => billMap.get(row.id) ?? row);

  const byId = new Map(finalRows.map((tx) => [tx.id, tx]));
  assert.equal(byId.get('tx_eatclub_200')?.category, 'Food & Dining');
  assert.equal(byId.get('tx_eatclub_200')?.exclude_from_totals, false);
  assert.equal(byId.get('tx_eatclub_200')?.parser_source, `local:generic:${EMAIL_PARSER_VERSION}`);

  for (const billId of ['tx_sbi_upi_8878', 'tx_sbi_card_8878', 'tx_upi_497', 'tx_cred_497']) {
    assert.equal(byId.get(billId)?.category, 'Credit Card Payment', `${billId} should be Credit Card Payment`);
    assert.equal(byId.get(billId)?.exclude_from_totals, true, `${billId} should be excluded`);
    assert.ok(!/confirmation message|avoid interest/i.test(byId.get(billId)?.merchant || ''));
  }

  const activeSpend = finalRows
    .filter((tx) => !tx.exclude_from_totals && tx.transaction_type === 'DEBIT')
    .reduce((sum, tx) => sum + tx.amount, 0);
  assert.equal(activeSpend, 200);
});

test('parses forwarded bank email sent from user primary address', () => {
  const res = parseEmailLocally({
    from: 'bhaskar@gmail.com',
    to: 'bhaskar.expenses@gmail.com',
    subject: 'Fwd: SBI Account Debit Alert',
    text: `---------- Forwarded message ---------
From: onlinesbi@sbi.co.in
Subject: SBI Account Debit Alert

Dear SBI User, your A/c X7721-debited by Rs.2,150.00 on date 03Dec26 trf to BESCOM ELECTRICITY Refno 4337829102.`,
  });
  assert.equal(res.kind, 'transaction');
  if (res.kind === 'transaction') {
    assert.equal(res.transaction.amount, 2150);
    assert.equal(res.transaction.bank_name, 'SBI');
    assert.equal(res.transaction.category, 'Bills & Utilities');
  }
});

test('parses generic payment / sent / suffix currency formats', () => {
  const paidRes = parseEmailLocally({
    from: 'no-reply@razorpay.com',
    to: 'expenses@gmail.com',
    subject: 'Payment receipt',
    text: 'Your payment of ₹299.00 to Spotify India was completed successfully.',
  });
  assert.equal(paidRes.kind, 'transaction');
  if (paidRes.kind === 'transaction') {
    assert.equal(paidRes.transaction.amount, 299);
    assert.equal(paidRes.transaction.transaction_type, 'DEBIT');
    assert.equal(paidRes.transaction.category, 'Entertainment');
  }

  const sentRes = parseEmailLocally({
    from: 'noreply@phonepe.com',
    to: 'expenses@gmail.com',
    subject: 'Money sent via PhonePe',
    text: 'Sent 450.00 INR to Blinkit Groceries via UPI.',
  });
  assert.equal(sentRes.kind, 'transaction');
  if (sentRes.kind === 'transaction') {
    assert.equal(sentRes.transaction.amount, 450);
    assert.equal(sentRes.transaction.transaction_type, 'DEBIT');
    assert.equal(sentRes.transaction.payment_mode, 'UPI');
    assert.equal(sentRes.transaction.category, 'Groceries');
  }
});

test('filters out promotional spam, OTP messages, and unpaid bill-due reminders', () => {
  const promo = parseEmailLocally({
    from: 'offers@bankpromo.in',
    to: 'expenses@gmail.com',
    subject: 'Exclusive Pre-approved Credit Card Cashback Offer!',
    text: 'Congratulations! You are eligible for a pre-approved credit card limit upgrade. Apply now for flat 20% off!',
  });
  assert.equal(promo.kind, 'non_transaction');

  const otp = parseEmailLocally({
    from: 'alerts@hdfcbank.net',
    to: 'expenses@gmail.com',
    subject: 'OTP for your transaction',
    text: 'Your OTP is 482910 for a transaction of Rs. 1,500.00 at Amazon. Do not share OTP with anyone.',
  });
  assert.equal(otp.kind, 'non_transaction');

  const billReminder = parseEmailLocally({
    from: 'reminders@cred.club',
    to: 'expenses@gmail.com',
    subject: 'Your SBI Credit Card bill is due',
    text: 'Total amount due: Rs. 8,878.00. Pay before due date 10 Dec 2026 to avoid interest charges & protect your credit score.',
  });
  assert.equal(billReminder.kind, 'non_transaction');

  const winBackPromo = parseEmailLocally({
    from: 'hello@laforte.in',
    to: 'expenses@gmail.com',
    subject: "Rediscover LA' FORTE favourites and explore your existing offer inside",
    text: "Rediscover LA’ FORTE favourites and explore your existing offer inside. \u034f \u034f \u034f We want you back. Hey, we haven't seen you in a while. That's why we're giving you a special offer to use on your next purchase. Save Rs. 500 on orders above Rs. 1,999. Shop now!",
  });
  assert.equal(winBackPromo.kind, 'non_transaction');
});

test('isOutdatedPromotionalFalsePositive flags cached v3/v4 win-back promo entries while preserving real spends and bills', () => {
  const promoTx: Transaction = {
    id: 'tx_promo_laforte',
    user_id: 'user_1',
    message_id: 'gmail:promo_1',
    amount: 500,
    currency: 'INR',
    transaction_type: 'DEBIT',
    merchant: 'next purchase',
    category: 'Shopping',
    payment_mode: 'Other',
    bank_name: 'Bank Alert',
    transaction_date: '2026-12-12T10:00:00.000Z',
    raw_email_snippet:
      "Rediscover LA’ FORTE favourites and explore your existing offer inside. \u034f \u034f We want you back Hey, we haven't seen you in a while. That's why we're giving you a special offer to use on your next purchase.",
    parser_source: 'local:generic:v4',
    notes: null,
    created_at: '2026-12-12T10:00:00.000Z',
    updated_at: '2026-12-12T10:00:00.000Z',
  };
  assert.equal(isOutdatedPromotionalFalsePositive(promoTx), true);

  const realSpendWithPromoFooter: Transaction = {
    id: 'tx_real_icici',
    user_id: 'user_1',
    message_id: 'gmail:real_1',
    amount: 2499,
    currency: 'INR',
    transaction_type: 'DEBIT',
    merchant: 'AMAZON PAY INDIA',
    category: 'Shopping',
    payment_mode: 'Credit Card',
    bank_name: 'ICICI Bank',
    transaction_date: '2026-12-12T10:00:00.000Z',
    raw_email_snippet:
      'Your ICICI Bank Credit Card XX4019 has been used for a transaction of Rs. 2,499.00 at AMAZON PAY INDIA. Exclusive offer: apply now!',
    parser_source: 'local:icici:v4',
    notes: null,
    created_at: '2026-12-12T10:00:00.000Z',
    updated_at: '2026-12-12T10:00:00.000Z',
  };
  assert.equal(isOutdatedPromotionalFalsePositive(realSpendWithPromoFooter), false);
});

test('classifies ₹486 and ₹217 expenses as DEBIT even with cashback/refund footers, reward points, or merchant payment-received wording', () => {
  const cashbackFooterDebit = parseEmailLocally({
    from: 'alerts@hdfcbank.net',
    to: 'expenses@gmail.com',
    subject: 'UPI / Card Spend Alert',
    text: 'Rs. 486.00 spent on your HDFC Bank Debit Card ending 4821 at ZOMATO. Earn 5% cashback on dining spends! For refund policy visit hdfcbank.com.',
  });
  assert.equal(cashbackFooterDebit.kind, 'transaction');
  if (cashbackFooterDebit.kind === 'transaction') {
    assert.equal(cashbackFooterDebit.transaction.amount, 486);
    assert.equal(cashbackFooterDebit.transaction.transaction_type, 'DEBIT');
  }

  const merchantReceipt = parseEmailLocally({
    from: 'no-reply@razorpay.com',
    to: 'expenses@gmail.com',
    subject: 'Payment received for your order',
    text: 'Thank you for your payment! We have received your payment of Rs. 217.00 towards Blinkit India via UPI. 12 Reward Points credited to your account.',
  });
  assert.equal(merchantReceipt.kind, 'transaction');
  if (merchantReceipt.kind === 'transaction') {
    assert.equal(merchantReceipt.transaction.amount, 217);
    assert.equal(merchantReceipt.transaction.transaction_type, 'DEBIT');
  }

  const vpaCredited = parseEmailLocally({
    from: 'alerts@icicibank.com',
    to: 'expenses@gmail.com',
    subject: 'ICICI Bank Account Alert',
    text: 'Your ICICI Bank A/c XX4821 is debited for INR 486.00 and credited to VPA swiggy@axisbank. Instant refund in case of failure.',
  });
  assert.equal(vpaCredited.kind, 'transaction');
  if (vpaCredited.kind === 'transaction') {
    assert.equal(vpaCredited.transaction.amount, 486);
    assert.equal(vpaCredited.transaction.transaction_type, 'DEBIT');
  }
});

test('reconcileOutdatedEmailTransaction flips legacy v5 ₹486 and ₹217 CREDIT expenses to DEBIT', () => {
  const legacy486: Transaction = {
    id: 'tx_gmail_486',
    user_id: 'user_1',
    message_id: 'gmail:486',
    amount: 486,
    currency: 'INR',
    transaction_type: 'CREDIT',
    merchant: 'Zomato',
    category: 'Transfers',
    payment_mode: 'Credit Card',
    bank_name: 'HDFC Bank',
    transaction_date: '2026-12-15T12:00:00.000Z',
    raw_email_snippet:
      'INR 486.00 spent on HDFC Credit Card at ZOMATO. Earn 5% cashback on dining orders.',
    parser_source: 'local:generic:v5',
    notes: null,
    created_at: '2026-12-15T12:00:00.000Z',
    updated_at: '2026-12-15T12:00:00.000Z',
  };
  const fixed486 = reconcileOutdatedEmailTransaction(legacy486);
  assert.ok(fixed486);
  assert.equal(fixed486.transaction_type, 'DEBIT');
  assert.equal(fixed486.category, 'Food & Dining');

  const legacy217: Transaction = {
    id: 'tx_gmail_217',
    user_id: 'user_1',
    message_id: 'gmail:217',
    amount: 217,
    currency: 'INR',
    transaction_type: 'CREDIT',
    merchant: 'Blinkit India',
    category: 'Transfers',
    payment_mode: 'UPI',
    bank_name: 'Razorpay',
    transaction_date: '2026-12-15T13:00:00.000Z',
    raw_email_snippet:
      'Thank you for your payment. We have received your payment of Rs. 217.00 for Blinkit India via UPI.',
    parser_source: 'local:generic:v5',
    notes: null,
    created_at: '2026-12-15T13:00:00.000Z',
    updated_at: '2026-12-15T13:00:00.000Z',
  };
  const fixed217 = reconcileOutdatedEmailTransaction(legacy217);
  assert.ok(fixed217);
  assert.equal(fixed217.transaction_type, 'DEBIT');
  assert.equal(fixed217.category, 'Groceries');
});

test('deduplicateEmailTransactions removes duplicate ₹152 expenses across forwards and bank+gateway alerts while keeping distinct spends', async () => {
  const { deduplicateEmailTransactions } = await import('./emailParser');
  const bankAlert152: Transaction = {
    id: 'tx_gmail_bank_152',
    user_id: 'user_1',
    message_id: 'gmail:msg_bank_152',
    amount: 152,
    currency: 'INR',
    transaction_type: 'DEBIT',
    merchant: 'Swiggy India',
    category: 'Food & Dining',
    payment_mode: 'UPI',
    bank_name: 'HDFC Bank',
    transaction_date: '2026-12-15T19:42:00.000Z',
    raw_email_snippet:
      'Rs.152.00 has been debited from account **4821 to VPA swiggy@axisbank SWIGGY INDIA. UPI Ref 634918273641.',
    parser_source: 'local:hdfc:v6',
    notes: null,
    created_at: '2026-12-15T19:42:05.000Z',
    updated_at: '2026-12-15T19:42:05.000Z',
  };
  const forwardedCopy152: Transaction = {
    ...bankAlert152,
    id: 'tx_legacy_random_152',
    message_id: 'gmail:msg_fwd_152',
    transaction_date: '2026-12-16T08:15:00.000Z',
    parser_source: 'local:hdfc:v4',
  };
  const gatewayDuplicate152: Transaction = {
    id: 'tx_gmail_rzp_152',
    user_id: 'user_1',
    message_id: 'gmail:msg_rzp_152',
    amount: 152,
    currency: 'INR',
    transaction_type: 'DEBIT',
    merchant: 'Swiggy',
    category: 'Food & Dining',
    payment_mode: 'UPI',
    bank_name: 'Razorpay',
    transaction_date: '2026-12-15T19:42:20.000Z',
    raw_email_snippet: 'Payment of Rs. 152.00 to Swiggy completed successfully.',
    parser_source: 'local:generic:v6',
    notes: null,
    created_at: '2026-12-15T19:42:25.000Z',
    updated_at: '2026-12-15T19:42:25.000Z',
  };
  const distinctLater152: Transaction = {
    id: 'tx_gmail_distinct_152',
    user_id: 'user_1',
    message_id: 'gmail:msg_distinct_152',
    amount: 152,
    currency: 'INR',
    transaction_type: 'DEBIT',
    merchant: 'Third Wave Coffee',
    category: 'Food & Dining',
    payment_mode: 'UPI',
    bank_name: 'HDFC Bank',
    transaction_date: '2026-12-16T17:10:00.000Z',
    raw_email_snippet:
      'Rs.152.00 has been debited from account **4821 to VPA thirdwave@icici THIRD WAVE COFFEE. UPI Ref 635099112233.',
    parser_source: 'local:hdfc:v6',
    notes: null,
    created_at: '2026-12-16T17:10:05.000Z',
    updated_at: '2026-12-16T17:10:05.000Z',
  };

  const { kept, removed } = deduplicateEmailTransactions([
    forwardedCopy152,
    gatewayDuplicate152,
    bankAlert152,
    distinctLater152,
  ]);

  assert.equal(kept.length, 2);
  assert.equal(removed.length, 2);
  assert.ok(kept.some((t) => t.id === 'tx_gmail_bank_152'));
  assert.ok(kept.some((t) => t.id === 'tx_gmail_distinct_152'));
});

test('filters out HSBC marketing/cover/loan ₹10,00,000 emails with unsubscribe preferences footer while preserving real HSBC alerts', () => {
  const hsbcCoverPromo = parseEmailLocally({
    from: 'hsbc@mail.hsbc.co.in',
    to: 'expenses@gmail.com',
    subject: 'Enjoy complimentary protection with HSBC',
    text: 'Dear Customer, Enjoy complimentary cyber fraud cover of ₹10,00,000 and pre-approved personal loan benefits with HSBC. Click here to unsubscribe or manage your communication preferences.',
  });
  assert.equal(hsbcCoverPromo.kind, 'non_transaction');

  const hsbcDebitOrderPromo = parseEmailLocally({
    from: 'info@hsbc.co.in',
    to: 'expenses@gmail.com',
    subject: 'HSBC Wealth & Transfer Benefits',
    text: 'Set up your HSBC account for instant transfer benefits and a daily limit of ₹10,00,000. Direct debit instructions apply. Click here to unsubscribe or manage your communication preferences.',
  });
  assert.equal(hsbcDebitOrderPromo.kind, 'non_transaction');

  const hsbcRealAlert = parseEmailLocally({
    from: 'alerts@hsbc.co.in',
    to: 'expenses@gmail.com',
    subject: 'HSBC Credit Card Transaction Alert',
    text: 'Dear Customer, INR 1,250.00 has been spent on your HSBC Credit Card ending 4421 at BLUE TOKAI COFFEE on 14-Dec-26. To unsubscribe or manage your communication preferences click here.',
  });
  assert.equal(hsbcRealAlert.kind, 'transaction');
  if (hsbcRealAlert.kind === 'transaction') {
    assert.equal(hsbcRealAlert.transaction.amount, 1250);
    assert.equal(hsbcRealAlert.transaction.transaction_type, 'DEBIT');
    assert.equal(hsbcRealAlert.transaction.bank_name, 'HSBC');
    assert.ok(!/unsubscribe|communication preferences/i.test(hsbcRealAlert.transaction.merchant));
  }
});

test('isOutdatedPromotionalFalsePositive flags cached v6 HSBC -₹10,00,000 unsubscribe false positive', () => {
  const cachedHsbcFalsePositive: Transaction = {
    id: 'tx_gmail_hsbc_10l',
    user_id: 'user_1',
    message_id: 'gmail:hsbc_promo_1',
    amount: 1000000,
    currency: 'INR',
    transaction_type: 'DEBIT',
    merchant: 'unsubscribe or manage your communication preferences',
    category: 'Other',
    payment_mode: 'Other',
    bank_name: 'HSBC',
    transaction_date: '2026-12-14T10:00:00.000Z',
    raw_email_snippet:
      'Dear Customer, Discover exclusive HSBC Premier benefits with protection up to ₹10,00,000 for your family.',
    parser_source: 'local:generic:v6',
    notes: null,
    created_at: '2026-12-14T10:00:00.000Z',
    updated_at: '2026-12-14T10:00:00.000Z',
  };
  assert.equal(isOutdatedPromotionalFalsePositive(cachedHsbcFalsePositive), true);
});

test('filters out HDFC Bank Credit Card welcome/promotional emails ("the exclusive world of HDFC Bank Credit Cards") while keeping real HDFC card spends', () => {
  const hdfcWelcomePromo = parseEmailLocally({
    from: 'creditcards@hdfcbank.net',
    to: 'expenses@gmail.com',
    subject: 'Welcome to the exclusive world of HDFC Bank Credit Cards',
    text: 'Dear Cardmember, Welcome to the exclusive world of HDFC Bank Credit Cards. Enjoy complimentary lounge access, earn 4 reward points on every Rs. 150 spent, and get insurance cover up to ₹3 Lakh when your card is used. Annual fee is charged only if spend is below ₹3,00,000. Terms & conditions apply.',
  });
  assert.equal(hdfcWelcomePromo.kind, 'non_transaction');

  const hdfcLakhMilestonePromo = parseEmailLocally({
    from: 'offers@hdfcbank.net',
    to: 'expenses@gmail.com',
    subject: 'Step into the exclusive world of HDFC Bank Credit Cards',
    text: 'Step into the exclusive world of HDFC Bank Credit Cards. Get a gift voucher when ₹3 Lakh is spent in a year. Card* is eligible for exclusive privileges.',
  });
  assert.equal(hdfcLakhMilestonePromo.kind, 'non_transaction');

  const hdfcRealCardAlert = parseEmailLocally({
    from: 'alerts@hdfcbank.net',
    to: 'expenses@gmail.com',
    subject: 'HDFC Bank Credit Card Transaction Alert',
    text: 'Dear Customer, Thank you for using your HDFC Bank Credit Card ending 4821 for Rs. 450.00 at SWIGGY on 16-12-2026.',
  });
  assert.equal(hdfcRealCardAlert.kind, 'transaction');
  if (hdfcRealCardAlert.kind === 'transaction') {
    assert.equal(hdfcRealCardAlert.transaction.amount, 450);
    assert.equal(hdfcRealCardAlert.transaction.transaction_type, 'DEBIT');
    assert.equal(hdfcRealCardAlert.transaction.bank_name, 'HDFC Bank');
    assert.equal(hdfcRealCardAlert.transaction.payment_mode, 'Credit Card');
    assert.equal(hdfcRealCardAlert.transaction.category, 'Food & Dining');
  }
});

test('isOutdatedPromotionalFalsePositive flags cached v7 "the exclusive world of HDFC Bank Credit Cards" -₹3 false positive while preserving real v7 spends', () => {
  const cachedHdfcFalsePositive: Transaction = {
    id: 'tx_gmail_hdfc_world_3',
    user_id: 'user_1',
    message_id: 'gmail:hdfc_world_1',
    amount: 3,
    currency: 'INR',
    transaction_type: 'DEBIT',
    merchant: 'the exclusive world of HDFC Bank Credit Cards',
    category: 'Other',
    payment_mode: 'Credit Card',
    bank_name: 'HDFC Bank',
    transaction_date: '2026-12-16T10:00:00.000Z',
    raw_email_snippet:
      'Welcome to the exclusive world of HDFC Bank Credit Cards. Enjoy complimentary lounge access and benefits worth ₹3 Lakh.',
    parser_source: 'local:generic:v7',
    notes: null,
    created_at: '2026-12-16T10:00:00.000Z',
    updated_at: '2026-12-16T10:00:00.000Z',
  };
  assert.equal(isOutdatedPromotionalFalsePositive(cachedHdfcFalsePositive), true);

  const realV7HdfcSpend: Transaction = {
    id: 'tx_gmail_hdfc_real_v7',
    user_id: 'user_1',
    message_id: 'gmail:hdfc_real_1',
    amount: 450,
    currency: 'INR',
    transaction_type: 'DEBIT',
    merchant: 'SWIGGY',
    category: 'Food & Dining',
    payment_mode: 'Credit Card',
    bank_name: 'HDFC Bank',
    transaction_date: '2026-12-16T12:00:00.000Z',
    raw_email_snippet:
      'Thank you for using your HDFC Bank Credit Card ending 4821 for Rs. 450.00 at SWIGGY on 16-12-2026.',
    parser_source: 'local:hdfc:v7',
    notes: null,
    created_at: '2026-12-16T12:00:00.000Z',
    updated_at: '2026-12-16T12:00:00.000Z',
  };
  assert.equal(isOutdatedPromotionalFalsePositive(realV7HdfcSpend), false);
});

test('filters out SMS alert discontinuation service/policy notices (₹500 / ¹500) and flags cached v8 false positives', () => {
  const smsNotice = parseEmailLocally({
    from: 'alerts@hdfcbank.net',
    to: 'expenses@gmail.com',
    subject: 'SMS alerts will be discontinued for electronic banking transactions of value Rs. 500 and below',
    text: 'Dear Customer, Please note that with effect from Jan 07, 2027, SMS alerts for electronic banking transactions of value ₹500 and below will be discontinued. Electronic banking transactions include: •UPI transactions •Fund Transfers •Credit Card & Debit Card transactions •Cash withdrawals at ATMs •Online bill payments Please note: You will continue to receive SMS alerts for FASTag transactions. Email alerts will continue to be sent for transactions of Rs. 500 and below.',
  });
  assert.equal(smsNotice.kind, 'non_transaction');

  const cachedV8SmsFalsePositive: Transaction = {
    id: 'tx_gmail_1a254c29b54f5f84',
    user_id: 'user_1',
    message_id: 'gmail:1a254c29b54f5f84',
    amount: 500,
    currency: 'INR',
    transaction_type: 'DEBIT',
    merchant: 'FASTag transactions',
    category: 'Transport & Fuel',
    payment_mode: 'Credit Card',
    bank_name: 'HDFC Bank',
    transaction_date: '2026-12-17T10:00:00.000Z',
    raw_email_snippet:
      'SMS alerts will be discontinued for electronic banking transactions of value ¹500 and below Dear Customer, Please note that with effect from Jan 07, 2027, SMS alerts for electronic banking transactions of value ¹500 and below will be discontinued. Electronic banking transactions include: •UPI transactions •Fund Transfers •Credit Card & Debit Card transactions •Cash withdrawals at ATMs •Online bill payments Please note: You will continue to receive SMS alerts for FASTag transa',
    parser_source: 'local:generic:v8',
    notes: null,
    created_at: '2026-12-17T10:00:00.000Z',
    updated_at: '2026-12-17T10:00:00.000Z',
  };
  assert.equal(isOutdatedPromotionalFalsePositive(cachedV8SmsFalsePositive), true);
});

test('filters out Swiggy/delivery itemized order summary emails (₹127 saved on this order / ORDER JOURNEY / BILL DETAILS) and flags cached false positives', () => {
  const swiggyOrderSummary = parseEmailLocally({
    from: 'noreply@swiggy.in',
    to: 'expenses@gmail.com',
    subject: 'Your Swiggy order from Natraj Chole Bhature was delivered!',
    text: '₹127 saved on this order ₹27 saved with Free Delivery ₹100 saved with Promotional Savings ORDER JOURNEY Natraj Chole Bhature 333, 4th Main Road, Block B, Bengaluru 560037 Dec 13, 4:44 PM Bhaskar house no-807, flat no-002,first floor, Purvi Kemp Nivas, 2nd Main Road, AECS Layout, Marathahalli, Bengaluru, Karnataka 560037, India, Bangalore Dec 13, 5:23 PM Order ID: 256130087181556 BILL DETAILS Chole Bhature Full (2pcs) x1 ₹295 Delivery Fee | 0.7 kms FREE Extra discount for you -₹100 Paid via UPI ₹195',
  });
  assert.equal(swiggyOrderSummary.kind, 'non_transaction');

  const cachedSwiggyFalsePositive: Transaction = {
    id: 'tx_gmail_swiggy_127',
    user_id: 'user_1',
    message_id: 'gmail:swiggy_127',
    amount: 127,
    currency: 'INR',
    transaction_type: 'DEBIT',
    merchant: 'Natraj Chole Bhature',
    category: 'Food & Dining',
    payment_mode: 'UPI',
    bank_name: 'Bank Alert',
    transaction_date: '2026-12-13T11:53:00.000Z',
    raw_email_snippet:
      '₹127 saved on this order ₹27 saved with Free Delivery ₹100 saved with Promotional Savings ORDER JOURNEY Natraj Chole Bhature 333, 4th Main Road, Block B, Bengaluru 560037 Dec 13, 4:44 PM Bhaskar house no-807, flat no-002,first floor, Purvi Kemp Nivas, 2nd Main Road, AECS Layout, Marathahalli, Bengaluru, Karnataka 560037, India, Bangalore Dec 13, 5:23 PM Order ID: 256130087181556 BILL DETAILS Chole Bhature Full (2pcs) x1 ₹295 Delivery Fee | 0.7 kms FREE Extra discount for you',
    parser_source: 'local:generic:v9',
    notes: null,
    created_at: '2026-12-13T11:53:00.000Z',
    updated_at: '2026-12-13T11:53:00.000Z',
  };
  assert.equal(isOutdatedPromotionalFalsePositive(cachedSwiggyFalsePositive), true);
});


