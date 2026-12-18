import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  MailCheck,
  Menu,
  Moon,
  Plus,
  RefreshCw,
  Settings,
  Shield,
  Sun,
  Webhook,
  X,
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
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [webhookLogs, setWebhookLogs] = useState<WebhookLogEntry[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [quickSyncing, setQuickSyncing] = useState(false);

  // Ledger filters
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<TransactionType | 'ALL'>('ALL');
  const [modeFilter, setModeFilter] = useState<PaymentMode | 'ALL'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<ExpenseCategory | 'ALL'>('ALL');
  const [instrumentFilter, setInstrumentFilter] = useState<string>('ALL');

  // Modals & toast
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'info' | 'warning' | 'alert' } | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [pullDistance, setPullDistance] = useState(0);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const autoSyncInFlightRef = useRef(false);
  const autoSyncAttemptedDateRef = useRef<string | null>(null);
  const pullRefreshingRef = useRef(false);
  const pullStartYRef = useRef<number | null>(null);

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
    setLoadingData(true);
    try {
      const [summaryRes, txRes, logsRes] = await Promise.all([
        fetchMonthlySummary(monthToLoad, instrumentFilter),
        fetchTransactions({
          month: monthToLoad,
          type: typeFilter,
          paymentMode: modeFilter,
          category: categoryFilter,
          instrumentKey: instrumentFilter,
          search,
        }),
        fetchWebhookLogs(),
      ]);
      setSummary(summaryRes);
      setTransactions(txRes);
      setWebhookLogs(logsRes);
      return summaryRes;
    } finally {
      setLoadingData(false);
    }
  }, [selectedMonth, typeFilter, modeFilter, categoryFilter, instrumentFilter, search]);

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

  const handlePullRefresh = useCallback(async () => {
    if (pullRefreshingRef.current || quickSyncing) return;
    pullRefreshingRef.current = true;
    setQuickSyncing(true);

    try {
      if (isSandboxMode) {
        await loadWorkspaceData();
        showToast('Ledger refreshed.');
        return;
      }

      // 1. Check and refresh account & Firestore profile
      const { auth } = await import('./lib/firebaseAuth');
      let fbUser = auth.currentUser;
      let tokenToUse = gmailAccessToken;
      let activeProfile = user;

      if (fbUser) {
        await fbUser.reload().catch(() => {});
        fbUser = auth.currentUser ?? fbUser;
        const ensured = await ensureGoogleUserProfile({
          uid: fbUser.uid,
          email: fbUser.email || 'user@gmail.com',
          displayName: fbUser.displayName,
        });
        activeProfile = ensured.user;
        setUser(ensured.user);
        setFilterQuery(ensured.filterQuery);
      }

      if (!tokenToUse) {
        const authResult = await signInWithGoogleForGmailSync();
        fbUser = authResult.user;
        tokenToUse = authResult.gmailAccessToken;
        setIsSandboxMode(false);
        setGmailAccessToken(tokenToUse);
        const ensured = await ensureGoogleUserProfile({
          uid: fbUser.uid,
          email: fbUser.email || 'user@gmail.com',
          displayName: fbUser.displayName,
        });
        activeProfile = ensured.user;
        setUser(ensured.user);
        setFilterQuery(ensured.filterQuery);
      }

      // 2. Sync emails using active token (re-verify once if token expired)
      let res;
      try {
        res = await syncGmailInbox(tokenToUse, {
          lookback: getDailySyncLookback(activeProfile?.last_synced_at),
          mode: 'financial_keywords',
          maxMessages: 100,
        });
      } catch (syncErr: unknown) {
        const msg = syncErr instanceof Error ? syncErr.message.toLowerCase() : '';
        if (msg.includes('expired') || msg.includes('reconnect') || msg.includes('401')) {
          clearCachedGmailAccessToken();
          const refreshed = await signInWithGoogleForGmailSync();
          tokenToUse = refreshed.gmailAccessToken;
          setGmailAccessToken(tokenToUse);
          res = await syncGmailInbox(tokenToUse, {
            lookback: getDailySyncLookback(activeProfile?.last_synced_at),
            mode: 'financial_keywords',
            maxMessages: 100,
          });
        } else {
          throw syncErr;
        }
      }

      autoSyncAttemptedDateRef.current = getLocalDateKey();
      setUser(res.user);
      await revealImportedMonthsIfNeeded(res.newTransactions);
      showToast(
        res.addedCount > 0
          ? `Account verified · Synced ${res.addedCount} new transaction${res.addedCount === 1 ? '' : 's'}.`
          : (res.updatedCount ?? 0) > 0 || (res.deletedCount ?? 0) > 0
            ? `Account verified · Cleaned ledger (${res.updatedCount ?? 0} upgraded, ${res.deletedCount ?? 0} skipped).`
            : 'Account verified & inbox synced — no new transactions.'
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Refresh failed. Open Settings to check Gmail.';
      showToast(msg, 'warning');
      await loadWorkspaceData().catch(() => {});
    } finally {
      pullRefreshingRef.current = false;
      setQuickSyncing(false);
    }
  }, [
    quickSyncing,
    isSandboxMode,
    gmailAccessToken,
    user,
    loadWorkspaceData,
    revealImportedMonthsIfNeeded,
    showToast,
  ]);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (modalOpen || quickSyncing || e.touches.length !== 1) return;
    const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
    if (scrollTop <= 2) {
      pullStartYRef.current = e.touches[0].clientY;
    } else {
      pullStartYRef.current = null;
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (pullStartYRef.current === null || modalOpen || quickSyncing || e.touches.length !== 1) {
      return;
    }
    const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
    if (scrollTop > 2) {
      pullStartYRef.current = null;
      setPullDistance(0);
      return;
    }
    const delta = e.touches[0].clientY - pullStartYRef.current;
    if (delta > 10) {
      setPullDistance(Math.min(84, Math.round((delta - 10) * 0.45)));
    } else {
      setPullDistance(0);
    }
  };

  const handleTouchEnd = () => {
    const shouldRefresh = pullDistance >= 52;
    pullStartYRef.current = null;
    setPullDistance(0);
    if (shouldRefresh) {
      void handlePullRefresh();
    }
  };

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
    setTransactions([]);
    setWebhookLogs([]);
    setInstrumentFilter('ALL');
    await signOutFirebase().catch(() => {});
  };

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-app-gradient">
        <div className="label-tag text-[#191B1A]/70 dark:text-[#F2EFE9]/70">
          Loading PennyPost...
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen flex-col justify-between bg-app-gradient text-[#191B1A] dark:text-[#F2EFE9]">
        <header className="mx-auto flex w-full max-w-[1320px] items-center justify-between gap-4 border-b border-[#191B1A]/12 px-4 py-4 sm:px-6 sm:py-5 lg:px-10 dark:border-white/10">
          <div className="font-display text-2xl font-bold tracking-tight text-[#23533E] dark:text-[#6EB894] whitespace-nowrap shrink-0">
            PennyPost
          </div>
          <div className="flex items-center gap-2.5 sm:gap-3">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[#191B1A]/15 bg-white text-[#191B1A] hover:bg-[#FAF8F5] dark:border-white/15 dark:bg-[#1B1E1C] dark:text-[#F2EFE9] dark:hover:bg-[#242826]"
              aria-label="Toggle color theme"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-6xl flex-1 items-center px-4 py-8 sm:px-6 sm:py-12 lg:px-10">
          <div className="grid w-full grid-cols-1 items-center gap-8 sm:gap-10 lg:grid-cols-12 lg:gap-12">
            <div className="flex flex-col justify-center lg:col-span-7">
              <div className="label-tag text-[#23533E] dark:text-[#6EB894]">
                On-Device Expense Ledger · PWA
              </div>
              <h1 className="mt-3 font-display text-3xl font-normal tracking-tight text-[#191B1A] sm:text-4xl lg:text-5xl dark:text-[#F2EFE9]">
                Sync every UPI &amp; card spend straight to your device.
              </h1>
              <p className="mt-4 max-w-xl text-base sm:text-lg leading-relaxed text-[#191B1A]/75 dark:text-[#F2EFE9]/75">
                Forward your bank and UPI alerts to a dedicated secondary Gmail account, then connect it here. PennyPost parses new emails locally, backs them up to your private Firestore database so reloads skip re-scanning your inbox, and updates daily.
              </p>
            </div>

            <div className="flex flex-col justify-center lg:col-span-5">
              <div className="rounded-[6px] border border-[#191B1A]/12 bg-white p-5 sm:p-7 shadow-[0_4px_16px_rgba(0,0,0,0.02)] dark:border-white/10 dark:bg-[#1B1E1C]">
                <div className="label-tag text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
                  Account Connection
                </div>
                <h2 className="mt-1.5 font-display text-2xl font-semibold text-[#191B1A] dark:text-[#F2EFE9]">
                  Connect Your Expense Gmail
                </h2>
                <p className="mt-1.5 text-base text-[#191B1A]/70 dark:text-[#F2EFE9]/70">
                  Choose the Gmail account where your bank and UPI alerts are forwarded.
                </p>

                {authError && (
                  <div
                    role="alert"
                    className="mt-4 rounded-[4px] border border-red-300 bg-red-50 p-3 font-mono-tabular text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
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

        <footer className="mx-auto w-full max-w-6xl border-t border-[#191B1A]/12 px-6 py-5 font-mono-tabular text-[11px] text-[#191B1A]/60 dark:border-white/10 dark:text-[#F2EFE9]/55">
          PennyPost Expense Tracker · Client-Only Progressive Web App
        </footer>
        <OfflineIndicator />
      </div>
    );
  }

  const navItems: Array<{ id: NavTab; label: string; icon: React.ReactNode }> = [
    {
      id: 'overview',
      label: 'Overview',
      icon: <LayoutDashboard className="h-4 w-4" />,
    },
    {
      id: 'transactions',
      label: 'Transactions',
      icon: <ListOrdered className="h-4 w-4" />,
    },
    {
      id: 'sync',
      label: 'Gmail Sync',
      icon: <MailCheck className="h-4 w-4" />,
    },
    {
      id: 'lab',
      label: 'Parser & Backup',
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
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      className="flex min-h-screen bg-app-gradient text-[#191B1A] dark:text-[#F2EFE9]"
    >
      {(pullDistance > 8 || quickSyncing) && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed top-3 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-[4px] border border-[#191B1A]/15 bg-white/95 px-4 py-2 font-mono-tabular text-xs font-bold text-[#191B1A] shadow-md backdrop-blur-xs dark:border-white/15 dark:bg-[#1B1E1C]/95 dark:text-[#F2EFE9]"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 text-[#23533E] dark:text-[#6EB894] ${
              quickSyncing ? 'animate-spin' : ''
            }`}
          />
          <span>
            {quickSyncing
              ? 'Checking account & syncing mails...'
              : pullDistance >= 52
                ? 'Release to check account & sync'
                : 'Pull down to sync mails'}
          </span>
        </div>
      )}

      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-[264px] xl:w-[280px] lg:shrink-0 lg:flex-col lg:justify-between lg:overflow-y-auto border-r border-[#191B1A]/12 bg-[#FAF8F5] px-7 py-8 dark:border-white/10 dark:bg-[#161918]">
        <div>
          <div className="flex items-center justify-between border-b-2 border-[#191B1A] pb-4 dark:border-[#F2EFE9]/80">
            <span className="font-display text-3xl font-bold tracking-tight text-[#23533E] dark:text-[#6EB894] whitespace-nowrap">
              PennyPost
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('sync')}
                className={`flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                  activeTab === 'sync'
                    ? 'border-[#23533E] bg-[#23533E] text-white dark:border-[#6EB894] dark:bg-[#6EB894] dark:text-[#111312]'
                    : 'border-[#191B1A]/15 bg-white text-[#191B1A] hover:bg-[#E8F0EA] dark:border-white/15 dark:bg-[#1B1E1C] dark:text-[#F2EFE9] dark:hover:bg-[#242826]'
                }`}
                aria-label="Settings"
                title="Settings"
              >
                <Settings className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#191B1A]/15 bg-white text-[#191B1A] hover:bg-[#E8F0EA] dark:border-white/15 dark:bg-[#1B1E1C] dark:text-[#F2EFE9] dark:hover:bg-[#242826]"
                aria-label="Toggle color theme"
              >
                {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <nav className="mt-8 space-y-1.5" aria-label="Primary navigation">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex min-h-[44px] w-full items-center gap-3 rounded-[6px] border px-3.5 py-2.5 font-display text-lg font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'border-[#191B1A]/12 bg-white text-[#23533E] shadow-xs dark:border-white/10 dark:bg-[#1B1E1C] dark:text-[#6EB894]'
                      : 'border-transparent text-[#191B1A]/55 hover:bg-white/60 hover:text-[#191B1A] dark:text-[#F2EFE9]/60 dark:hover:bg-[#1B1E1C]/60 dark:hover:text-[#F2EFE9]'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="mt-8 space-y-4">
          <PWAInstallButton />

          <div className="border-t border-[#191B1A]/12 pt-4 dark:border-white/10">
            <div className="label-tag flex items-center gap-1.5 text-[#23533E] dark:text-[#6EB894]">
              <Shield className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{syncStatusText}</span>
            </div>
            <div className="mt-1.5 truncate font-mono-tabular text-xs text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
              {user.email}
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="mt-3 inline-flex min-h-[36px] items-center gap-1.5 font-mono-tabular text-xs text-[#191B1A]/60 hover:text-[#191B1A] dark:text-[#F2EFE9]/60 dark:hover:text-[#F2EFE9]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile & Tablet Slide-Over Navigation Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation menu"
        >
          <div
            className="fixed inset-0 bg-[#191B1A]/45 backdrop-blur-xs"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative z-10 flex h-full w-[min(84vw,300px)] flex-col justify-between overflow-y-auto border-r border-[#191B1A]/12 bg-[#FAF8F5] px-6 py-6 shadow-xl dark:border-white/10 dark:bg-[#161918]">
            <div>
              <div className="flex items-center justify-between border-b-2 border-[#191B1A] pb-4 dark:border-[#F2EFE9]/80">
                <span className="font-display text-2xl font-bold tracking-tight text-[#23533E] dark:text-[#6EB894]">
                  PennyPost
                </span>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  className="flex h-10 w-10 items-center justify-center rounded-[4px] border border-[#191B1A]/15 bg-white text-[#191B1A] dark:border-white/15 dark:bg-[#1B1E1C] dark:text-[#F2EFE9]"
                  aria-label="Close navigation menu"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <nav className="mt-6 space-y-1.5" aria-label="Mobile navigation">
                {navItems.map((item) => {
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setMobileNavOpen(false);
                      }}
                      className={`flex min-h-[46px] w-full items-center gap-3 rounded-[6px] border px-3.5 py-2.5 font-display text-lg font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'border-[#191B1A]/12 bg-white text-[#23533E] shadow-xs dark:border-white/10 dark:bg-[#1B1E1C] dark:text-[#6EB894]'
                          : 'border-transparent text-[#191B1A]/65 hover:bg-white/60 hover:text-[#191B1A] dark:text-[#F2EFE9]/65 dark:hover:bg-[#1B1E1C]/60 dark:hover:text-[#F2EFE9]'
                      }`}
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="mt-8 space-y-4">
              <PWAInstallButton />

              <div className="border-t border-[#191B1A]/12 pt-4 dark:border-white/10">
                <div className="label-tag flex items-center gap-1.5 text-[#23533E] dark:text-[#6EB894]">
                  <Shield className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{syncStatusText}</span>
                </div>
                <div className="mt-1.5 truncate font-mono-tabular text-xs text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
                  {user.email}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    void handleSignOut();
                  }}
                  className="mt-3 inline-flex min-h-[44px] items-center gap-2 font-mono-tabular text-xs font-bold text-[#191B1A]/70 hover:text-[#191B1A] dark:text-[#F2EFE9]/70 dark:hover:text-[#F2EFE9]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <main className="mx-auto w-full max-w-[1320px] min-w-0 flex-1 px-4 py-4 sm:px-6 sm:py-6 lg:px-10 lg:py-8">
          <header className="mb-5 sm:mb-6 flex flex-col gap-3.5 border-b border-[#191B1A]/12 pb-4 sm:pb-5 lg:flex-row lg:items-end lg:justify-between dark:border-white/10">
            <div className="min-w-0">
              {/* Mobile/Tablet top bar strip */}
              <div className="flex items-center justify-between gap-2 lg:hidden">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileNavOpen(true)}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[4px] border border-[#191B1A]/15 bg-white text-[#191B1A] hover:bg-[#FAF8F5] dark:border-white/15 dark:bg-[#1B1E1C] dark:text-[#F2EFE9]"
                    aria-label="Open navigation menu"
                  >
                    <Menu className="h-4 w-4" />
                  </button>
                  {activeTab !== 'overview' ? (
                    <button
                      type="button"
                      onClick={() => setActiveTab('overview')}
                      className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-[4px] border border-[#191B1A]/20 bg-white px-3 font-mono-tabular text-xs font-bold text-[#191B1A] hover:bg-[#FAF8F5] dark:border-white/15 dark:bg-[#1B1E1C] dark:text-[#F2EFE9] transition-colors whitespace-nowrap"
                    >
                      <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                      <span>Overview</span>
                    </button>
                  ) : (
                    <span className="font-display text-2xl font-bold tracking-tight text-[#23533E] dark:text-[#6EB894] whitespace-nowrap">
                      PennyPost
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveTab('sync')}
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition-colors ${
                      activeTab === 'sync'
                        ? 'border-[#23533E] bg-[#23533E] text-white dark:border-[#6EB894] dark:bg-[#6EB894] dark:text-[#111312]'
                        : 'border-[#191B1A]/15 bg-white text-[#191B1A] hover:bg-[#FAF8F5] dark:border-white/15 dark:bg-[#1B1E1C] dark:text-[#F2EFE9]'
                    }`}
                    aria-label="Settings"
                    title="Settings"
                  >
                    <Settings className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDarkMode((d) => !d)}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#191B1A]/15 bg-white text-[#191B1A] hover:bg-[#FAF8F5] dark:border-white/15 dark:bg-[#1B1E1C] dark:text-[#F2EFE9]"
                    aria-label="Toggle color theme"
                  >
                    {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {activeTab !== 'overview' && (
                <div className="hidden lg:flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setActiveTab('overview')}
                    className="inline-flex min-h-[32px] shrink-0 items-center justify-center gap-1 rounded-[4px] border border-[#191B1A]/20 bg-white px-2.5 font-mono-tabular text-[11px] font-bold text-[#191B1A] hover:bg-[#FAF8F5] dark:border-white/15 dark:bg-[#1B1E1C] dark:text-[#F2EFE9] dark:hover:bg-[#242826] transition-colors whitespace-nowrap"
                  >
                    <ArrowLeft className="h-3 w-3 shrink-0" />
                    <span>Overview</span>
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center lg:justify-end">
              {(activeTab === 'overview' || activeTab === 'transactions') && (
                <div className="flex w-full items-center gap-2 sm:w-auto">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedMonth((m) => (m === 'ALL' ? getCurrentMonthKey() : 'ALL'))
                    }
                    aria-pressed={selectedMonth === 'ALL'}
                    className={`inline-flex min-h-[44px] sm:min-h-[38px] shrink-0 items-center justify-center rounded-[4px] border px-3 font-mono-tabular text-xs font-bold transition-colors whitespace-nowrap ${
                      selectedMonth === 'ALL'
                        ? 'border-[#23533E] bg-[#E8F0EA] text-[#23533E] dark:border-[#529A77] dark:bg-[#23533E]/30 dark:text-[#9FD6B9]'
                        : 'border-[#191B1A]/20 bg-white text-[#191B1A] hover:bg-[#FAF8F5] dark:border-white/15 dark:bg-[#1B1E1C] dark:text-[#F2EFE9] dark:hover:bg-[#242826]'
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
                    className="min-h-[44px] sm:min-h-[38px] min-w-0 flex-1 sm:flex-none sm:w-[168px] rounded-[4px] border border-[#191B1A]/15 bg-white px-2.5 font-mono-tabular text-xs text-[#191B1A] focus:border-[#23533E] focus:outline-none dark:border-white/15 dark:bg-[#1B1E1C] dark:text-[#F2EFE9] dark:focus:border-[#529A77]"
                  />
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setEditingTx(null);
                  setModalOpen(true);
                }}
                className="inline-flex min-h-[44px] sm:min-h-[38px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-[4px] bg-[#23533E] px-4 font-mono-tabular text-xs font-bold text-white hover:bg-[#1A3E2E] dark:bg-[#2E6B50] dark:hover:bg-[#23533E] transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span>Add Expense</span>
              </button>
            </div>
          </header>

          {activeTab === 'overview' && (
            <DashboardOverview
              selectedMonth={selectedMonth}
              summary={summary}
              instrumentFilter={instrumentFilter}
              onInstrumentFilterChange={setInstrumentFilter}
              recentTransactions={transactions}
              loading={loadingData}
              onSelectTransaction={(tx) => {
                setEditingTx(tx);
                setModalOpen(true);
              }}
              onViewAllTransactions={() => setActiveTab('transactions')}
              onAddManual={() => {
                setEditingTx(null);
                setModalOpen(true);
              }}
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
              instrumentFilter={instrumentFilter}
              onInstrumentFilterChange={setInstrumentFilter}
              instrumentOptions={summary?.instrumentBreakdown ?? []}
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

      {modalOpen && (
        <TransactionModal
          transaction={editingTx}
          instrumentSuggestions={Array.from(
            new Set(
              (summary?.instrumentBreakdown ?? [])
                .map((item) => item.accountMask)
                .filter((val): val is string => Boolean(val))
            )
          )}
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
          className={`fixed inset-x-4 bottom-4 sm:inset-x-auto sm:bottom-5 sm:right-5 sm:max-w-sm z-50 rounded-[4px] border bg-white px-4 py-3 font-mono-tabular text-xs font-medium shadow-lg dark:bg-[#1B1E1C] ${
            toast.tone === 'alert'
              ? 'border-red-300 text-red-900 dark:border-red-800 dark:text-red-200'
              : toast.tone === 'warning'
                ? 'border-amber-300 text-amber-950 dark:border-amber-800 dark:text-amber-200'
                : 'border-[#23533E]/30 text-[#191B1A] dark:border-[#529A77]/40 dark:text-[#F2EFE9]'
          }`}
        >
          {toast.message}
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
