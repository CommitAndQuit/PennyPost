import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BLUEPRINT_LIMITS,
  buildDeterministicGmailTxId,
  isValidBlueprintId,
  sanitizeTransactionFields,
} from './src/lib/validation';

const rulesContent = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
const blueprint = JSON.parse(fs.readFileSync(path.resolve('firebase-blueprint.json'), 'utf8')) as {
  entities: Record<string, { properties: Record<string, { maxLength?: number; pattern?: string }> }>;
  firestore: Record<string, unknown>;
};

test('firestore.rules enforces Eight Pillars and covers every blueprint collection', () => {
  assert.ok(rulesContent.includes("rules_version = '2';"));
  assert.ok(rulesContent.includes('match /{document=**} {\n      allow read, write: if false;\n    }'));
  assert.ok(rulesContent.includes('request.auth.token.email_verified == true'));
  assert.ok(rulesContent.includes('exists(/databases/$(database)/documents/users/$(userId))'));
  assert.ok(rulesContent.includes('allow list: if isValidId(userId)\n          && isOwner(userId)\n          && existing().user_id == request.auth.uid;'));
  assert.ok(rulesContent.includes('incoming().createdAt == request.time'));
  assert.ok(rulesContent.includes('incoming().updatedAt == request.time'));
  assert.ok(rulesContent.includes('allow update: if false;'));

  for (const collectionPath of ['/users/{userId}', '/users/{userId}/transactions/{transactionId}', '/users/{userId}/syncLogs/{logId}']) {
    assert.ok(blueprint.firestore[collectionPath], `Missing ${collectionPath} in blueprint`);
  }

  assert.ok(blueprint.entities.UserProfile.properties.monthly_budget_limit);
  assert.ok(blueprint.entities.UserProfile.properties.budget_alert_threshold_pct);
  assert.ok(rulesContent.includes('monthly_budget_limit'));
  assert.ok(rulesContent.includes('budget_alert_threshold_pct'));
});

test('validation constants stay synchronized with firebase-blueprint.json and Dirty Dozen payloads are bounded', () => {
  const txProps = blueprint.entities.Transaction.properties;
  assert.equal(txProps.id.maxLength, BLUEPRINT_LIMITS.idMax);
  assert.equal(txProps.merchant.maxLength, BLUEPRINT_LIMITS.merchantMax);
  assert.equal(txProps.notes.maxLength, BLUEPRINT_LIMITS.notesMax);
  assert.equal(txProps.raw_email_snippet.maxLength, BLUEPRINT_LIMITS.snippetMax);
  assert.equal(txProps.payment_instrument.maxLength, BLUEPRINT_LIMITS.paymentInstrumentMax);
  assert.ok(rulesContent.includes('payment_instrument'));

  const deterministicId = buildDeterministicGmailTxId('gmail:193abc/xyz?');
  assert.equal(isValidBlueprintId(deterministicId), true);
  assert.equal(isValidBlueprintId('../poison/id'), false);
  assert.equal(isValidBlueprintId('a'.repeat(129)), false);

  const sanitized = sanitizeTransactionFields({
    id: 'tx_test_01',
    user_id: 'user_abc',
    message_id: 'gmail:123',
    amount: -50,
    currency: 'inr',
    transaction_type: 'DEBIT',
    merchant: 'M'.repeat(200),
    category: 'Food & Dining',
    payment_mode: 'UPI',
    bank_name: 'HDFC Bank',
    transaction_date: '2026-12-14T10:00:00.000Z',
    raw_email_snippet: 'S'.repeat(800),
    parser_source: 'local:hdfc',
    notes: 'N'.repeat(500),
    created_at: '2026-12-14T10:00:00.000Z',
    updated_at: '2026-12-14T10:00:00.000Z',
  });

  assert.ok(sanitized.amount > 0);
  assert.equal(sanitized.currency, 'INR');
  assert.equal(sanitized.merchant.length, BLUEPRINT_LIMITS.merchantMax);
  assert.equal(sanitized.raw_email_snippet.length, BLUEPRINT_LIMITS.snippetMax);
  assert.equal(sanitized.notes.length, BLUEPRINT_LIMITS.notesMax);
});
