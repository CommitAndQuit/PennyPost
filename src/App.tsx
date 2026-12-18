import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard,
  ListOrdered,
  LogOut,
  MailCheck,
  Moon,
  Plus,
  Shield,
  Sun,
  Webhook,
} from 'lucide-react';
import { DashboardOverview } from './components/DashboardOverview';
import { GmailSyncPanel } from './components/GmailSyncPanel';
import { InboundWebhookLab } from './components/InboundWebhookLab';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { TransactionFeed } from './components/TransactionFeed';
import { TransactionModal } from './components/TransactionModal';
import {
  ensureGoogleUserProfile,
  fetchMonthlySummary,
  fetchTransactions,
  fetchWebhookLogs,
  formatCurrency,
  getActiveDeviceUser,
  setActiveDeviceUser,
  syncGmailInbox,
  updateMonthlyBudgetSettings,
} from './lib/api';
import { evaluateMonthlyBudget } from './lib/budget';
import {
  clearCachedGmailAccessToken,
  initFirebaseAuth,
  signInWithGoogleForGmailSync,
  signOutFirebase,
} from './lib/firebaseAuth';
import {
  getDailySyncLookback,
  getLocalDateKey,
  isDailySyncDue,
  msUntilNextDailySyncCheck,
} from './lib/syncSchedule';
import type {
  DashboardSummary,
  ExpenseCategory,
  PaymentMode,
  Transaction,
  TransactionType,
  UserProfile,
  WebhookLogEntry,
} from './types';

type NavTab = 'overview' | 'transactions' | 'sync' | 'lab';

function getCurrentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [darkMode, setDarkMode] = useState(false);

  const [authReady, setAuthReady] = useState(false);
  const [isSandboxMode, setIsSandboxMode] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [filterQuery, setFilterQuery] = useState(
    '(debited OR spent OR credited OR paid OR sent OR "UPI" OR "transaction alert" OR "credit card" OR "debit card" OR "bank alert")'
  );
  const [gmailAccessToken, setGmailAccessToken] = useState<string | null>(null);

  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthKey);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [currentMonthSummary, setCurrentMonthSummary] = useState<DashboardSummary | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [webhookLogs, setWebhookLogs] = useState<WebhookLogEntry[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [quickSyncing, setQuickSyncing] = useState(false);

  // Ledger filters
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<TransactionType | 'ALL'>('ALL');
  const [modeFilter, setModeFilter] = useState<PaymentMode | 'ALL'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<ExpenseCategory | 'ALL'>('ALL');

  // Modals & toast
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'info' | 'warning' | 'alert' } | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const autoSyncInFlightRef = useRef(false);
  const autoSyncAttemptedDateRef = useRef<string | null>(null);

  const showToast = useCallback(
    (msg: string, tone: 'info' | 'warning' | 'alert' = 'info') => {
      setToast({ message: msg, tone });
      setTimeout(() => {
        setToast((prev) => (prev?.message === msg ? null : prev));
      }, 4500);
    },
    []
  );

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const loadWorkspaceData = useCallback(async (overrideMonth?: string) => {
    if (!getActiveDeviceUser()) return null;
    const monthToLoad = overrideMonth ?? selectedMonth;
    const currentMonthKey = getCurrentMonthKey();
    setLoadingData(true);
    try {
      const [summaryRes, txRes, logsRes, currMonthRes] = await Promise.all([
        fetchMonthlySummary(monthToLoad),
        fetchTransactions({
          month: monthToLoad,
          type: typeFilter,
          paymentMode: modeFilter,
          category: categoryFilter,
          search,
        }),
        fetchWebhookLogs(),
        monthToLoad === 'ALL' ? fetchMonthlySummary(currentMonthKey) : Promise.resolve(null),
      ]);
      setSummary(summaryRes);
      setCurrentMonthSummary(monthToLoad === 'ALL' ? currMonthRes : summaryRes);
      setTransactions(txRes);
      setWebhookLogs(logsRes);
      return monthToLoad === 'ALL' ? currMonthRes : summaryRes;
    } finally {
      setLoadingData(false);
    }
  }, [selectedMonth, typeFilter, modeFilter, categoryFilter, search]);

  useEffect(() => {
    const unsubscribe = initFirebaseAuth(
      async (fbUser, _idToken, existingGmailToken) => {
        setIsSandboxMode(false);
        if (existingGmailToken) {
          setGmailAccessToken(existingGmailToken);
        }
        try {
          const { user: profile, filterQuery: fq } = await ensureGoogleUserProfile({
            uid: fbUser.uid,
            email: fbUser.email || 'user@gmail.com',
            displayName: fbUser.displayName,
          });
          setUser(profile);
          setFilterQuery(fq);
        } finally {
          setAuthReady(true);
        }
      },
      () => {
        if (getActiveDeviceUser()?.id !== 'sandbox_device_user') {
          setActiveDeviceUser(null);
          setUser(null);
          setGmailAccessToken(null);
        }
        setAuthReady(true);
      }
    );
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (user) {
      void loadWorkspaceData();
    }
  }, [user?.id, loadWorkspaceData]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      const { user: fbUser, gmailAccessToken: token } = await signInWithGoogleForGmailSync();
      setIsSandboxMode(false);
      setGmailAccessToken(token);
      const { user: profile, filterQuery: fq, hydratedFromCloudCount } =
        await ensureGoogleUserProfile({
          uid: fbUser.uid,
          email: fbUser.email || 'user@gmail.com',
          displayName: fbUser.displayName,
        });
      setUser(profile);
      setFilterQuery(fq);
      if (hydratedFromCloudCount === 0 && !profile.last_synced_at) {
        setActiveTab('sync');
      } else {
        setActiveTab('overview');
      }
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleGoogleAuthenticatedFromSync = async (
    _idToken: string,
    newGmailAccessToken: string
  ) => {
    const { auth } = await import('./lib/firebaseAuth');
    const fbUser = auth.currentUser;
    if (!fbUser) return;
    setIsSandboxMode(false);
    setGmailAccessToken(newGmailAccessToken);
    const { user: profile, filterQuery: fq } = await ensureGoogleUserProfile({
      uid: fbUser.uid,
      email: fbUser.email || 'user@gmail.com',
      displayName: fbUser.displayName,
    });
    setUser(profile);
    setFilterQuery(fq);
  };

  const notifyIfBudgetCrossed = useCallback(
    (activeSummary: DashboardSummary | null, profile: UserProfile | null) => {
      if (!activeSummary || !profile?.monthly_budget_limit) return;
      const evaluation = evaluateMonthlyBudget({
        spent: activeSummary.totalDebit,
        target: profile.monthly_budget_limit,
        alertThresholdPct: profile.budget_alert_threshold_pct,
        monthKey: activeSummary.month,
      });
      if (evaluation.status === 'exceeded') {
        showToast(
          `Budget alert: Monthly spend exceeded your ${formatCurrency(evaluation.target)} target by ${formatCurrency(evaluation.overage)}.`,
          'alert'
        );
      } else if (evaluation.status === 'approaching') {
        showToast(
          `Budget alert: Monthly spend reached ${evaluation.percentUsed}% of your ${formatCurrency(evaluation.target)} limit.`,
          'warning'
        );
      }
    },
    [showToast]
  );

  const handleSaveBudget = useCallback(
    async (params: { monthlyBudgetLimit: number | null; alertThresholdPct: number }) => {
      const updated = await updateMonthlyBudgetSettings(params);
      setUser(updated);
      const activeSummary = selectedMonth === 'ALL' ? currentMonthSummary : summary;
      if (!updated.monthly_budget_limit) {
        showToast('Monthly budget target removed.');
        return;
      }
      const evaluation = evaluateMonthlyBudget({
        spent: activeSummary?.totalDebit ?? 0,
        target: updated.monthly_budget_limit,
        alertThresholdPct: updated.budget_alert_threshold_pct,
        monthKey: activeSummary?.month ?? getCurrentMonthKey(),
      });
      if (evaluation.status === 'exceeded') {
        showToast(
          `Budget saved · Alert: spending already exceeds ${formatCurrency(evaluation.target)} by ${formatCurrency(evaluation.overage)}.`,
          'alert'
        );
      } else if (evaluation.status === 'approaching') {
        showToast(
          `Budget saved · Warning: spending is at ${evaluation.percentUsed}% of your ${formatCurrency(evaluation.target)} limit.`,
          'warning'
        );
      } else {
        showToast(
          `Monthly budget set to ${formatCurrency(evaluation.target)} (alert at ${evaluation.alertThresholdPct}%).`
        );
      }
    },
    [selectedMonth, currentMonthSummary, summary, showToast]
  );

  const revealImportedMonthsIfNeeded = useCallback(
    async (newTransactions?: Transaction[]) => {
      let nextSummary: DashboardSummary | null = null;
      if (
        selectedMonth !== 'ALL' &&
        newTransactions &&
        newTransactions.length > 0 &&
        !newTransactions.some((tx) => tx.transaction_date.startsWith(selectedMonth))
      ) {
        setSelectedMonth('ALL');
        nextSummary = await loadWorkspaceData('ALL');
      } else {
        nextSummary = await loadWorkspaceData();
      }
      if (newTransactions && newTransactions.some((tx) => tx.transaction_type === 'DEBIT')) {
        notifyIfBudgetCrossed(nextSummary, getActiveDeviceUser());
      }
    },
    [selectedMonth, loadWorkspaceData, notifyIfBudgetCrossed]
  );

  const handleQuickSyncGmail = useCallback(async () => {
    if (!gmailAccessToken) {
      setActiveTab('sync');
      return;
    }
    setQuickSyncing(true);
    try {
      const res = await syncGmailInbox(gmailAccessToken, {
        lookback: getDailySyncLookback(user?.last_synced_at),
        mode: 'financial_keywords',
        maxMessages: 100,
      });
      setUser(res.user);
      await revealImportedMonthsIfNeeded(res.newTransactions);
      showToast(
        res.addedCount > 0
          ? `Synced ${res.addedCount} new transaction${res.addedCount === 1 ? '' : 's'} to Firestore & local ledger.`
          : (res.updatedCount ?? 0) > 0 || (res.deletedCount ?? 0) > 0
            ? `Cleaned ledger (${res.updatedCount ?? 0} upgraded, ${res.deletedCount ?? 0} promotional removed).`
            : `Inbox checked (${res.duplicateCount} already synced, ${res.skippedNonTransactionCount} non-transactions skipped).`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gmail sync failed. Open Gmail Sync tab.';
      showToast(msg);
      if (msg.toLowerCase().includes('expired') || msg.toLowerCase().includes('reconnect')) {
        clearCachedGmailAccessToken();
        setGmailAccessToken(null);
      }
    } finally {
      setQuickSyncing(false);
    }
  }, [gmailAccessToken, user?.last_synced_at, revealImportedMonthsIfNeeded, showToast]);

  const handleRunDailyEmailSync = useCallback(async () => {
    if (gmailAccessToken) {
      await handleQuickSyncGmail();
      return;
    }
    setQuickSyncing(true);
    try {
      const { user: fbUser, gmailAccessToken: token } = await signInWithGoogleForGmailSync();
      setIsSandboxMode(false);
      setGmailAccessToken(token);
      const { user: profile, filterQuery: fq } = await ensureGoogleUserProfile({
        uid: fbUser.uid,
        email: fbUser.email || 'user@gmail.com',
        displayName: fbUser.displayName,
      });
      setFilterQuery(fq);
      const todayKey = getLocalDateKey();
      autoSyncAttemptedDateRef.current = todayKey;
      const res = await syncGmailInbox(token, {
        lookback: getDailySyncLookback(profile.last_synced_at),
        mode: 'financial_keywords',
        maxMessages: 100,
      });
      setUser(res.user);
      await revealImportedMonthsIfNeeded(res.newTransactions);
      showToast(
        res.addedCount > 0
          ? `Daily sync saved ${res.addedCount} new transaction${res.addedCount === 1 ? '' : 's'} to Firestore.`
          : 'Daily email check complete — no new transactions today.'
      );
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Could not complete daily email sync.');
    } finally {
      setQuickSyncing(false);
    }
  }, [gmailAccessToken, handleQuickSyncGmail, revealImportedMonthsIfNeeded, showToast]);

  // Schedule daily check when app stays open across midnight or returns to foreground
  useEffect(() => {
    if (!user || isSandboxMode) return;
    const onResume = () => {
      if (document.visibilityState === 'visible') {
        setNowTick(Date.now());
      }
    };
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('focus', onResume);

    const timer = window.setTimeout(() => {
      setNowTick(Date.now());
    }, msUntilNextDailySyncCheck());

    return () => {
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('focus', onResume);
      window.clearTimeout(timer);
    };
  }, [user?.id, user?.last_synced_at, isSandboxMode, nowTick]);

  const dailySyncDue = Boolean(
    user &&
      !isSandboxMode &&
      isDailySyncDue({
        lastSyncedAt: user.last_synced_at,
        lastDailySyncDate: user.last_daily_sync_date,
        autoDailySync: user.auto_daily_sync,
        now: new Date(nowTick),
      })
  );

  // Run automatic daily email-to-Firestore/local sync whenever a Gmail token is active and due
  useEffect(() => {
    if (!user || isSandboxMode || !gmailAccessToken || !dailySyncDue) return;
    const todayKey = getLocalDateKey(new Date(nowTick));
    if (autoSyncInFlightRef.current || autoSyncAttemptedDateRef.current === todayKey) return;

    autoSyncInFlightRef.current = true;
    autoSyncAttemptedDateRef.current = todayKey;

    void (async () => {
      setQuickSyncing(true);
      try {
        const res = await syncGmailInbox(gmailAccessToken, {
          lookback: getDailySyncLookback(user.last_synced_at, new Date(nowTick)),
          mode: 'financial_keywords',
          maxMessages: 100,
        });
        setUser(res.user);
        await revealImportedMonthsIfNeeded(res.newTransactions);
        showToast(
          res.addedCount > 0
            ? `Daily sync saved ${res.addedCount} new transaction${res.addedCount === 1 ? '' : 's'} to Firestore & local DB.`
            : 'Daily email check complete · Ledger up to date.'
        );
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.toLowerCase().includes('expired') || msg.toLowerCase().includes('reconnect')) {
          clearCachedGmailAccessToken();
          setGmailAccessToken(null);
        }
      } finally {
        autoSyncInFlightRef.current = false;
        setQuickSyncing(false);
      }
    })();
  }, [
    user,
    isSandboxMode,
    gmailAccessToken,
    dailySyncDue,
    nowTick,
    revealImportedMonthsIfNeeded,
    showToast,
  ]);

  const handleSignOut = async () => {
    clearCachedGmailAccessToken();
    setGmailAccessToken(null);
    setActiveDeviceUser(null);
    setIsSandboxMode(false);
    setUser(null);
    setSummary(null);
    setCurrentMonthSummary(null);
    setTransactions([]);
    setWebhookLogs([]);
    await signOutFirebase().catch(() => {});
  };

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="text-sm font-medium text-slate-500 dark:text-slate-400">
          Loading PennyPost...
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen flex-col justify-between bg-slate-50 dark:bg-slate-950">
        <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-8 px-6 py-5">
          <div className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
            PennyPost
          </div>
          <div className="flex items-center gap-3">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
              aria-label="Toggle color theme"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-5xl flex-1 items-center px-6 py-12">
          <div className="grid w-full grid-cols-1 items-stretch gap-10 lg:grid-cols-12">
            <div className="flex flex-col justify-center lg:col-span-7">
              <div className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                On-Device Expense Ledger · PWA
              </div>
              <h1 className="mt-3 text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl dark:text-slate-100">
                Sync every UPI &amp; card spend straight to your device.
              </h1>
              <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-600 dark:text-slate-400">
                Forward your bank and UPI alerts to a dedicated secondary Gmail account, then connect it here. PennyPost parses new emails locally, backs them up to your private Firestore database so reloads skip re-scanning your inbox, and updates daily.
              </p>
            </div>

            <div className="flex flex-col justify-center lg:col-span-5">
              <div className="rounded-xl border border-slate-200 bg-white p-7 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Connect Your Expense Gmail
                </h2>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                  Choose the Gmail account where your bank and UPI alerts are forwarded.
                </p>

                {authError && (
                  <div
                    role="alert"
                    className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                  >
                    {authError}
                  </div>
                )}

                <div className="mt-6 space-y-3">
                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={signingIn}
                    className="gsi-material-button w-full"
                  >
                    <div className="gsi-material-button-content-wrapper">
                      <div className="gsi-material-button-icon">
                        <svg viewBox="0 0 48 48" style={{ display: 'block' }}>
                          <path
                            fill="#EA4335"
                            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                          />
                          <path
                            fill="#4285F4"
                            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                          />
                          <path
                            fill="#34A853"
                            d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                          />
                        </svg>
                      </div>
                      <span className="gsi-material-button-contents">
                        {signingIn ? 'Signing in...' : 'Sign in with Google'}
                      </span>
                    </div>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </main>

        <footer className="mx-auto w-full max-w-6xl px-6 py-5 text-xs text-slate-500 dark:text-slate-500">
          PennyPost Expense Tracker · Client-Only Progressive Web App
        </footer>
        <OfflineIndicator />
      </div>
    );
  }

  const navItems: Array<{ id: NavTab; label: string; shortLabel: string; icon: React.ReactNode }> = [
    {
      id: 'overview',
      label: 'Overview',
      shortLabel: 'Overview',
      icon: <LayoutDashboard className="h-4 w-4" />,
    },
    {
      id: 'transactions',
      label: 'Transactions',
      shortLabel: 'Ledger',
      icon: <ListOrdered className="h-4 w-4" />,
    },
    {
      id: 'sync',
      label: 'Gmail Sync',
      shortLabel: 'Sync',
      icon: <MailCheck className="h-4 w-4" />,
    },
    {
      id: 'lab',
      label: 'Parser & Backup',
      shortLabel: 'Lab',
      icon: <Webhook className="h-4 w-4" />,
    },
  ];

  const isGmailConnected = Boolean(gmailAccessToken) && !isSandboxMode;
  const syncStatusText = isSandboxMode
    ? 'On-Device Sandbox'
    : isGmailConnected
      ? 'Firestore + Gmail Active'
      : dailySyncDue
        ? 'Firestore · Daily Sync Due'
        : 'Synced from Firestore';

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <aside className="hidden lg:flex lg:w-[248px] lg:shrink-0 lg:flex-col lg:justify-between border-r border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <div className="flex items-center justify-between px-2">
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
              PennyPost
            </span>
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              aria-label="Toggle color theme"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>

          <nav className="mt-7 space-y-1" aria-label="Primary navigation">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex min-h-[42px] w-full items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-100'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-4">
          <PWAInstallButton />

          <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <Shield className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span className="truncate">{syncStatusText}</span>
            </div>
            <div className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
              {user.email}
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="mt-3 inline-flex min-h-[36px] items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col pb-20 lg:pb-0">
        <main className="mx-auto w-full max-w-6xl min-w-0 flex-1 px-4 py-5 sm:py-6 lg:px-8 lg:py-8">
          <div className="mb-5 flex w-full flex-nowrap items-center justify-end gap-1.5 sm:gap-2">
            {(activeTab === 'overview' || activeTab === 'transactions') && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedMonth((m) => (m === 'ALL' ? getCurrentMonthKey() : 'ALL'))
                  }
                  aria-pressed={selectedMonth === 'ALL'}
                  className={`inline-flex min-h-[40px] sm:min-h-[38px] shrink-0 items-center justify-center rounded-lg border px-2.5 sm:px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                    selectedMonth === 'ALL'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/70 dark:text-emerald-300'
                      : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  All Months
                </button>
                <input
                  type="month"
                  value={selectedMonth === 'ALL' ? '' : selectedMonth}
                  onChange={(e) => {
                    if (e.target.value) setSelectedMonth(e.target.value);
                  }}
                  aria-label="Select month"
                  className="min-h-[40px] sm:min-h-[38px] min-w-0 flex-1 sm:flex-none sm:w-[176px] rounded-lg border border-slate-200 bg-white px-2 sm:px-2.5 font-mono-tabular text-xs font-medium text-slate-700 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                />
              </>
            )}

            <button
              type="button"
              onClick={() => {
                setEditingTx(null);
                setModalOpen(true);
              }}
              className="inline-flex min-h-[40px] sm:min-h-[38px] items-center justify-center gap-1 sm:gap-1.5 rounded-lg bg-emerald-700 px-2.5 sm:px-3.5 text-xs font-medium text-white hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
              <span>Add Expense</span>
            </button>
          </div>
          {activeTab === 'overview' && (
            <DashboardOverview
              user={user}
              isSandboxMode={isSandboxMode}
              isGmailConnected={isGmailConnected}
              dailySyncDue={dailySyncDue}
              syncingGmail={quickSyncing}
              selectedMonth={selectedMonth}
              budgetMonthKey={selectedMonth === 'ALL' ? getCurrentMonthKey() : selectedMonth}
              budgetSummary={selectedMonth === 'ALL' ? currentMonthSummary : summary}
              summary={summary}
              recentTransactions={transactions}
              loading={loadingData}
              onSelectTransaction={(tx) => {
                setEditingTx(tx);
                setModalOpen(true);
              }}
              onViewAllTransactions={() => setActiveTab('transactions')}
              onOpenGmailSetup={() => setActiveTab('sync')}
              onQuickSyncGmail={handleQuickSyncGmail}
              onRunDailyEmailSync={handleRunDailyEmailSync}
              onAddManual={() => {
                setEditingTx(null);
                setModalOpen(true);
              }}
              onSaveBudget={handleSaveBudget}
            />
          )}

          {activeTab === 'transactions' && (
            <TransactionFeed
              transactions={transactions}
              loading={loadingData}
              search={search}
              onSearchChange={setSearch}
              typeFilter={typeFilter}
              onTypeFilterChange={setTypeFilter}
              modeFilter={modeFilter}
              onModeFilterChange={setModeFilter}
              categoryFilter={categoryFilter}
              onCategoryFilterChange={setCategoryFilter}
              onSelectTransaction={(tx) => {
                setEditingTx(tx);
                setModalOpen(true);
              }}
              onAddManual={() => {
                setEditingTx(null);
                setModalOpen(true);
              }}
            />
          )}

          {activeTab === 'sync' && (
            <GmailSyncPanel
              user={user}
              isSandboxMode={isSandboxMode}
              filterQuery={filterQuery}
              gmailAccessToken={gmailAccessToken}
              syncLogs={webhookLogs}
              onGmailTokenChange={setGmailAccessToken}
              onGoogleAuthenticated={handleGoogleAuthenticatedFromSync}
              onUserUpdated={setUser}
              onSyncComplete={revealImportedMonthsIfNeeded}
              onOpenTransactions={() => setActiveTab('transactions')}
            />
          )}

          {activeTab === 'lab' && (
            <InboundWebhookLab
              user={user}
              logs={webhookLogs}
              onWebhookProcessed={revealImportedMonthsIfNeeded}
              onOpenTransactions={() => setActiveTab('transactions')}
            />
          )}
        </main>
      </div>

      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid h-[60px] grid-cols-4 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-safe lg:hidden dark:border-slate-800 dark:bg-slate-900/95"
      >
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-1 transition-colors ${
                active
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              {item.icon}
              <span className="text-[10px] font-medium tracking-tight">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {modalOpen && (
        <TransactionModal
          transaction={editingTx}
          onClose={() => {
            setModalOpen(false);
            setEditingTx(null);
          }}
          onSaved={async () => {
            const nextSummary = await loadWorkspaceData();
            notifyIfBudgetCrossed(nextSummary, user);
          }}
        />
      )}

      {toast && (
        <div
          role="status"
          className={`fixed bottom-20 right-4 z-50 max-w-sm rounded-lg border bg-white px-4 py-3 text-xs font-medium shadow-lg lg:bottom-5 dark:bg-slate-900 ${
            toast.tone === 'alert'
              ? 'border-red-300 text-red-900 dark:border-red-800 dark:text-red-200'
              : toast.tone === 'warning'
                ? 'border-amber-300 text-amber-950 dark:border-amber-800 dark:text-amber-200'
                : 'border-emerald-200 text-slate-900 dark:border-emerald-800 dark:text-slate-100'
          }`}
        >
          {toast.message}
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
