import React from 'react';
import {
  ArrowLeft,
  ChevronRight,
  LogOut,
  Moon,
  Sun,
} from 'lucide-react';
import { formatCurrency } from '../lib/api';
import type {
  DashboardSummary,
  ExpenseCategory,
  PaymentMode,
  Transaction,
  TransactionType,
  UserProfile,
  WebhookLogEntry,
} from '../types';
import { BudgetTargetCard } from './BudgetTargetCard';
import { GmailSyncPanel } from './GmailSyncPanel';
import { InboundWebhookLab } from './InboundWebhookLab';
import { PWAInstallButton } from './PWAInstallButton';
import { TransactionFeed } from './TransactionFeed';

export type SettingsSection = 'budget' | 'sync' | 'ledger' | 'lab' | null;

interface SettingsViewProps {
  section: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
  onBackHome: () => void;
  user: UserProfile;
  isSandboxMode: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onSignOut: () => void;
  // Budget props
  selectedMonth: string;
  onMonthChange: (month: string) => void;
  summary: DashboardSummary | null;
  onSaveBudget: (params: {
    monthlyBudgetLimit: number | null;
    alertThresholdPct: number;
  }) => Promise<void>;
  // Gmail Sync props
  filterQuery: string;
  gmailAccessToken: string | null;
  syncLogs: WebhookLogEntry[];
  onGmailTokenChange: (token: string | null) => void;
  onGoogleAuthenticated: (idToken: string, gmailAccessToken: string) => Promise<void>;
  onUserUpdated: (user: UserProfile) => void;
  onSyncComplete: (newTransactions?: Transaction[]) => Promise<void>;
  // Full Ledger props
  transactions: Transaction[];
  loadingData: boolean;
  search: string;
  onSearchChange: (val: string) => void;
  typeFilter: TransactionType | 'ALL';
  onTypeFilterChange: (val: TransactionType | 'ALL') => void;
  modeFilter: PaymentMode | 'ALL';
  onModeFilterChange: (val: PaymentMode | 'ALL') => void;
  categoryFilter: ExpenseCategory | 'ALL';
  onCategoryFilterChange: (val: ExpenseCategory | 'ALL') => void;
  instrumentFilter: string;
  onInstrumentFilterChange: (val: string) => void;
  onSelectTransaction: (tx: Transaction) => void;
  onAddManual: () => void;
}

const SECTION_TITLES: Record<Exclude<SettingsSection, null>, string> = {
  budget: 'Monthly budget',
  sync: 'Gmail & inbox sync',
  ledger: 'Full ledger',
  lab: 'Parser & backup',
};

export const SettingsView: React.FC<SettingsViewProps> = ({
  section,
  onSectionChange,
  onBackHome,
  user,
  isSandboxMode,
  darkMode,
  onToggleDarkMode,
  onSignOut,
  selectedMonth,
  onMonthChange,
  summary,
  onSaveBudget,
  filterQuery,
  gmailAccessToken,
  syncLogs,
  onGmailTokenChange,
  onGoogleAuthenticated,
  onUserUpdated,
  onSyncComplete,
  transactions,
  loadingData,
  search,
  onSearchChange,
  typeFilter,
  onTypeFilterChange,
  modeFilter,
  onModeFilterChange,
  categoryFilter,
  onCategoryFilterChange,
  instrumentFilter,
  onInstrumentFilterChange,
  onSelectTransaction,
  onAddManual,
}) => {
  const isGmailConnected = Boolean(gmailAccessToken) && !isSandboxMode;
  const budgetSummaryText =
    user.monthly_budget_limit && user.monthly_budget_limit > 0
      ? `Target: ${formatCurrency(user.monthly_budget_limit)}`
      : 'Set target spend for the month';

  const gmailSummaryText = isSandboxMode
    ? 'Sandbox mode · Connect Google for live inbox sync'
    : isGmailConnected
      ? 'Gmail read-only token active in memory'
      : user.last_synced_at
        ? `Last synced ${new Date(user.last_synced_at).toLocaleDateString('en-IN')}`
        : 'Connect Gmail to scan bank alerts';

  const handleBack = () => {
    if (section !== null) {
      onSectionChange(null);
    } else {
      onBackHome();
    }
  };

  return (
    <div className="bg-txn-gradient flex min-h-screen flex-col text-[#1A1A2E] dark:text-[#F5F5EE]">
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col pt-3">
        {/* Top Bar */}
        <header className="flex items-center justify-between gap-2 px-4 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={handleBack}
              aria-label={section ? 'Back to Settings' : 'Back to Home'}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10"
            >
              <ArrowLeft className="h-6 w-6" />
            </button>
            <h1 className="truncate text-[26px] sm:text-[28px] font-bold leading-tight">
              {section ? SECTION_TITLES[section] : 'Settings'}
            </h1>
          </div>

          <button
            type="button"
            onClick={onBackHome}
            className="shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-semibold text-[#1A1A2E] hover:bg-black/5 dark:text-[#F5F5EE] dark:hover:bg-white/10"
          >
            Home
          </button>
        </header>

        {/* Content Sheet */}
        <div className="txn-sheet mt-2 flex flex-1 flex-col bg-white px-4 pt-5 pb-12 sm:px-6 md:mx-5 md:mb-6 md:rounded-[28px] dark:bg-[#1E2430]">
          {section === null && (
            <div className="mx-auto w-full max-w-2xl space-y-3">
              <p className="px-1 text-[13px] text-[#888888] dark:text-[#A8A8A0]">
                Local-first in your browser · Synced to your private Firestore
              </p>

              <div className="divide-y divide-[#D8D8CE] overflow-hidden rounded-[20px] border border-[#D8D8CE] bg-[#F5F5EE]/50 dark:divide-[#2A2F3A] dark:border-[#2A2F3A] dark:bg-[#14171F]/60">
                <SettingsRow
                  title="Monthly budget"
                  subtitle={budgetSummaryText}
                  onClick={() => onSectionChange('budget')}
                />
                <SettingsRow
                  title="Gmail & inbox sync"
                  subtitle={gmailSummaryText}
                  onClick={() => onSectionChange('sync')}
                />
                <SettingsRow
                  title="Full ledger & CSV export"
                  subtitle={`${transactions.length} transactions in current view · Search & filters`}
                  onClick={() => onSectionChange('ledger')}
                />
                <SettingsRow
                  title="Parser lab & JSON backup"
                  subtitle="Test local email rules, export or restore device backup"
                  onClick={() => onSectionChange('lab')}
                />
              </div>

              {/* Appearance & App Controls */}
              <div className="divide-y divide-[#D8D8CE] overflow-hidden rounded-[20px] border border-[#D8D8CE] bg-[#F5F5EE]/50 dark:divide-[#2A2F3A] dark:border-[#2A2F3A] dark:bg-[#14171F]/60">
                <button
                  type="button"
                  onClick={onToggleDarkMode}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.03]"
                >
                  <div>
                    <div className="text-[15px] font-semibold">Appearance</div>
                    <div className="text-[12px] text-[#888888] dark:text-[#A8A8A0]">
                      {darkMode ? 'Dark theme active' : 'Light theme active'}
                    </div>
                  </div>
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#1A1A2E] shadow-xs dark:bg-[#1E2430] dark:text-[#F5F5EE]">
                    {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                  </span>
                </button>

                <div className="px-5 py-3.5 empty:hidden">
                  <PWAInstallButton />
                </div>
              </div>

              {/* Account & Sign Out */}
              <div className="rounded-[20px] border border-[#D8D8CE] bg-[#F5F5EE]/50 p-5 dark:border-[#2A2F3A] dark:bg-[#14171F]/60">
                <div className="text-[12px] font-semibold uppercase tracking-wider text-[#888888] dark:text-[#A8A8A0]">
                  Signed-in account
                </div>
                <div className="mt-1 truncate text-[15px] font-bold">
                  {user.display_name && user.display_name !== 'On-Device Sandbox'
                    ? user.display_name
                    : 'User'}
                </div>
                <div className="truncate text-[13px] text-[#888888] dark:text-[#A8A8A0]">
                  {user.email}
                </div>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="mt-3 inline-flex items-center gap-2 rounded-full border border-[#D8D8CE] bg-white px-4 py-2 text-[13px] font-semibold text-red-600 transition-colors hover:bg-red-50 dark:border-[#2A2F3A] dark:bg-[#1E2430] dark:text-red-400 dark:hover:bg-red-950/30"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          )}

          {section === 'budget' && (
            <div className="mx-auto w-full max-w-2xl">
              <BudgetTargetCard
                user={user}
                selectedMonth={selectedMonth}
                budgetMonthKey={
                  /^\d{4}-\d{2}$/.test(selectedMonth)
                    ? selectedMonth
                    : `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`
                }
                budgetSummary={summary}
                onSaveBudget={onSaveBudget}
              />
            </div>
          )}

          {section === 'sync' && (
            <GmailSyncPanel
              user={user}
              isSandboxMode={isSandboxMode}
              filterQuery={filterQuery}
              gmailAccessToken={gmailAccessToken}
              syncLogs={syncLogs}
              onGmailTokenChange={onGmailTokenChange}
              onGoogleAuthenticated={onGoogleAuthenticated}
              onUserUpdated={onUserUpdated}
              onSyncComplete={onSyncComplete}
              onOpenTransactions={() => onSectionChange('ledger')}
            />
          )}

          {section === 'ledger' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onMonthChange(
                        selectedMonth === 'ALL'
                          ? `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`
                          : 'ALL'
                      )
                    }
                    className={`min-h-[38px] rounded-full px-3.5 text-[12px] font-semibold transition-colors ${
                      selectedMonth === 'ALL'
                        ? 'bg-[#1A2332] text-[#F5F5EE] dark:bg-[#C8E63C] dark:text-[#1A2332]'
                        : 'border border-[#D8D8CE] bg-[#F5F5EE] text-[#1A1A2E] dark:border-[#2A2F3A] dark:bg-[#14171F] dark:text-[#F5F5EE]'
                    }`}
                  >
                    All Months
                  </button>
                  <input
                    type="month"
                    value={selectedMonth === 'ALL' ? '' : selectedMonth}
                    onChange={(e) => {
                      if (e.target.value) onMonthChange(e.target.value);
                    }}
                    aria-label="Filter ledger by month"
                    className="min-h-[38px] rounded-[12px] border border-[#D8D8CE] bg-[#F5F5EE] px-3 text-[12px] font-medium text-[#1A1A2E] focus:border-[#1A2332] focus:outline-none dark:border-[#2A2F3A] dark:bg-[#14171F] dark:text-[#F5F5EE]"
                  />
                </div>
                <button
                  type="button"
                  onClick={onAddManual}
                  className="min-h-[38px] rounded-full bg-[#1A2332] px-4 text-[12px] font-semibold text-[#F5F5EE] hover:opacity-90 dark:bg-[#2EC4B6] dark:text-[#1A2332]"
                >
                  + Add Entry
                </button>
              </div>

              <TransactionFeed
                transactions={transactions}
                loading={loadingData}
                search={search}
                onSearchChange={onSearchChange}
                typeFilter={typeFilter}
                onTypeFilterChange={onTypeFilterChange}
                modeFilter={modeFilter}
                onModeFilterChange={onModeFilterChange}
                categoryFilter={categoryFilter}
                onCategoryFilterChange={onCategoryFilterChange}
                instrumentFilter={instrumentFilter}
                onInstrumentFilterChange={onInstrumentFilterChange}
                instrumentOptions={summary?.instrumentBreakdown ?? []}
                onSelectTransaction={onSelectTransaction}
                onAddManual={onAddManual}
              />
            </div>
          )}

          {section === 'lab' && (
            <InboundWebhookLab
              user={user}
              logs={syncLogs}
              onWebhookProcessed={onSyncComplete}
              onOpenTransactions={() => onSectionChange('ledger')}
            />
          )}
        </div>
      </div>
    </div>
  );
};

interface SettingsRowProps {
  title: string;
  subtitle: string;
  onClick: () => void;
}

const SettingsRow: React.FC<SettingsRowProps> = ({ title, subtitle, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.03]"
  >
    <div className="min-w-0">
      <div className="text-[15px] font-semibold">{title}</div>
      <div className="truncate text-[12px] text-[#888888] dark:text-[#A8A8A0]">
        {subtitle}
      </div>
    </div>
    <ChevronRight className="h-4 w-4 shrink-0 text-[#888888] dark:text-[#A8A8A0]" />
  </button>
);
