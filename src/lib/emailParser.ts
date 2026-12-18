import {
  type ExpenseCategory,
  type PaymentMode,
  type Transaction,
  type TransactionType,
} from '../types';
import { extractInstrumentIdentifierFromText } from './paymentInstrument';

export interface InboundEmailInput {
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
  snippet?: string;
  messageId?: string | null;
  receivedAt?: string;
}

export interface ParsedTransaction {
  amount: number;
  currency: string;
  transaction_type: TransactionType;
  merchant: string;
  category: ExpenseCategory;
  payment_mode: PaymentMode;
  bank_name: string;
  payment_instrument?: string | null;
  transaction_date: string;
  raw_email_snippet: string;
  parser_source: string;
  exclude_from_totals?: boolean;
}

export type EmailClassification =
  | { kind: 'transaction'; transaction: ParsedTransaction }
  | { kind: 'non_transaction'; reason: string; parser_source: string };

export const EMAIL_PARSER_VERSION = 'v11';

const RAW_EMAIL_SNIPPET_LIMIT = 480;

export function cleanInvisibleEmailChars(text: string): string {
  return text.replace(/[\u034f\u200b-\u200f\ufeff\u00ad]+/g, ' ');
}

const BOILERPLATE_MERCHANT_REGEX =
  /^(?:send\s+a\s+confirmation\s+message|confirmation\s+message|avoid\s+interest\s+charges(?:\s*&\s*protect\s+your\s+credit\s+score)?|protect\s+your\s+credit\s+score|report\s+(?:this\s+)?(?:fraud|transaction)|block\s+(?:your\s+)?(?:card|account|upi)|click\s+here|know\s+more|view\s+details|unsubscribe(?:\s+or\s+manage\s+(?:your\s+)?communication\s+preferences)?|communication\s+preferences|email\s+preferences|manage\s+(?:your\s+)?(?:communication|email)?\s*preferences|opt[\s-]?out|privacy\s+(?:policy|notice)|terms\s+(?:&|and)\s+conditions|view\s+(?:this\s+)?(?:email\s+)?in\s+(?:your\s+)?browser|unknown\s+merchant|bank\s+transaction|your\s+account)$/i;

const UNSUBSCRIBE_PREFERENCE_MERCHANT_REGEX =
  /\b(?:unsubscribe|communication\s+preferences|email\s+preferences|manage\s+(?:your\s+)?(?:communication|email)?\s*preferences|opt[\s-]?out|view\s+(?:this\s+)?(?:email\s+)?in\s+(?:your\s+)?browser)\b/i;

const PROMO_MERCHANT_REGEX =
  /\b(?:exclusive\s+world|world\s+of\s+(?:[a-z]+\s+){0,4}credit\s+cards?|credit\s+cards?\s+(?:benefits|offers|privileges|features|rewards)|welcome\s+to\s+(?:the\s+)?(?:exclusive\s+)?world|pre-?approved\s+offer|exclusive\s+offer|special\s+offer|cashback\s+offer)\b/i;

export function isPromotionalMerchantLabel(merchant: string): boolean {
  const trimmed = merchant.trim();
  if (!trimmed) return false;
  return (
    UNSUBSCRIBE_PREFERENCE_MERCHANT_REGEX.test(trimmed) ||
    PROMO_MERCHANT_REGEX.test(trimmed)
  );
}

export function isBoilerplateMerchant(merchant: string): boolean {
  const trimmed = merchant.trim();
  if (!trimmed || trimmed.length < 2) return true;
  if (BOILERPLATE_MERCHANT_REGEX.test(trimmed)) return true;
  return (
    isPromotionalMerchantLabel(trimmed) ||
    /\b(?:send a confirmation message|avoid interest charges|protect your credit score|if not done by you|if you did not|privacy\s+policy|terms\s+(?:&|and)\s+conditions|do\s+not\s+reply)\b/i.test(
      trimmed
    )
  );
}

export function stripBoilerplateFooters(text: string): string {
  return text
    .replace(
      /\b(?:if\s+(?:you\s+)?(?:have\s+)?not\s+(?:done|authorized|initiated|made)\b[\s\S]{0,220}?)(?:\n|$)/gi,
      '\n'
    )
    .replace(
      /\b(?:to\s+(?:report|block|decline|dispute)\b[\s\S]{0,180}?send\s+a\s+confirmation\s+message[\s\S]{0,120}?)(?:\n|$)/gi,
      '\n'
    )
    .replace(/\bto\s+send\s+a\s+confirmation\s+message\b[\s\S]{0,120}$/gim, '')
    .replace(/\bsend\s+a\s+confirmation\s+message\b[\s\S]{0,80}$/gim, '')
    .replace(
      /\b(?:click\s+here\s+to\s+|to\s+)?(?:unsubscribe|manage\s+(?:your\s+)?(?:communication|email)\s+preferences|opt[\s-]?out)\b[^\n.]{0,180}(?:\.|\n|$)/gi,
      '\n'
    )
    .replace(
      /\b(?:communication\s+preferences|email\s+preferences|view\s+(?:this\s+)?(?:email\s+)?in\s+(?:your\s+)?browser)\b[^\n.]{0,120}(?:\.|\n|$)/gi,
      '\n'
    )
    .replace(
      /\b(?:pay\s+(?:now|on\s+time|your\s+bill)\s+to\s+)?avoid\s+interest\s+charges(?:\s*(?:&|and)\s*protect\s+your\s+credit\s+score)?\b/gi,
      ''
    )
    .replace(/\bprotect\s+your\s+credit\s+score\b/gi, '')
    .trim();
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&rsquo;|&lsquo;/gi, "'")
    .replace(/&ldquo;|&rdquo;/gi, '"')
    .replace(/&ndash;|&mdash;/gi, '-')
    .replace(/&rupee;|&#8377;/gi, '₹');
}

export function stripHtmlToText(html: string): string {
  const withBreaks = html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<head[\s\S]*?<\/head>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|tr|li|h[1-6]|section|article|header|footer|blockquote)>/gi, '\n')
    .replace(/<\/(?:td|th|span)>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');

  return cleanInvisibleEmailChars(decodeHtmlEntities(withBreaks))
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

export function hasRefundOrReversalEvidence(text: string): boolean {
  const cleaned = cleanInvisibleEmailChars(text);
  // Require actual refund/reversal/cashback transaction phrasing rather than promo or policy footers
  // (e.g., ignore "earn 5% cashback", "cashback offer", "refund policy", "for refund queries").
  return (
    /\b(?:refund|reversal|chargeback)\s+(?:of|for|amount(?:ing)?\s+to|has\s+been|have\s+been|is|was|will\s+be|credited|processed|initiated|issued|approved|settled|received)\b/i.test(
      cleaned
    ) ||
    /\b(?:has\s+been|have\s+been|is|was)\s+(?:refunded|reversed|credited\s+back)\b/i.test(cleaned) ||
    /(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£)\s*[\d,]+(?:\.\d{1,2})?\s+(?:has\s+been|have\s+been|is|was)?\s*(?:refunded|reversed)\b/i.test(
      cleaned
    ) ||
    /\b(?:cashback\s+(?:of|credited|received)|credited\s+(?:with\s+)?(?:rs\.?|inr|₹|usd|\$)?[\s\d,.]*\s*cashback)\b/i.test(
      cleaned
    ) ||
    /\b(?:order|txn|transaction|payment)\s+(?:refunded|reversed|reversal|refund\s+(?:alert|processed|initiated|credited))\b/i.test(
      cleaned
    ) ||
    /(?:^|\n)\s*(?:re:\s*|fwd:\s*)?(?:credit\s+card\s+|debit\s+card\s+|upi\s+)?(?:refund|reversal|cashback)\s*(?:alert|notification|confirmation|credited)?\s*(?:\n|$)/i.test(
      cleaned
    )
  );
}

const CRED_UTILITY_EXCLUSION_REGEX =
  /\b(?:pay\s+(?:house\s+)?rent|rent\s+payment|electricity\s+bill|broadband\s+bill|mobile\s+(?:recharge|postpaid|prepaid|bill)|gas\s+bill|water\s+bill|fastag\s+recharge|insurance\s+premium|education\s+fee|tuition\s+fee|school\s+fee|cred\s+(?:store|mint|cash|flash))\b/i;

export function isCreditCardBillPaymentText(
  text: string,
  from = '',
  merchant = '',
  bankName = ''
): boolean {
  const combined = `${from}\n${merchant}\n${bankName}\n${text}`;
  if (hasRefundOrReversalEvidence(combined)) {
    return false;
  }

  // Direct copy from CRED / card bill emails
  if (/\b(?:avoid interest charges|protect your credit score)\b/i.test(combined)) {
    return true;
  }

  if (
    /\bcredit\s*card\s*(?:bill\s*)?(?:payment|repayment|settlement|dues|bill|auto[-\s]?debit)\b/i.test(
      combined
    )
  ) {
    return true;
  }

  if (
    /\b(?:payment|paid|pay|received|credited|debited|auto-?debit(?:ed)?|billpay|billdesk|transfer|trf|settled)\b[\s\S]{0,75}\b(?:for|towards|on|against|to)\s+(?:your\s+)?(?:[a-z0-9\s-]{0,35})\b(?:credit\s*card|sbi\s*card|sbicard|card\s*bill|cc\s*bill)\b/i.test(
      combined
    )
  ) {
    return true;
  }

  if (
    /\btowards\s+(?:your\s+)?(?:[a-z0-9\s-]{0,35})\b(?:credit\s*card|sbi\s*card|sbicard|card\s*bill)\b/i.test(
      combined
    ) ||
    /\b(?:thank you for (?:your )?payment|payment confirmation|payment received|we have received(?: your)? payment)\b[\s\S]{0,95}\b(?:credit\s*card|sbi\s*card|sbicard|card\s*ending|card\s*xx)\b/i.test(
      combined
    ) ||
    /\b(?:your\s+)?(?:[a-z0-9\s-]{0,35})\b(?:credit\s*card|sbi\s*card|sbicard)\b[\s\S]{0,55}\b(?:has been|is|was)\s+credited\b/i.test(
      combined
    )
  ) {
    return true;
  }

  if (
    /\b(?:bbps|billpay|billdesk|bharat\s*bill)\b[\s\S]{0,70}\b(?:credit\s*card|sbi\s*card|sbicard|cc\s*bill|card\s*bill|hdfc\s*card|icici\s*card|axis\s*card|kotak\s*card|onecard)\b/i.test(
      combined
    ) ||
    /\b(?:cc\s*(?:bill|payment|pay)|card\s*bill|cardbill|ccbill)\b/i.test(combined) ||
    /\b(?:upi|bil|neft|imps)[/-][^\n]{0,45}\b(?:cred|sbicard|credpay|cheq|ccbill)\b/i.test(combined)
  ) {
    return true;
  }

  // CRED / Cheq credit card bill payments (bank_name === 'CRED', sender cred.club, VPA cred@, UPI-CRED, etc.)
  const hasCredSignal =
    bankName === 'CRED' ||
    /\b(?:cred\.club|credpay|cred@|dreamplug|cheq\.one|cheq@)\b/i.test(combined) ||
    (/\bcred\b/i.test(combined) &&
      /\b(?:card|bill|payment|paid|upi|vpa|debited|credited|received|score|interest|bil|neft|imps)\b/i.test(
        combined
      ));

  if (hasCredSignal && !CRED_UTILITY_EXCLUSION_REGEX.test(combined)) {
    return true;
  }

  // Issuer card portal names (e.g. SBI Card, HDFC Card Payment, ICICI Card Payment)
  if (
    /\b(?:(?:sbi|hdfc|icici|axis|kotak|idfc|indusind|rbl|yes|citi|hsbc|amex|one)\s*card|sbicard)\b[\s\S]{0,55}\b(?:bill|payment|paid|received|credited|due|repayment)\b/i.test(
      combined
    )
  ) {
    return true;
  }

  return false;
}

export function stripNonDirectionalCreditTerms(text: string): string {
  return text
    .replace(
      /\b(?:credit\s+card|credit\s+limit|available\s+credit|credit\s+line|credit\s+score|credit\s+facility|credit\s+alert|credit\s+statement|credit\s+summary|card\s+credit)\b/gi,
      ' card_term '
    )
    .replace(
      /\b(?:\d+\s+)?(?:reward\s*points?|neu\s*coins?|super\s*coins?|payback\s*points?|edge\s*rewards?|loyalty\s*points?|cash\s*points?|bonus\s*points?|air\s*miles|miles)\s+(?:have\s+been|has\s+been|are|were|will\s+be)?\s*credited\b/gi,
      ' rewards_earned '
    );
}

export function classifyTransactionDirection(
  subject: string,
  body: string,
  paymentMode: PaymentMode
): TransactionType {
  const fullText = cleanInvisibleEmailChars(`${subject}\n${body}`);
  const normalized = stripNonDirectionalCreditTerms(stripBoilerplateFooters(fullText));
  const isRefundOrReversal = hasRefundOrReversalEvidence(fullText);

  if (isRefundOrReversal) {
    return 'CREDIT';
  }

  const explicitAccountDebit =
    /\b(?:a\/c|acct|account|card|card_term|wallet)\b[\s\S]{0,60}\b(?:has been|have been|is|was|were)?\s*(?:debited|charged|auto-debited|used)\b/i.test(
      normalized
    ) ||
    /(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£)\s*[\d,]+(?:\.\d{1,2})?\s+(?:has been|have been|is|was|were)?\s*(?:debited|spent|deducted|withdrawn|charged|paid|sent|used|transferred)\b/i.test(
      normalized
    ) ||
    /\b(?:spent|debited|deducted|withdrawn|charged|auto-debited|purchased|swiped)\b/i.test(
      normalized
    ) ||
    /\b(?:you|we)\s+(?:have\s+)?(?:paid|spent|sent|transferred)\s+(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£)?\s*[\d,]+/i.test(
      normalized
    ) ||
    /\b(?:your\s+payment\s+of|thank\s+you\s+for\s+(?:your\s+)?payment|we\s+(?:have\s+)?received\s+(?:your\s+)?payment|payment\s+(?:of\s+)?(?:rs\.?|inr|₹|usd|\$)[\s\d,.]+\s+(?:has\s+been\s+received|received|completed|successful|confirmed|paid|to|towards|for)|amount\s+paid|total\s+paid|bill\s+paid|order\s+paid|paid\s+(?:to|via|using|through|at)|sent\s+(?:to|via)|transferred\s+to|trf\s+to)\b/i.test(
      normalized
    );

  const explicitAccountCredit =
    /\b(?:your\s+)?(?:a\/c|acct|account|wallet)\b[\s\S]{0,55}\b(?:has been|have been|is|was|were)?\s*(?:credited|deposited)\b/i.test(
      normalized
    ) ||
    /(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£)\s*[\d,]+(?:\.\d{1,2})?\s+(?:has been|have been|is|was|were)?\s*(?:credited\s+(?:to|in|into)\s+(?:your\s+)?(?:a\/c|acct|account|card|card_term|bank|wallet)|deposited\s+(?:to|in|into)\s+(?:your\s+)?(?:a\/c|acct|account|bank|wallet)|credited\b(?!\s+to\s+(?:vpa|upi|merchant|payee|beneficiary|recipient)))/i.test(
      normalized
    ) ||
    /\b(?:credited\s+(?:to|in|into)\s+(?:your\s+)?(?:a\/c|acct|account|card|card_term|bank|wallet)|credited\s+with|deposited\s+(?:to|in|into)\s+(?:your\s+)?(?:a\/c|acct|account|bank|wallet)|salary\s+credited|interest\s+credited|received\s+(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£)\s*[\d,]+(?:\.\d{1,2})?\s+(?:in|into)\s+(?:your\s+)?(?:a\/c|acct|account|bank|wallet)|you\s+(?:have\s+)?received\s+(?:rs\.?|inr|₹|usd|\$)|amount\s+received\s+in\s+(?:your\s+)?(?:a\/c|acct|account)|money\s+received\s+in\s+(?:your\s+)?(?:a\/c|acct|account))\b/i.test(
      normalized
    );

  if (explicitAccountDebit) {
    return 'DEBIT';
  }

  if (explicitAccountCredit) {
    return 'CREDIT';
  }

  if (
    /\b(?:debit|paid|payment|sent|transferred|trf|swipe|completed|used|purchase)\b/i.test(
      normalized
    ) &&
    !/\b(?:salary|dividend|interest|reimbursement)\s+(?:paid|credited)\b/i.test(normalized)
  ) {
    return 'DEBIT';
  }

  if (paymentMode === 'Credit Card') {
    return 'DEBIT';
  }

  if (/\b(?:credited|deposited|salary|reimbursement)\b/i.test(normalized)) {
    return 'CREDIT';
  }

  return 'DEBIT';
}

export function inferCategory(
  merchant: string,
  type: TransactionType,
  body: string,
  bankName = ''
): ExpenseCategory {
  if (isCreditCardBillPaymentText(body, '', merchant, bankName)) {
    return 'Credit Card Payment';
  }

  const cleanBody = stripBoilerplateFooters(body);

  if (type === 'CREDIT') {
    const lower = `${merchant} ${cleanBody}`.toLowerCase();
    if (
      /\b(?:salary|payroll|stipend|dividend|bonus|reimbursement)\b/.test(lower) ||
      /\binterest\s+(?:credited|earned|paid|payout)\b/.test(lower)
    ) {
      return 'Salary & Income';
    }
    return 'Transfers';
  }

  const haystack = `${merchant} ${cleanBody}`.toLowerCase();
  if (
    /\b(?:swiggy|zomato|eatclub|box8|mojo pizza|faasos|behrouz|oven story|rebel foods|starbucks|blue tokai|third wave|dominos|pizza|mcdonald|kfc|burger|cafe|coffee|restaurant|dining|bakery|chai|bistro|eats)\b/.test(
      haystack
    )
  ) {
    return 'Food & Dining';
  }
  if (
    /\b(?:blinkit|zepto|instamart|bigbasket|dmart|supermarket|grocery|grocer|fresh|milk|organic|nature.?s basket)\b/.test(
      haystack
    )
  ) {
    return 'Groceries';
  }
  if (
    /\b(?:uber|ola|rapido|metro|fastag|hpcl|bpcl|indianoil|petrol|fuel|shell|parking|toll|namma yatri)\b/.test(
      haystack
    )
  ) {
    return 'Transport & Fuel';
  }
  if (
    /\b(?:amazon|flipkart|myntra|ajio|nykaa|croma|reliance digital|decathlon|ikea|zara|uniqlo|apple store|retail)\b/.test(
      haystack
    )
  ) {
    return 'Shopping';
  }
  if (
    /\b(?:airtel|jio|vi|vodafone|bsnl|bescom|tata power|electricity|water bill|gas bill|broadband|act fibernet|recharge|dth|insurance|rent)\b/.test(
      haystack
    )
  ) {
    return 'Bills & Utilities';
  }
  if (
    /\b(?:netflix|spotify|youtube|hotstar|prime video|bookmyshow|pvr|inox|steam|playstation|cinema|concert)\b/.test(
      haystack
    )
  ) {
    return 'Entertainment';
  }
  if (
    /\b(?:indigo|air india|vistara|akasa|irctc|makemytrip|goibibo|agoda|airbnb|hotel|flight|booking\.com)\b/.test(
      haystack
    )
  ) {
    return 'Travel';
  }
  if (
    /\b(?:apollo|1mg|pharmeasy|practo|hospital|clinic|pharmacy|medical|cult\.fit|gym|lab|diagnostic)\b/.test(
      haystack
    )
  ) {
    return 'Health & Wellness';
  }
  if (/\b(?:transfer|imps|neft|rtgs|self|sent to)\b/.test(haystack)) {
    return 'Transfers';
  }
  return 'Other';
}

function parseAmount(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').trim();
  const num = Number.parseFloat(cleaned);
  if (!Number.isFinite(num) || num <= 0 || num > 100_000_000) return null;
  return Math.round(num * 100) / 100;
}

function parseCurrency(raw?: string): string {
  if (!raw) return 'INR';
  const upper = raw.toUpperCase().replace(/\./g, '').trim();
  if (upper === 'RS' || upper === '₹' || upper === 'INR') return 'INR';
  if (upper === 'USD' || upper === '$') return 'USD';
  if (upper === 'EUR' || upper === '€') return 'EUR';
  if (upper === 'GBP' || upper === '£') return 'GBP';
  return 'INR';
}

function detectBankName(from: string, subject: string, body: string): string {
  const combined = `${from} ${subject} ${body}`.toLowerCase();
  if (/hdfc/.test(combined)) return 'HDFC Bank';
  if (/icici/.test(combined)) return 'ICICI Bank';
  if (/\bsbi\b|state bank of india|onlinesbi/.test(combined)) return 'SBI';
  if (/axis bank|axisbank/.test(combined)) return 'Axis Bank';
  if (/kotak/.test(combined)) return 'Kotak Mahindra Bank';
  if (/idfc/.test(combined)) return 'IDFC FIRST Bank';
  if (/yes bank|yesbank/.test(combined)) return 'YES Bank';
  if (/indusind/.test(combined)) return 'IndusInd Bank';
  if (/amex|american express/.test(combined)) return 'American Express';
  if (/fi\.money|fi visa|federal bank/.test(combined)) return 'Federal Bank (Fi)';
  if (/jupiter/.test(combined)) return 'Jupiter';
  if (/onecard|getonecard/.test(combined)) return 'OneCard';
  if (/slice/.test(combined)) return 'Slice';
  if (/google pay|gpay|tez/.test(combined)) return 'Google Pay';
  if (/phonepe/.test(combined)) return 'PhonePe';
  if (/paytm/.test(combined)) return 'Paytm';
  if (/amazon pay/.test(combined)) return 'Amazon Pay';
  if (/razorpay/.test(combined)) return 'Razorpay';
  if (/cred\.club|\bcred\b/.test(combined)) return 'CRED';
  if (/citibank|\bciti\b/.test(combined)) return 'Citibank';
  if (/hsbc/.test(combined)) return 'HSBC';
  if (/standard chartered|\bscb\b/.test(combined)) return 'Standard Chartered';
  if (/pnb|punjab national/.test(combined)) return 'PNB';
  if (/bank of baroda|\bbob\b/.test(combined)) return 'Bank of Baroda';
  if (/canara bank/.test(combined)) return 'Canara Bank';
  if (/chase/.test(combined)) return 'Chase';
  return 'Bank Alert';
}

function detectPaymentMode(body: string, subject: string): PaymentMode {
  const combined = `${subject} ${body}`.toLowerCase();
  if (/\bupi\b|vpa|@[a-z0-9]+bank|@ok[a-z]+|@ybl|@ibl|@axl|@paytm|upi ref|google pay|phonepe|paytm/.test(combined)) {
    return 'UPI';
  }
  if (/credit card|cc\s*xx|cc ending|card ending.*credit|amex|onecard|visa credit|mastercard credit/.test(combined)) {
    return 'Credit Card';
  }
  if (/debit card|dc\s*xx|atm card|pos purchase.*debit|visa card|debit card ending/.test(combined)) {
    return 'Debit Card';
  }
  if (/netbanking|imps|neft|rtgs|a\/c.*trf|account transfer|billpay/.test(combined)) {
    return 'NetBanking';
  }
  return 'Other';
}

function cleanMerchantName(raw: string): string {
  let cleaned = raw
    .replace(/\s+(?:today|yesterday)\s+at\s+\d.*$/i, '')
    .replace(/\s+on\s+\d{1,2}[-/\s].*$/i, '')
    .replace(/\s+ref(?:erence)?\s*(?:no\.?|id|#)?\s*[:.]?\s*\w+.*$/i, '')
    .replace(/\s+upi\s*(?:ref|id|txn)?.*$/i, '')
    .replace(/\s+avl\s*bal.*$/i, '')
    .replace(/\s+available\s*(?:balance|limit).*$/i, '')
    .replace(/\s+if\s+you\s+did\s+not.*$/i, '')
    .replace(/\s+if\s+not\s+done.*$/i, '')
    .replace(/\s+tap\s+to\s+split.*$/i, '')
    .replace(/\s+for\s+more\s+details.*$/i, '')
    .replace(/[.;:,]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  const vpaWithName = cleaned.match(/^[a-z0-9._-]+@[a-z0-9.-]+\s+(.+)$/i);
  if (vpaWithName && vpaWithName[1].trim().length >= 2) {
    cleaned = vpaWithName[1].trim();
  } else if (/^[a-z0-9._-]+@[a-z0-9.-]+$/i.test(cleaned)) {
    cleaned = cleaned
      .split('@')[0]
      .replace(/[._-]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }

  return cleaned.slice(0, 80) || 'Unknown Merchant';
}

function finalizeParsedTransaction(
  tx: ParsedTransaction,
  input: InboundEmailInput,
  fullText: string
): ParsedTransaction {
  const resolvedInstrument =
    tx.payment_instrument ?? extractInstrumentIdentifierFromText(fullText, tx.payment_mode);

  const isBillPayment = isCreditCardBillPaymentText(fullText, input.from, tx.merchant, tx.bank_name);
  if (isBillPayment) {
    const label =
      tx.bank_name !== 'Bank Alert' ? `${tx.bank_name} Credit Card Bill` : 'Credit Card Bill Payment';
    return {
      ...tx,
      payment_instrument: resolvedInstrument,
      merchant:
        isBoilerplateMerchant(tx.merchant) || tx.merchant === 'Bank Transaction'
          ? label
          : tx.merchant,
      category: 'Credit Card Payment',
      exclude_from_totals: true,
    };
  }

  if (
    tx.payment_mode === 'Credit Card' &&
    tx.transaction_type === 'CREDIT' &&
    !hasRefundOrReversalEvidence(fullText)
  ) {
    return {
      ...tx,
      payment_instrument: resolvedInstrument,
      transaction_type: 'DEBIT',
      category: inferCategory(tx.merchant, 'DEBIT', fullText, tx.bank_name),
      exclude_from_totals: false,
    };
  }

  return {
    ...tx,
    payment_instrument: resolvedInstrument,
    exclude_from_totals: false,
  };
}

function hasExecutedTransactionEvidence(subject: string, body: string): boolean {
  const rawText = cleanInvisibleEmailChars(`${subject}\n${body}`);
  const hasAmount =
    /(?:Rs\.?|INR|₹|USD|\$|EUR|€|GBP|£)\s*[\d,]+(?:\.\d{1,2})?/i.test(rawText) ||
    /[\d,]+(?:\.\d{1,2})?\s*(?:INR|Rs\.?|USD|EUR|GBP)/i.test(rawText);
  if (!hasAmount) return false;

  // Strip non-directional credit terms ("credit limit", "12 Reward Points credited") and unsubscribe footers
  const text = stripNonDirectionalCreditTerms(stripBoilerplateFooters(rawText))
    .replace(
      /\b(?:on\s+every|for\s+every|every|per)\s+(?:Rs\.?|INR|₹|USD|\$|EUR|€|GBP|£)\s*[\d,]+(?:\.\d{1,2})?\s+(?:you\s+)?spent\b/gi,
      ' reward_rate_spent '
    )
    .replace(
      /\b(?:if|when|once)\s+(?:Rs\.?|INR|₹|USD|\$|EUR|€|GBP|£)\s*[\d,]+(?:\.\d{1,2})?\s+(?:is\s+|are\s+)?spent\b/gi,
      ' milestone_condition '
    )
    .replace(
      /(?:Rs\.?|INR|₹|USD|\$|EUR|€|GBP|£)\s*[\d,]+(?:\.\d{1,2})?\s+(?:is\s+)?spent\s+(?:within\s+\d+\s+days|in\s+(?:a|one)\s+(?:year|annum|month|quarter)|in\s+the\s+first\s+\d+\s+days)\b/gi,
      ' milestone_condition '
    )
    .replace(
      /\b(?:will|would|shall)\s+(?:not\s+|no\s+longer\s+|continue\s+to\s+)?(?:be\s+)?(?:discontinued|sent|received|charged|debited|credited|paid|applied)\b/gi,
      ' future_policy_verb '
    );

  // Credit card bill due reminders often say "Total amount due: Rs. 8,878... avoid interest charges" without an executed transfer
  const isBillDueReminder =
    /\b(?:total\s+amount\s+due|minimum\s+amount\s+due|bill\s+is\s+generated|statement\s+is\s+ready|e-?statement|pay\s+(?:by|before)\s+\d|due\s+date|due\s+on|avoid\s+interest\s+charges|protect\s+your\s+credit\s+score)\b/i.test(
      rawText
    ) &&
    !/\b(?:has been|is|was|were)\s+(?:debited|credited|deducted|spent|charged|auto-debited|settled|received)\b/i.test(
      text
    ) &&
    !/\b(?:payment\s+(?:of|for)\s+(?:rs\.?|inr|₹)?[\s\d,.]+[\s\S]{0,60}?\b(?:has been|is|was)?\s*received|we\s+have\s+received\s+(?:your\s+)?payment|payment\s+(?:received|successful|confirmed)|debited\s+(?:from|for|with|by))\b/i.test(
      text
    );

  if (isBillDueReminder) {
    return false;
  }

  const isOtpNotice =
    /\b(?:one\s+time\s+password|\botp\b\s*(?:is|for)|verification\s+code|do\s+not\s+share(?:\s+this)?\s+otp)\b/i.test(
      rawText
    ) &&
    !/\b(?:has been|have been|is|was|were)\s+(?:debited|credited|deducted|charged|spent|refunded|completed)\b/i.test(
      text
    );

  if (isOtpNotice) {
    return false;
  }

  return (
    /(?:a\/c|acct|account|wallet)\s*(?:no\.?)?\s*[xX*\d]{2,}[\s\S]{0,45}\b(?:has been|have been|is|was|were)\s+(?:debited|credited|deducted|charged|settled|auto-debited)\b/i.test(
      text
    ) ||
    /(?:(?:credit|debit)\s+card|card_term)\s+(?:ending\s+(?:with|in)\s+|no\.?\s*)?(?:[xX*]{2,}\d{2,4}|\d{4}|[xX*]{4,})\b[\s\S]{0,55}\b(?:has been|have been|is|was|were)\s+(?:debited|credited|charged|used|spent|swiped)\b/i.test(
      text
    ) ||
    /(?:has been|have been|is|was|were)\s+(?:debited|credited(?!\s+in\s+\d+\s*(?:sec|min|hr|hour|day))|spent|withdrawn|deducted|paid|sent|transferred|charged|refunded|deposited|auto-debited)\s+(?:by|for|with|of|to|from|in|into|at)?\s*(?:Rs\.?|INR|₹|USD|\$|EUR|€|GBP|£)\s*[\d,]+/i.test(
      text
    ) ||
    /(?<!up\s+to\s+)(?<!upto\s+)(?<!every\s+)(?<!per\s+)(?:Rs\.?|INR|₹|USD|\$|EUR|€|GBP|£)\s*[\d,]+(?:\.\d{1,2})?(?!\s*(?:lakh|lakhs|lac|lacs|cr|crore|crores)\b)\s+(?:has been|have been|is|was|were)?\s*(?:debited|credited(?!\s+in\s+\d+\s*(?:sec|min|hr|hour|day))|spent|paid|sent|withdrawn|deducted|charged|transferred|refunded|deposited|received)\b/i.test(
      text
    ) ||
    /\b(?:payment|txn|transaction|transfer|refund|reversal|order)\s+(?:of|for)\s+(?:Rs\.?|INR|₹|USD|\$|EUR|€|GBP|£)\s*[\d,]+(?:\.\d{1,2})?[\s\S]{0,45}\b(?:has been|have been|is|was|were)\s+(?:completed|received|confirmed|processed|settled|debited|credited|refunded|successful)\b/i.test(
      text
    ) ||
    /\b(?:debited|spent|withdrawn|deducted|auto-debited|refunded|deposited|swiped|charged|paid|sent|transferred)\s+(?:(?:by|for|with|of|to)\s+)?(?!(?:up\s*to|upto)\b)(?:(?:Rs\.?|INR|₹|USD|\$|EUR|€|GBP|£)\s*[\d,]+(?:\.\d{1,2})?(?!\s*(?:lakh|lakhs|lac|lacs|cr|crore|crores)\b)|[\d,]+(?:\.\d{1,2})?\s*(?:INR|Rs\.?|USD|EUR|GBP))\b/i.test(
      text
    ) ||
    /\b(?:upi\s*(?:txn|transaction|ref)|vpa\s+\S+|a\/c\s*[\dxX*]+[\s-]*(?:debited|credited)|(?:(?:credit|debit)\s+card|card_term)\s+(?:ending\s+(?:with|in)\s+|no\.?\s*)?(?:[xX*]{2,}\d{2,4}|\d{4}|[xX*]{4,})\b[\s\S]{0,55}\b(?:debited|charged|used|spent|for\s+(?:a\s+transaction\s+of\s+)?(?:Rs\.?|INR|₹|USD|\$|EUR|€|GBP|£)\s*[\d,]+))\b/i.test(
      text
    ) ||
    /\b(?:payment\s+(?:of|for)\s+(?:rs\.?|inr|₹|usd|\$)[\s\d,.]+[\s\S]{0,55}\b(?:completed|successful|received|confirmed)|(?:we\s+(?:have\s+)?)?received\s+(?:your\s+)?payment\s+(?:of\s+)?(?:rs\.?|inr|₹|usd|\$)|thank\s+you\s+for\s+(?:your\s+)?payment[\s\S]{0,55}(?:rs\.?|inr|₹|usd|\$)|(?:you|we)\s+(?:have\s+)?(?:paid|sent|spent|received|transferred)\s+(?:rs\.?|inr|₹|usd|\$)|purchased\s+at|swipe of|trf to)\b/i.test(
      text
    )
  );
}

export function isServiceOrPolicyNotice(subject: string, body: string): boolean {
  const text = cleanInvisibleEmailChars(`${subject} ${body}`).toLowerCase();
  return (
    /\bsms\s+alerts?\s+(?:will\s+be|have\s+been|are)?\s*(?:discontinued|stopped|revised|updated|enabled|disabled|changed)\b/.test(
      text
    ) ||
    /\b(?:will\s+be|have\s+been|has\s+been)\s+discontinued\b/.test(text) ||
    /\bwill\s+continue\s+to\s+receive\s+(?:sms|email|transaction)\s+alerts?\b/.test(text) ||
    /\belectronic\s+banking\s+transactions?\s+include\b/.test(text) ||
    /\btransactions?\s+of\s+value\s+(?:rs\.?|inr|₹|¹|\$|usd)?\s*[\d,]+\s+and\s+(?:below|above)\b/.test(
      text
    ) ||
    /\b(?:with\s+effect\s+from|w\.?\s*e\.?\s*f\.?|effective\s+from)\s+(?:\d{1,2}\s+[a-z]{3,9}|[a-z]{3,9}\s+\d{1,2})\b/.test(
      text
    ) ||
    /\b(?:important\s+(?:update|notice|information|announcement)|service\s+(?:update|notice)|policy\s+update|schedule\s+of\s+charges|revision\s+in\s+(?:charges|fees|limits|alerts|terms))\b/.test(
      text
    )
  );
}

export function isMerchantOrderSummaryEmail(subject: string, body: string): boolean {
  const raw = cleanInvisibleEmailChars(`${subject}\n${body}`);
  if (hasRefundOrReversalEvidence(raw)) {
    return false;
  }

  const lower = raw.toLowerCase();
  const hasOrderSummaryMarkers =
    /\border\s+journey\b/.test(lower) ||
    /\bsaved\s+on\s+this\s+order\b/.test(lower) ||
    /\bpromotional\s+savings\b/.test(lower) ||
    /\bextra\s+discount\s+for\s+you\b/.test(lower) ||
    (/\bbill\s+details\b/.test(lower) &&
      /\b(?:order\s+id|delivery\s+fee|item\s+total|packaging\s+charges?|restaurant\s+(?:charges?|gst|packaging)|platform\s+fee|saved\s+with)\b/.test(
        lower
      )) ||
    (/\border\s+id\b/.test(lower) &&
      /\b(?:delivery\s+fee|item\s+total|free\s+delivery|saved\s+with|order\s+delivered|delivered\s+on)\b/.test(
        lower
      ));

  if (!hasOrderSummaryMarkers) {
    return false;
  }

  const hasBankAccountDebitAlert =
    /(?:a\/c|acct|account)\s*(?:no\.?)?\s*[xX*\d]{2,}[\s\S]{0,45}\b(?:has been|have been|is|was|were)\s+(?:debited|credited)\b/i.test(
      raw
    ) ||
    /(?:credit|debit)\s+card\s+(?:ending\s+(?:with|in)\s+|no\.?\s*)?(?:[xX*]{2,}\d{2,4}|\d{4}|[xX*]{4,})\b[\s\S]{0,55}\b(?:has been|have been|is|was|were)?\s*(?:debited|charged|used|spent)\b/i.test(
      raw
    ) ||
    /\bupi\s*(?:ref(?:erence)?(?:\s*no\.?|\s*id)?|txn(?:\s*id)?)\s*[:#/-]?\s*[a-z0-9]{6,}\b/i.test(
      raw
    );

  return !hasBankAccountDebitAlert;
}

export function isLikelyPromotional(subject: string, body: string): boolean {
  const text = cleanInvisibleEmailChars(`${subject} ${body}`).toLowerCase();

  // Strictly block OTP / forwarding-confirmation / statement-ready notices when they lack executed txn verbs
  const isStrictNonTxn =
    /\b(?:one time password|\botp\b\s*(?:is|for)|verification code|forwarding confirmation|confirm.*forwarding)\b/.test(
      text
    );

  if (isStrictNonTxn && !hasExecutedTransactionEvidence(subject, body)) {
    return true;
  }

  if (isServiceOrPolicyNotice(subject, body) && !hasExecutedTransactionEvidence(subject, body)) {
    return true;
  }

  const hasPromoSignal =
    /(?:pre-?approved|pre-?qualified|apply now|exclusive offer|special offer|existing offer|claim (?:your )?offer|explore (?:your )?(?:existing )?offer|exclusive\s+world|world\s+of\s+(?:[a-z]+\s+){0,4}credit\s+cards?|welcome\s+to\s+(?:the\s+)?(?:exclusive\s+)?world|welcome\s+to\s+(?:[a-z]+\s+){0,3}credit\s+cards?|exclusive\s+(?:privileges|benefits|features|rewards|deals)|(?:step\s+into|enter|discover)\s+(?:the\s+)?(?:exclusive\s+)?world|activate\s+(?:your\s+)?(?:new\s+)?(?:credit|debit)?\s*card|set\s+(?:your\s+)?(?:card\s+)?pin|(?:welcome|key|card)\s+benefits|joining\s+(?:benefit|bonus|perk|fee)|annual\s+fee\s*(?:waiver|benefit)?|(?:airport\s+)?lounge\s+access|earn\s+\d+(?:x|%)\s+(?:reward|cash|edge|payback|super)?\s*(?:points?|coins?|cashback)|flat \d+% off|cashback offer|unlock rewards|upgrade your card|limited[- ]period offer|limited[- ]time|newsletter|we want you back|haven't seen you|we miss you|rediscover|on your next purchase|next order|promo\s*code|coupon\s*code|use code|gift\s*voucher|save (?:up to )?(?:rs\.?|inr|₹|\$|usd)|shop now|order now|buy now|statement is ready|e-statement|minimum amount due|total amount due|bill is generated|due date|avoid interest charges|protect your credit score|congratulations!\s*you|\bunsubscribe\b|communication preferences|email preferences|manage (?:your )?(?:communication |email )?preferences|opt[- ]?out|view (?:this )?(?:email )?in (?:your )?browser|personal loan|home loan|car loan|instant loan|loan (?:offer|up\s*to|against|disbursal)|(?:insurance|life|term|health|accident|air accident|cyber|travel|fraud)\s+cover|cover\s+(?:of|up\s*to)|sum\s+assured|zero\s+(?:lost\s+card\s+)?liability|lost\s+card\s+liability|(?:credit|spend|daily|transaction|transfer|withdrawal)\s+limit\s+(?:increase|upgrade|enhance|offer|revised|is|of)|enhance your (?:credit )?limit|complimentary\s+(?:cover|insurance|membership|lounge|access|benefits?)|milestone\s+benefit|redeem\s+(?:your )?points|no[- ]?cost\s+emi|convert\s+(?:to|into)\s+emi|flexi(?:pay)?\s+emi|(?:up\s*to|upto)\s+(?:rs\.?|inr|₹|\$|usd|eur|gbp)|fixed\s+deposit|term\s+deposit|mutual\s+fund|wealth\s+management|terms\s*(?:&|and)\s*conditions|t&c\s*apply|privacy\s+policy)/.test(
      text
    );

  if (!hasPromoSignal) return false;

  // Real transaction alerts often include promo banners in the footer; keep them if executed txn evidence exists.
  return !hasExecutedTransactionEvidence(subject, body);
}

function tryIndianBankRegex(input: InboundEmailInput, body: string): ParsedTransaction | null {
  const bankName = detectBankName(input.from, input.subject, body);
  const fullText = `${input.subject}\n${body}`;
  const cleanText = stripBoilerplateFooters(fullText);
  const snippet = body.replace(/\s+/g, ' ').trim().slice(0, RAW_EMAIL_SNIPPET_LIMIT);
  const txDate = input.receivedAt || new Date().toISOString();

  // 1. HDFC Bank
  if (bankName === 'HDFC Bank') {
    const hdfcUpi = cleanText.match(
      /(Rs\.?|INR|₹)\s*([\d,]+(?:\.\d{1,2})?)\s+(?:has been|is|was)\s+(debited|credited)\s+(?:from|to)\s+(?:your\s+)?(?:HDFC\s+Bank\s+)?account\s+\S+\s+(?:to|from|by)\s+(?:VPA\s+)?([^\n.]+?)(?:\s+on\s+|\.|$)/i
    );
    if (hdfcUpi) {
      const amount = parseAmount(hdfcUpi[2]);
      if (amount) {
        const type: TransactionType = hdfcUpi[3].toLowerCase() === 'credited' ? 'CREDIT' : 'DEBIT';
        const merchant = cleanMerchantName(hdfcUpi[4]);
        return finalizeParsedTransaction(
          {
            amount,
            currency: parseCurrency(hdfcUpi[1]),
            transaction_type: type,
            merchant,
            category: inferCategory(merchant, type, fullText, bankName),
            payment_mode: detectPaymentMode(body, input.subject),
            bank_name: 'HDFC Bank',
            transaction_date: txDate,
            raw_email_snippet: snippet,
            parser_source: `local:hdfc:${EMAIL_PARSER_VERSION}`,
          },
          input,
          fullText
        );
      }
    }

    const hdfcCard = cleanText.match(
      /(?:Credit|Debit)\s+Card\s+(?:ending\s+(?:with\s+|in\s+)?|no\.?\s*)?[\dxX*]+\s+for\s+(Rs\.?|INR|₹)\s*([\d,]+(?:\.\d{1,2})?)\s+at\s+([^\n.]+?)(?:\s+on\s+|\.|$)/i
    );
    if (hdfcCard) {
      const amount = parseAmount(hdfcCard[2]);
      if (amount) {
        const merchant = cleanMerchantName(hdfcCard[3]);
        const mode: PaymentMode = /debit card/i.test(fullText) ? 'Debit Card' : 'Credit Card';
        const type = classifyTransactionDirection(input.subject, body, mode);
        return finalizeParsedTransaction(
          {
            amount,
            currency: parseCurrency(hdfcCard[1]),
            transaction_type: type,
            merchant,
            category: inferCategory(merchant, type, fullText, bankName),
            payment_mode: mode,
            bank_name: 'HDFC Bank',
            transaction_date: txDate,
            raw_email_snippet: snippet,
            parser_source: `local:hdfc:${EMAIL_PARSER_VERSION}`,
          },
          input,
          fullText
        );
      }
    }
  }

  // 2. ICICI Bank
  if (bankName === 'ICICI Bank') {
    const iciciCard = cleanText.match(
      /(?:Credit|Debit)\s+Card\s+[\dxX*]+\s+has been used for a transaction of\s+(Rs\.?|INR|₹)\s*([\d,]+(?:\.\d{1,2})?)\s+(?:on\s+[^at]+?\s+)?at\s+([^\n.]+?)(?:\.|\s+Info|\s+Available|$)/i
    );
    if (iciciCard) {
      const amount = parseAmount(iciciCard[2]);
      if (amount) {
        const merchant = cleanMerchantName(iciciCard[3]);
        return finalizeParsedTransaction(
          {
            amount,
            currency: parseCurrency(iciciCard[1]),
            transaction_type: 'DEBIT',
            merchant,
            category: inferCategory(merchant, 'DEBIT', fullText, bankName),
            payment_mode: /debit card/i.test(fullText) ? 'Debit Card' : 'Credit Card',
            bank_name: 'ICICI Bank',
            transaction_date: txDate,
            raw_email_snippet: snippet,
            parser_source: `local:icici:${EMAIL_PARSER_VERSION}`,
          },
          input,
          fullText
        );
      }
    }

    const iciciAcct = cleanText.match(
      /(?:Acct|Account|A\/c)(?:\s+no\.?)?\s+[\dxX*]+\s+(?:is|has been)\s+(debited|credited)\s+(?:with|by|for)\s+(Rs\.?|INR|₹)\s*([\d,]+(?:\.\d{1,2})?)(?:[\s\S]{0,60}?(?:;\s*|Info:\s*|to\s+|from\s+)([^\n.;]+?))?(?:\s+credited|\s+debited|\.|UPI\s*Ref|Available|$)/i
    );
    if (iciciAcct) {
      const amount = parseAmount(iciciAcct[3]);
      if (amount) {
        const type: TransactionType = iciciAcct[1].toLowerCase() === 'credited' ? 'CREDIT' : 'DEBIT';
        const rawCandidate = iciciAcct[4] ? cleanMerchantName(iciciAcct[4]) : '';
        const merchant =
          rawCandidate && !isBoilerplateMerchant(rawCandidate)
            ? rawCandidate
            : 'ICICI Bank Transaction';
        return finalizeParsedTransaction(
          {
            amount,
            currency: parseCurrency(iciciAcct[2]),
            transaction_type: type,
            merchant,
            category: inferCategory(merchant, type, fullText, bankName),
            payment_mode: detectPaymentMode(body, input.subject),
            bank_name: 'ICICI Bank',
            transaction_date: txDate,
            raw_email_snippet: snippet,
            parser_source: `local:icici:${EMAIL_PARSER_VERSION}`,
          },
          input,
          fullText
        );
      }
    }
  }

  // 3. SBI
  if (bankName === 'SBI') {
    const sbiMatch = cleanText.match(
      /(?:A\/c|Acct|Account)(?:\s+no\.?)?\s+[\dxX*]+[\s-]*(?:is\s+|has been\s+)?(debited|credited)\s+(?:by|for|with|of)\s+(Rs\.?|INR|₹)\s*([\d,]+(?:\.\d{1,2})?)(?:[\s\S]{0,65}?(?:trf to|transfer to|VPA\s+|by\s+UPI\s+to|to\s+|from\s+)([^\n.;]+?))?(?:\s+Ref|\s+on\s+|\.|$)/i
    );
    if (sbiMatch) {
      const amount = parseAmount(sbiMatch[3]);
      if (amount) {
        const type: TransactionType = sbiMatch[1].toLowerCase() === 'credited' ? 'CREDIT' : 'DEBIT';
        const rawCandidate = sbiMatch[4] ? cleanMerchantName(sbiMatch[4]) : '';
        const merchant =
          rawCandidate && !isBoilerplateMerchant(rawCandidate) ? rawCandidate : 'SBI Transfer';
        return finalizeParsedTransaction(
          {
            amount,
            currency: parseCurrency(sbiMatch[2]),
            transaction_type: type,
            merchant,
            category: inferCategory(merchant, type, fullText, bankName),
            payment_mode: detectPaymentMode(body, input.subject),
            bank_name: 'SBI',
            transaction_date: txDate,
            raw_email_snippet: snippet,
            parser_source: `local:sbi:${EMAIL_PARSER_VERSION}`,
          },
          input,
          fullText
        );
      }
    }
  }

  // 4. Axis Bank
  if (bankName === 'Axis Bank') {
    const axisMatch = fullText.match(
      /(Rs\.?|INR|₹)\s*([\d,]+(?:\.\d{1,2})?)\s+(?:was\s+|has been\s+)?(spent|debited|credited)\s+(?:on|from|to)\s+(?:your\s+)?Axis Bank[\s\S]*?(?:at|to|from)\s+([^\n.]+?)(?:\s+on\s+|\.|$)/i
    );
    if (axisMatch) {
      const amount = parseAmount(axisMatch[2]);
      if (amount) {
        const type: TransactionType = axisMatch[3].toLowerCase() === 'credited' ? 'CREDIT' : 'DEBIT';
        const merchant = cleanMerchantName(axisMatch[4]);
        return finalizeParsedTransaction(
          {
            amount,
            currency: parseCurrency(axisMatch[1]),
            transaction_type: type,
            merchant,
            category: inferCategory(merchant, type, fullText, bankName),
            payment_mode: detectPaymentMode(body, input.subject),
            bank_name: 'Axis Bank',
            transaction_date: txDate,
            raw_email_snippet: snippet,
            parser_source: `local:axis:${EMAIL_PARSER_VERSION}`,
          },
          input,
          fullText
        );
      }
    }
  }

  // 5. Kotak Mahindra Bank
  if (bankName === 'Kotak Mahindra Bank') {
    const kotakMatch = fullText.match(
      /(Sent|Received|Debited|Credited)\s+(Rs\.?|INR|₹)\s*([\d,]+(?:\.\d{1,2})?)\s+(?:from|in)\s+(?:your\s+)?Kotak[\s\S]*?(?:to|from)\s+([^\n.]+?)(?:\s+on\s+|\s+via\s+|\.|$)/i
    );
    if (kotakMatch) {
      const amount = parseAmount(kotakMatch[3]);
      if (amount) {
        const verb = kotakMatch[1].toLowerCase();
        const type: TransactionType = verb === 'received' || verb === 'credited' ? 'CREDIT' : 'DEBIT';
        const merchant = cleanMerchantName(kotakMatch[4]);
        return finalizeParsedTransaction(
          {
            amount,
            currency: parseCurrency(kotakMatch[2]),
            transaction_type: type,
            merchant,
            category: inferCategory(merchant, type, fullText, bankName),
            payment_mode: detectPaymentMode(body, input.subject),
            bank_name: 'Kotak Mahindra Bank',
            transaction_date: txDate,
            raw_email_snippet: snippet,
            parser_source: `local:kotak:${EMAIL_PARSER_VERSION}`,
          },
          input,
          fullText
        );
      }
    }
  }

  return null;
}

function extractAmountAndCurrency(fullText: string): { amount: number; currency: string } | null {
  const sanitized = fullText
    .replace(
      /(?:Rs\.?|INR|₹|USD|\$|EUR|€|GBP|£)\s*[\d,]+(?:\.\d{1,2})?\s+saved\b/gi,
      ' savings_ignored '
    )
    .replace(
      /\b(?:saved|save\s+(?:up\s+to)?|promotional\s+savings|discount(?:\s+of)?)\s*[:-]?\s*(?:Rs\.?|INR|₹|USD|\$|EUR|€|gbp|£)\s*[\d,]+(?:\.\d{1,2})?/gi,
      ' savings_ignored '
    );

  // Match currency prefix: "Rs. 450.00", "INR 1,200", "₹500", "$24.99"
  const prefixMatch = sanitized.match(
    /(Rs\.?|INR|₹|USD|\$|EUR|€|GBP|£)\s*([\d,]+(?:\.\d{1,2})?)/i
  );
  if (prefixMatch) {
    const amount = parseAmount(prefixMatch[2]);
    if (amount) {
      return { amount, currency: parseCurrency(prefixMatch[1]) };
    }
  }

  // Match currency suffix: "450.00 INR", "1,200 Rs"
  const suffixMatch = sanitized.match(
    /([\d,]+(?:\.\d{1,2})?)\s*(INR|Rs\.?|USD|EUR|GBP)\b/i
  );
  if (suffixMatch) {
    const amount = parseAmount(suffixMatch[1]);
    if (amount) {
      return { amount, currency: parseCurrency(suffixMatch[2]) };
    }
  }

  return null;
}

function tryGenericBankOrCard(input: InboundEmailInput, body: string): EmailClassification {
  const fullText = `${input.subject}\n${body}`;
  const normalized = stripNonDirectionalCreditTerms(fullText);
  const amtData = extractAmountAndCurrency(fullText);

  const executedEvidence = hasExecutedTransactionEvidence(input.subject, normalized);
  const strictNetworkTxnMatch =
    /\b(?:upi|imps|neft|rtgs)\s+(?:txn|transaction|payment|transfer)\s+(?:of|for)\s*(?:Rs\.?|INR|₹|USD|\$|EUR|€|GBP|£)\s*[\d,]+/i.test(
      fullText
    );

  if (!amtData || (!executedEvidence && !strictNetworkTxnMatch)) {
    return {
      kind: 'non_transaction',
      reason: 'No executed financial transaction pattern detected',
      parser_source: `local:generic:${EMAIL_PARSER_VERSION}`,
    };
  }

  const paymentMode = detectPaymentMode(body, input.subject);
  const type = classifyTransactionDirection(input.subject, body, paymentMode);

  const sanitizedForMerchant = stripBoilerplateFooters(fullText);
  const merchantMatch =
    sanitizedForMerchant.match(
      /(?:\bVPA\b|\bInfo[:\s]+UPI\/[^\n/]*\/)\s*([A-Za-z0-9@._&\-\s]{2,55})(?:\.|today|yesterday|on\s+\d|\n|$)/i
    ) ||
    sanitizedForMerchant.match(
      /(?:\bat\b|\bto\b|\btowards\b|\bmerchant\b|\bpayee\b|\bpaid to\b|\btrf to\b)\s+([A-Za-z0-9@._&\-\s]{2,55})(?:\.|today|yesterday|on\s+\d|\n|$)/i
    ) ||
    sanitizedForMerchant.match(
      /(?:\bfrom\b)\s+([A-Za-z0-9@._&\-\s]{2,55})(?:\.|today|yesterday|via|on\s+\d|\n|$)/i
    );

  const bankName = detectBankName(input.from, input.subject, body);
  const fallbackMerchant =
    bankName !== 'Bank Alert' ? `${bankName} Transaction` : 'Bank Transaction';
  const rawMerchant = cleanMerchantName(merchantMatch?.[1] || fallbackMerchant);
  const merchant = isBoilerplateMerchant(rawMerchant) ? fallbackMerchant : rawMerchant;

  return {
    kind: 'transaction',
    transaction: finalizeParsedTransaction(
      {
        amount: amtData.amount,
        currency: amtData.currency,
        transaction_type: type,
        merchant,
        category: inferCategory(merchant, type, fullText, bankName),
        payment_mode: paymentMode,
        bank_name: bankName,
        transaction_date: input.receivedAt || new Date().toISOString(),
        raw_email_snippet: body.replace(/\s+/g, ' ').trim().slice(0, RAW_EMAIL_SNIPPET_LIMIT),
        parser_source: `local:generic:${EMAIL_PARSER_VERSION}`,
      },
      input,
      fullText
    ),
  };
}

function classifyBodyCandidate(input: InboundEmailInput, body: string): EmailClassification {
  if (!body.trim()) {
    return {
      kind: 'non_transaction',
      reason: 'Empty email body',
      parser_source: `local:empty:${EMAIL_PARSER_VERSION}`,
    };
  }

  if (isLikelyPromotional(input.subject, body)) {
    return {
      kind: 'non_transaction',
      reason: 'Filtered promotional, OTP, or non-transaction notification',
      parser_source: `local:promo-guard:${EMAIL_PARSER_VERSION}`,
    };
  }

  if (isMerchantOrderSummaryEmail(input.subject, body)) {
    return {
      kind: 'non_transaction',
      reason: 'Filtered itemized merchant order summary (duplicates bank/UPI alert)',
      parser_source: `local:order-summary-guard:${EMAIL_PARSER_VERSION}`,
    };
  }

  const bankParsed = tryIndianBankRegex(input, body);
  if (bankParsed) {
    return { kind: 'transaction', transaction: bankParsed };
  }

  return tryGenericBankOrCard(input, body);
}

export function parseEmailLocally(input: InboundEmailInput): EmailClassification {
  const plainText = input.text ? cleanInvisibleEmailChars(input.text).trim() : '';
  const htmlText = input.html ? stripHtmlToText(input.html) : '';
  const snippetText = input.snippet ? cleanInvisibleEmailChars(input.snippet).trim() : '';

  const candidates: string[] = [];
  if (plainText) candidates.push(plainText);
  if (htmlText && htmlText !== plainText) candidates.push(htmlText);
  if (plainText && htmlText && htmlText !== plainText) {
    candidates.push(`${plainText}\n${htmlText}`);
  }
  if (snippetText && !candidates.includes(snippetText)) {
    candidates.push(snippetText);
  }

  let lastResult: EmailClassification = {
    kind: 'non_transaction',
    reason: 'Empty email body',
    parser_source: `local:empty:${EMAIL_PARSER_VERSION}`,
  };

  for (const candidate of candidates) {
    const result = classifyBodyCandidate(input, candidate);
    if (result.kind === 'transaction') {
      return result;
    }
    lastResult = result;
  }

  return lastResult;
}

export function isOutdatedPromotionalFalsePositive(tx: Transaction): boolean {
  if (!tx.parser_source || tx.parser_source === 'manual' || tx.parser_source === 'backup-import') {
    return false;
  }
  if (tx.parser_source.endsWith(`:${EMAIL_PARSER_VERSION}`)) {
    return false;
  }
  if (tx.category === 'Credit Card Payment') {
    return false;
  }
  const snippet = cleanInvisibleEmailChars(tx.raw_email_snippet || '');
  const combined = `${tx.merchant}\n${snippet}\n${tx.notes || ''}`;
  if (
    (isPromotionalMerchantLabel(tx.merchant || '') ||
      isServiceOrPolicyNotice('', combined) ||
      isMerchantOrderSummaryEmail('', combined)) &&
    !hasExecutedTransactionEvidence('', snippet)
  ) {
    return true;
  }
  if (isCreditCardBillPaymentText(combined, '', tx.merchant, tx.bank_name)) {
    return false;
  }
  return isLikelyPromotional('', combined);
}

function upgradeParserSourceTag(source: string): string {
  const stripped = source.replace(/:v\d+$/i, '');
  return `${stripped}:${EMAIL_PARSER_VERSION}`.slice(0, 64);
}

/**
 * Re-evaluates previously parsed email transactions created with older parser versions
 * (e.g., v1/v2/v3) so misclassified Credit Card spends ("Credit Card" matched as CREDIT),
 * Credit Card bill payments/reminders, and boilerplate footers ("send a confirmation message")
 * are repaired cleanly.
 */
export function reconcileOutdatedEmailTransaction(tx: Transaction): Transaction | null {
  if (!tx.parser_source || tx.parser_source === 'manual' || tx.parser_source === 'backup-import') {
    return null;
  }
  if (tx.parser_source.endsWith(`:${EMAIL_PARSER_VERSION}`)) {
    return null;
  }

  const snippet = tx.raw_email_snippet || '';
  const combinedText = `${tx.merchant}\n${snippet}\n${tx.notes || ''}`;
  let nextMerchant = tx.merchant;
  let nextType = tx.transaction_type;
  let nextCategory = tx.category;
  let nextExcluded = Boolean(tx.exclude_from_totals);
  let changed = false;

  if (
    tx.category === 'Credit Card Payment' ||
    isCreditCardBillPaymentText(combinedText, '', tx.merchant, tx.bank_name)
  ) {
    if (tx.category !== 'Credit Card Payment') {
      nextCategory = 'Credit Card Payment';
      changed = true;
    }
    if (!nextExcluded) {
      nextExcluded = true;
      changed = true;
    }
    if (isBoilerplateMerchant(nextMerchant)) {
      nextMerchant =
        tx.bank_name && tx.bank_name !== 'Bank Alert'
          ? `${tx.bank_name} Credit Card Bill`
          : 'Credit Card Bill Payment';
      changed = true;
    }
  } else if (
    tx.transaction_type === 'CREDIT' &&
    !hasRefundOrReversalEvidence(combinedText)
  ) {
    const direction =
      tx.payment_mode === 'Credit Card'
        ? 'DEBIT'
        : snippet
          ? classifyTransactionDirection('', snippet, tx.payment_mode)
          : tx.transaction_type;

    if (direction === 'DEBIT') {
      nextType = 'DEBIT';
      nextCategory = inferCategory(nextMerchant, 'DEBIT', combinedText, tx.bank_name);
      changed = true;
    }
  } else if (nextType === 'DEBIT') {
    const reinferred = inferCategory(nextMerchant, 'DEBIT', combinedText, tx.bank_name);
    if (reinferred !== tx.category) {
      nextCategory = reinferred;
      changed = true;
    }
  }

  if (isBoilerplateMerchant(nextMerchant)) {
    nextMerchant =
      tx.bank_name && tx.bank_name !== 'Bank Alert'
        ? `${tx.bank_name} ${tx.payment_mode}`
        : `${tx.payment_mode} Transaction`;
    changed = true;
  }

  const detectedInstrument =
    tx.payment_instrument || extractInstrumentIdentifierFromText(combinedText, tx.payment_mode);
  const nextInstrument = detectedInstrument || tx.payment_instrument || null;
  if (nextInstrument && nextInstrument !== (tx.payment_instrument ?? null)) {
    changed = true;
  }

  const upgradedSource = upgradeParserSourceTag(tx.parser_source);
  if (!changed && upgradedSource === tx.parser_source) {
    return null;
  }

  return {
    ...tx,
    merchant: nextMerchant,
    transaction_type: nextType,
    category: nextCategory,
    payment_instrument: nextInstrument,
    exclude_from_totals: nextExcluded,
    parser_source: upgradedSource,
    updated_at: new Date().toISOString(),
  };
}

/**
 * Matches bank/UPI debit transactions against corresponding Credit Card bill payment
 * or CRED payment confirmations of the same amount within ±4 days so the debit leg
 * of a credit card bill payment is never double-counted as monthly spend.
 */
export function reconcileLedgerBillPayments(transactions: Transaction[]): Transaction[] {
  const billEntries = transactions.filter(
    (tx) =>
      tx.category === 'Credit Card Payment' ||
      tx.exclude_from_totals === true ||
      tx.bank_name === 'CRED' ||
      isCreditCardBillPaymentText(
        `${tx.merchant}\n${tx.raw_email_snippet || ''}\n${tx.notes || ''}`,
        '',
        tx.merchant,
        tx.bank_name
      )
  );

  if (billEntries.length === 0) return [];

  const updated: Transaction[] = [];
  const FOUR_DAYS_MS = 4 * 24 * 60 * 60 * 1000;

  for (const tx of transactions) {
    if (
      tx.exclude_from_totals ||
      tx.category === 'Credit Card Payment' ||
      tx.transaction_type !== 'DEBIT' ||
      tx.payment_mode === 'Credit Card' ||
      tx.parser_source === 'manual'
    ) {
      continue;
    }

    const txTime = Date.parse(tx.transaction_date);
    if (!Number.isFinite(txTime)) continue;

    const matchingBill = billEntries.find((bill) => {
      if (bill.id === tx.id) return false;
      if (Math.abs(bill.amount - tx.amount) > 1) return false;
      const billTime = Date.parse(bill.transaction_date);
      if (!Number.isFinite(billTime)) return false;
      return Math.abs(billTime - txTime) <= FOUR_DAYS_MS;
    });

    if (matchingBill) {
      const cleanLabel =
        isBoilerplateMerchant(tx.merchant) ||
        tx.merchant.endsWith(' Transaction') ||
        tx.merchant.endsWith(' UPI')
          ? tx.bank_name !== 'Bank Alert'
            ? `${tx.bank_name} Credit Card Bill (UPI)`
            : 'Credit Card Bill Payment'
          : tx.merchant;

      updated.push({
        ...tx,
        merchant: cleanLabel,
        category: 'Credit Card Payment',
        exclude_from_totals: true,
        parser_source: upgradeParserSourceTag(tx.parser_source),
        updated_at: new Date().toISOString(),
      });
    }
  }

  return updated;
}

const GENERIC_MERCHANT_TOKENS = new Set([
  'bank',
  'alert',
  'transaction',
  'transfer',
  'upi',
  'credit',
  'debit',
  'card',
  'netbanking',
  'other',
  'unknown',
  'merchant',
  'payment',
  'hdfc',
  'icici',
  'sbi',
  'axis',
  'kotak',
  'idfc',
  'yes',
  'indusind',
  'paytm',
  'phonepe',
  'google',
  'pay',
  'amazon',
  'razorpay',
]);

const AGGREGATOR_PROVIDERS = new Set([
  'Razorpay',
  'Paytm',
  'PhonePe',
  'Google Pay',
  'Amazon Pay',
  'Bank Alert',
  'CRED',
]);

export function extractTransactionRefId(text: string): string | null {
  const cleaned = cleanInvisibleEmailChars(text || '');
  const patterns = [
    /\bUPI\s*(?:Ref(?:erence)?(?:\s*No\.?|\s*ID)?|Txn(?:\s*ID)?)?\s*[:#/-]\s*([A-Z0-9]{6,32})\b/i,
    /\b(?:Ref(?:erence)?(?:\s*No\.?|\s*ID)?|Refno|UTR|RRN|Txn\s*ID|Transaction\s*(?:ID|Ref(?:erence)?))\s*[:#/-]?\s*([A-Z0-9]{6,32})\b/i,
    /\bUPI\/([0-9]{8,24})(?:\/|\b)/i,
  ];
  for (const pattern of patterns) {
    const match = cleaned.match(pattern);
    if (match?.[1]) {
      const candidate = match[1].trim().toUpperCase();
      // Require at least 4 digits so words/dates don't collide as reference IDs
      const digitCount = (candidate.match(/\d/g) || []).length;
      if (digitCount >= 4 && !/^\d{4}$/.test(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

function normalizeSnippetForDedup(snippet: string | null | undefined): string {
  return stripBoilerplateFooters(cleanInvisibleEmailChars(snippet || ''))
    .toLowerCase()
    .replace(/\b\d{1,2}[-/][a-z0-9]{2,3}[-/]\d{2,4}\b/gi, ' ')
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?\b/gi, ' ')
    .replace(/[^a-z0-9₹]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeMerchantTokens(merchant: string): string[] {
  return merchant
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && !GENERIC_MERCHANT_TOKENS.has(tok));
}

function computeTokenJaccard(a: string, b: string): number {
  const setA = new Set(a.split(' ').filter((w) => w.length >= 2));
  const setB = new Set(b.split(' ').filter((w) => w.length >= 2));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export function areTransactionsDuplicates(
  a: Pick<
    Transaction,
    | 'id'
    | 'message_id'
    | 'amount'
    | 'currency'
    | 'transaction_type'
    | 'merchant'
    | 'bank_name'
    | 'payment_mode'
    | 'transaction_date'
    | 'raw_email_snippet'
    | 'parser_source'
  >,
  b: Pick<
    Transaction,
    | 'id'
    | 'message_id'
    | 'amount'
    | 'currency'
    | 'transaction_type'
    | 'merchant'
    | 'bank_name'
    | 'payment_mode'
    | 'transaction_date'
    | 'raw_email_snippet'
    | 'parser_source'
  >
): boolean {
  if (a.id === b.id) return false;
  if (a.parser_source === 'manual' && b.parser_source === 'manual') return false;

  if (a.message_id && b.message_id && a.message_id === b.message_id) {
    return true;
  }

  if (
    a.currency !== b.currency ||
    a.transaction_type !== b.transaction_type ||
    Math.abs(a.amount - b.amount) >= 0.01
  ) {
    return false;
  }

  const refA = extractTransactionRefId(a.raw_email_snippet || '');
  const refB = extractTransactionRefId(b.raw_email_snippet || '');
  if (refA && refB) {
    return refA === refB;
  }

  const timeA = Date.parse(a.transaction_date);
  const timeB = Date.parse(b.transaction_date);
  if (!Number.isFinite(timeA) || !Number.isFinite(timeB)) {
    return false;
  }
  const diffMs = Math.abs(timeA - timeB);

  const snipA = normalizeSnippetForDedup(a.raw_email_snippet);
  const snipB = normalizeSnippetForDedup(b.raw_email_snippet);
  if (snipA.length >= 20 && snipB.length >= 20) {
    const similarity = snipA === snipB ? 1 : computeTokenJaccard(snipA, snipB);
    if (similarity >= 0.72 && diffMs <= 7 * 24 * 60 * 60 * 1000) {
      return true;
    }
  }

  const tokensA = normalizeMerchantTokens(a.merchant);
  const tokensB = normalizeMerchantTokens(b.merchant);
  const setB = new Set(tokensB);
  const sharesMerchantToken = tokensA.some((t) => setB.has(t));
  const oneMerchantGeneric = tokensA.length === 0 || tokensB.length === 0;
  const oneIsAggregator =
    AGGREGATOR_PROVIDERS.has(a.bank_name) || AGGREGATOR_PROVIDERS.has(b.bank_name);
  const sameBank = a.bank_name === b.bank_name;

  // Dual-notification window (e.g., Bank alert + Razorpay/UPI/Merchant receipt, or duplicate alert within 30 min)
  if (diffMs <= 30 * 60 * 1000) {
    if (sharesMerchantToken || oneMerchantGeneric || (oneIsAggregator && !sameBank)) {
      return true;
    }
  }

  // Same merchant + bank within 15 minutes
  if (diffMs <= 15 * 60 * 1000 && sharesMerchantToken && sameBank) {
    return true;
  }

  return false;
}

function scoreTransactionForKeep(tx: Transaction): number {
  let score = 0;
  if (tx.parser_source === 'manual') score += 1000;
  else if (tx.parser_source === 'backup-import') score += 500;
  if (tx.id.startsWith('tx_gmail_')) score += 200;
  if (tx.parser_source.endsWith(`:${EMAIL_PARSER_VERSION}`)) score += 100;
  if (!AGGREGATOR_PROVIDERS.has(tx.bank_name)) score += 40;
  if (normalizeMerchantTokens(tx.merchant).length > 0 && !isBoilerplateMerchant(tx.merchant)) {
    score += 30;
  }
  if (extractTransactionRefId(tx.raw_email_snippet || '')) score += 20;
  if (tx.category !== 'Other') score += 10;
  return score;
}

export function deduplicateEmailTransactions(transactions: Transaction[]): {
  kept: Transaction[];
  removed: Transaction[];
} {
  const sorted = [...transactions].sort((a, b) => {
    const scoreDiff = scoreTransactionForKeep(b) - scoreTransactionForKeep(a);
    if (scoreDiff !== 0) return scoreDiff;
    const createdDiff = a.created_at.localeCompare(b.created_at);
    if (createdDiff !== 0) return createdDiff;
    return a.id.localeCompare(b.id);
  });

  const kept: Transaction[] = [];
  const removed: Transaction[] = [];

  for (const candidate of sorted) {
    const isDup = kept.some((existing) => areTransactionsDuplicates(existing, candidate));
    if (isDup && candidate.parser_source !== 'manual') {
      removed.push(candidate);
    } else {
      kept.push(candidate);
    }
  }

  return { kept, removed };
}

