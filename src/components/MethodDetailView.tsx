import React, { useMemo } from 'react';
import { ArrowLeft } from 'lucide-react';
import { motion } from 'motion/react';
import { formatCurrency } from '../lib/api';
import { resolveTransactionInstrument } from '../lib/paymentInstrument';
import { formatMonthYearLabel, getMethodVisual } from '../lib/txnTheme';
import type { PaymentInstrumentSummary, Transaction } from '../types';
import { TransactionRow } from './TransactionRow';

interface MethodDetailViewProps {
  instrument: PaymentInstrumentSummary;
  month: string;
  transactions: Transaction[];
  onBack: () => void;
  onOpenTransaction: (tx: Transaction) => void;
}

export const MethodDetailView: React.FC<MethodDetailViewProps> = ({
  instrument,
  month,
  transactions,
  onBack,
  onOpenTransaction,
}) => {
  const visual = getMethodVisual(instrument.paymentMode);

  const methodTransactions = useMemo(
    () =>
      transactions.filter(
        (tx) => resolveTransactionInstrument(tx).instrumentKey === instrument.instrumentKey
      ),
    [transactions, instrument.instrumentKey]
  );

  const subtitle = [instrument.bankName, instrument.accountMask].filter(Boolean).join(' ');

  return (
    <motion.div
      layoutId={`method-card-${instrument.instrumentKey}`}
      style={{ backgroundColor: visual.bg, color: visual.fg }}
      className="flex min-h-screen flex-col"
    >
      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col pt-3">
        {/* Top Bar */}
        <header className="flex items-center gap-2 px-3 py-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            style={{ color: visual.fg }}
            className="flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-black/10"
          >
            <ArrowLeft className="h-6 w-6" />
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-[24px] font-bold leading-tight">{visual.label}</h1>
            <p className="truncate text-[13px] font-medium" style={{ opacity: 0.85 }}>
              {subtitle || 'Unidentified'} · {formatMonthYearLabel(month, 'long')}
            </p>
          </div>
        </header>

        {/* Month Summary */}
        <div className="px-6 py-3">
          <div className="font-tabular text-[34px] font-bold leading-tight">
            {formatCurrency(instrument.amount)}
          </div>
          <div className="mt-0.5 text-[13px]" style={{ opacity: 0.75 }}>
            {instrument.count} debit{instrument.count === 1 ? '' : 's'} this month
            {instrument.creditAmount > 0
              ? ` · +${formatCurrency(instrument.creditAmount)} credited`
              : ''}
          </div>
        </div>

        {/* White Sheet */}
        <div className="txn-sheet mt-3 flex flex-1 flex-col bg-white px-5 pt-3 pb-10 text-[#1A1A2E] md:mx-5 md:mb-6 md:rounded-[28px] dark:bg-[#1E2430] dark:text-[#F5F5EE]">
          {methodTransactions.length === 0 ? (
            <p className="p-4 text-[14px] text-[#888888] dark:text-[#A8A8A0]">
              No spends for this payment method this month.
            </p>
          ) : (
            <div className="divide-y divide-[#D8D8CE] dark:divide-[#2A2F3A]">
              {methodTransactions.map((tx) => (
                <TransactionRow
                  key={tx.id}
                  transaction={tx}
                  onClick={() => onOpenTransaction(tx)}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
};
