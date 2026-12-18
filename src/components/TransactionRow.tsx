import React from 'react';
import { formatCurrency } from '../lib/api';
import { formatCompactDateTime, getMethodVisual } from '../lib/txnTheme';
import type { Transaction } from '../types';

interface TransactionRowProps {
  transaction: Transaction;
  onClick: () => void;
}

export const TransactionRow: React.FC<TransactionRowProps> = ({ transaction, onClick }) => {
  const visual = getMethodVisual(transaction.payment_mode);
  const isCredit = transaction.transaction_type === 'CREDIT';
  const isExcluded = Boolean(
    transaction.exclude_from_totals || transaction.category === 'Credit Card Payment'
  );

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 py-3 text-left transition-colors hover:bg-black/[0.025] dark:hover:bg-white/[0.03] rounded-[12px] px-1 -mx-1"
    >
      <div
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] text-[18px] font-bold"
        style={{ backgroundColor: visual.bg, color: visual.fg }}
      >
        {visual.letter}
      </div>

      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-semibold text-[#1A1A2E] dark:text-[#F5F5EE]">
          {transaction.merchant || `${visual.label} spend`}
        </div>
        <div className="truncate text-[12px] text-[#888888] dark:text-[#A8A8A0]">
          {transaction.category} · {formatCompactDateTime(transaction.transaction_date)}
          {isExcluded ? ' · Excluded' : ''}
        </div>
      </div>

      <div
        className={`shrink-0 text-right font-tabular text-[15px] font-bold ${
          isExcluded
            ? 'text-[#888888] dark:text-[#A8A8A0]'
            : isCredit
              ? 'text-[#2E7D32] dark:text-[#6EB894]'
              : 'text-[#1A1A2E] dark:text-[#F5F5EE]'
        }`}
      >
        {isCredit ? '+' : ''}
        {formatCurrency(transaction.amount, transaction.currency)}
      </div>
    </button>
  );
};
