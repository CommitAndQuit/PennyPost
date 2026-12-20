import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Moon, RefreshCw, Sun } from 'lucide-react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { MethodDetailView } from './components/MethodDetailView';
import { MonthCategoryView } from './components/MonthCategoryView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SettingsView, type SettingsSection } from './components/SettingsView';
import { SpendTrackerHome, type HomeTimeFilter } from './components/SpendTrackerHome';
import { SpendTrendsView } from './components/SpendTrendsView';
import { TransactionDetailView } from './components/TransactionDetailView';
import { TransactionModal } from './components/TransactionModal';
import {
  ensureGoogleUserProfile,
  fetchMonthlySummary,
  fetchMonthlyTotalsMap,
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
  auth,
  clearCachedGmailAccessToken,
  consumePendingSyncAfterRedirect,
  getCachedGmailAccessToken,
  initFirebaseAuth,
  signInWithGoogleForGmailSync,
  signOutFirebase,
} from './lib/firebaseAuth';
import { resolveGoogleDisplayName } from './lib/firebaseAuthHelpers';
import {
  getDailySyncLookback,
  getLocalDateKey,
  isDailySyncDue,
  msUntilNextDailySyncCheck,
} from './lib/syncSchedule';
import { getMethodVisual, getRecentMonthKeys } from './lib/txnTheme';
import type {
  DashboardSummary,
  ExpenseCategory,
  PaymentInstrumentSummary,
  PaymentMode,
  Transaction,
  TransactionType,
  UserProfile,
  WebhookLogEntry,
} from './types';

type ScreenState =
  | { type: 'home' }
  | { type: 'method'; instrument: PaymentInstrumentSummary; month: string }
  | { type: 'categorySpends'; month: string }
  | { type: 'trends'; month: string }
  | { type: 'detail'; transaction: Transaction }
  | { type: 'settings'; section: SettingsSection };

function getCurrentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export default function App() {
  const [darkMode, setDarkMode] = useState(false);

  const [authReady, setAuthReady] = useState(false);
  const [isSandboxMode, setIsSandboxMode] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [filterQuery, setFilterQuery] = useState(
    '(debited OR spent OR credited OR paid OR sent OR "UPI" OR "transaction alert" OR "credit card" OR "debit card" OR "bank alert")'
  );
  const [gmailAccessToken, setGmailAccessToken] = useState<string | null>(null);

  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthKey);
  const [homeMonth, setHomeMonth] = useState<string>(getCurrentMonthKey);
  const [homeTimeFilter, setHomeTimeFilter] = useState<HomeTimeFilter>('This Month');

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [monthlyTotals, setMonthlyTotals] = useState<Record<string, number>>({});
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [webhookLogs, setWebhookLogs] = useState<WebhookLogEntry[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [quickSyncing, setQuickSyncing] = useState(false);

  // Navigation stack
  const [screenStack, setScreenStack] = useState<ScreenState[]>([{ type: 'home' }]);
  const currentScreen = screenStack[screenStack.length - 1] ?? { type: 'home' };

  const pushScreen = useCallback((next: ScreenState) => {
    setScreenStack((prev) => [...prev, next]);
  }, []);

  const popScreen = useCallback(() => {
    setScreenStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  }, []);

  const replaceTopScreen = useCallback((next: ScreenState) => {
    setScreenStack((prev) =>
      prev.length > 1 ? [...prev.slice(0, -1), next] : [next]
    );
  }, []);

  const resetToHome = useCallback(() => {
    setScreenStack([{ type: 'home' }]);
  }, []);

  // Ledger filters (used inside Settings -> Full Ledger)
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<TransactionType | 'ALL'>('ALL');
  const [modeFilter, setModeFilter] = useState<PaymentMode | 'ALL'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<ExpenseCategory | 'ALL'>('ALL');
  const [instrumentFilter, setInstrumentFilter] = useState<string>('ALL');

  // Modals & toast
  const [modalOpen, setModalOpen] = useState(false);
  const [modalDefaultMonth, setModalDefaultMonth] = useState<string | undefined>(undefined);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [toast, setToast] = useState<{
    message: string;
    tone: 'info' | 'warning' | 'alert';
  } | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [pullDistance, setPullDistance] = useState(0);

  const autoSyncInFlightRef = useRef(false);
  const autoSyncAttemptedDateRef = useRef<string | null>(null);
  const pullRefreshingRef = useRef(false);
  const pullStartYRef = useRef<number | null>(null);
  const pullDistanceRef = useRef(0);

  const recentMonthKeys = useMemo(() => getRecentMonthKeys(24), []);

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

  useEffect(() => {
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (!metaTheme) return;
    const color =
      currentScreen.type === 'method'
        ? getMethodVisual(currentScreen.instrument.paymentMode).bg
        : darkMode
          ? '#1B241C'
          : '#EEF4DF';
    metaTheme.setAttribute('content', color);
  }, [darkMode, currentScreen]);

  const isLedgerView =
    currentScreen.type === 'settings' && currentScreen.section === 'ledger';

  const loadWorkspaceData = useCallback(
    async (overrideMonth?: string) => {
      if (!getActiveDeviceUser()) return null;
      const activeMonth = overrideMonth ?? (isLedgerView ? selectedMonth : homeMonth);
      setLoadingData(true);
      try {
        const [summaryRes, txRes, logsRes, totalsMap] = await Promise.all([
          fetchMonthlySummary(activeMonth, isLedgerView ? instrumentFilter : 'ALL'),
          fetchTransactions({
            month: activeMonth,
            type: isLedgerView ? typeFilter : 'ALL',
            paymentMode: isLedgerView ? modeFilter : 'ALL',
            category: isLedgerView ? categoryFilter : 'ALL',
            instrumentKey: isLedgerView ? instrumentFilter : 'ALL',
            search: isLedgerView ? search : '',
          }),
          fetchWebhookLogs(),
          fetchMonthlyTotalsMap(recentMonthKeys),
        ]);
        setSummary(summaryRes);
        setTransactions(txRes);
        setWebhookLogs(logsRes);
        setMonthlyTotals(totalsMap);
        return summaryRes;
      } finally {
        setLoadingData(false);
      }
    },
    [
      isLedgerView,
      selectedMonth,
      homeMonth,
      instrumentFilter,
      typeFilter,
      modeFilter,
      categoryFilter,
      search,
      recentMonthKeys,
    ]
  );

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
            displayName: resolveGoogleDisplayName({
              displayName: fbUser.displayName,
              providerData: fbUser.providerData,
            }),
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
      const {
        user: fbUser,
        gmailAccessToken: token,
        displayName: googleDisplayName,
      } = await signInWithGoogleForGmailSync();
      setIsSandboxMode(false);
      setGmailAccessToken(token);
      const { user: profile, filterQuery: fq, hydratedFromCloudCount } =
        await ensureGoogleUserProfile({
          uid: fbUser.uid,
          email: fbUser.email || 'user@gmail.com',
          displayName:
            googleDisplayName ??
            resolveGoogleDisplayName({
              displayName: fbUser.displayName,
              providerData: fbUser.providerData,
            }),
        });
      setUser(profile);
      setFilterQuery(fq);
      if (hydratedFromCloudCount === 0 && !profile.last_synced_at) {
        setScreenStack([{ type: 'home' }, { type: 'settings', section: 'sync' }]);
      } else {
        setScreenStack([{ type: 'home' }]);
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
    const fbUser = auth.currentUser;
    if (!fbUser) return;
    setIsSandboxMode(false);
    setGmailAccessToken(newGmailAccessToken);
    const { user: profile, filterQuery: fq } = await ensureGoogleUserProfile({
      uid: fbUser.uid,
      email: fbUser.email || 'user@gmail.com',
      displayName: resolveGoogleDisplayName({
        displayName: fbUser.displayName,
        providerData: fbUser.providerData,
      }),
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
        newTransactions &&
        newTransactions.length > 0 &&
        !newTransactions.some((tx) => tx.transaction_date.startsWith(homeMonth))
      ) {
        const latestMonth = newTransactions[0].transaction_date.slice(0, 7);
        if (/^\d{4}-\d{2}$/.test(latestMonth)) {
          setHomeMonth(latestMonth);
          setSelectedMonth(latestMonth);
          nextSummary = await loadWorkspaceData(latestMonth);
        } else {
          nextSummary = await loadWorkspaceData();
        }
      } else {
        nextSummary = await loadWorkspaceData();
      }
      if (newTransactions && newTransactions.some((tx) => tx.transaction_type === 'DEBIT')) {
        notifyIfBudgetCrossed(nextSummary, getActiveDeviceUser());
      }
    },
    [homeMonth, loadWorkspaceData, notifyIfBudgetCrossed]
  );

  const runHomeGmailSync = useCallback(
    async (tokenToUse: string) => {
      let activeToken = tokenToUse;
      let res;
      try {
        res = await syncGmailInbox(activeToken, {
          lookback: '30d',
          mode: 'financial_keywords',
          maxMessages: 100,
        });
      } catch (syncErr: unknown) {
        const msg = syncErr instanceof Error ? syncErr.message.toLowerCase() : '';
        if (
          msg.includes('expired') ||
          msg.includes('reconnect') ||
          msg.includes('401') ||
          msg.includes('403')
        ) {
          clearCachedGmailAccessToken();
          setGmailAccessToken(null);
          const refreshed = await signInWithGoogleForGmailSync({
            selectAccount: false,
            loginHint: auth.currentUser?.email ?? user?.email ?? null,
            syncAfterRedirect: true,
          });
          activeToken = refreshed.gmailAccessToken;
          setGmailAccessToken(activeToken);
          res = await syncGmailInbox(activeToken, {
            lookback: '30d',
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
          ? `Synced ${res.addedCount} new transaction${res.addedCount === 1 ? '' : 's'}.`
          : (res.updatedCount ?? 0) > 0 || (res.deletedCount ?? 0) > 0
            ? `Inbox synced · Cleaned ledger (${res.updatedCount ?? 0} upgraded, ${res.deletedCount ?? 0} skipped).`
            : 'Inbox synced — no new transactions.'
      );
    },
    [user?.email, revealImportedMonthsIfNeeded, showToast]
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

      // Check both React state and in-memory auth cache before triggering OAuth
      let tokenToUse = gmailAccessToken || getCachedGmailAccessToken();

      // IMPORTANT: Acquire OAuth token synchronously inside the user gesture BEFORE any await
      // so browsers don't block the popup or force a full-page redirect.
      if (!tokenToUse) {
        const authResult = await signInWithGoogleForGmailSync({
          selectAccount: false,
          loginHint: auth.currentUser?.email ?? user?.email ?? null,
          syncAfterRedirect: true,
        });
        tokenToUse = authResult.gmailAccessToken;
        setIsSandboxMode(false);
        setGmailAccessToken(tokenToUse);
        const fbUser = authResult.user;
        const ensured = await ensureGoogleUserProfile({
          uid: fbUser.uid,
          email: fbUser.email || 'user@gmail.com',
          displayName:
            authResult.displayName ??
            resolveGoogleDisplayName({
              displayName: fbUser.displayName,
              providerData: fbUser.providerData,
            }),
        });
        setUser(ensured.user);
        setFilterQuery(ensured.filterQuery);
      } else {
        if (!gmailAccessToken) {
          setGmailAccessToken(tokenToUse);
        }
        // Check account validity without delaying or losing user gesture
        void auth.currentUser?.reload().catch(() => {});
      }

      await runHomeGmailSync(tokenToUse);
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
    user?.email,
    loadWorkspaceData,
    runHomeGmailSync,
    showToast,
  ]);

  // If mobile browser forced signInWithRedirect during pull-to-refresh or Sync Now,
  // automatically complete the Gmail sync once the app returns with a fresh token.
  useEffect(() => {
    const activeToken = gmailAccessToken || getCachedGmailAccessToken();
    if (!user || isSandboxMode || !activeToken || quickSyncing) return;
    if (!consumePendingSyncAfterRedirect()) return;

    pullRefreshingRef.current = true;
    setQuickSyncing(true);
    void runHomeGmailSync(activeToken)
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : 'Sync failed after Google sign-in.';
        showToast(msg, 'warning');
      })
      .finally(() => {
        pullRefreshingRef.current = false;
        setQuickSyncing(false);
      });
  }, [user, isSandboxMode, gmailAccessToken, quickSyncing, runHomeGmailSync, showToast]);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (currentScreen.type !== 'home' || modalOpen || quickSyncing || e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('.overflow-x-auto')) {
      pullStartYRef.current = null;
      return;
    }
    const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
    if (scrollTop <= 2) {
      pullStartYRef.current = e.touches[0].clientY;
    } else {
      pullStartYRef.current = null;
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (
      currentScreen.type !== 'home' ||
      pullStartYRef.current === null ||
      modalOpen ||
      quickSyncing ||
      e.touches.length !== 1
    ) {
      return;
    }
    const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
    if (scrollTop > 2) {
      pullStartYRef.current = null;
      pullDistanceRef.current = 0;
      setPullDistance(0);
      return;
    }
    const delta = e.touches[0].clientY - pullStartYRef.current;
    if (delta > 10) {
      const next = Math.min(84, Math.round((delta - 10) * 0.5));
      pullDistanceRef.current = next;
      setPullDistance(next);
    } else {
      pullDistanceRef.current = 0;
      setPullDistance(0);
    }
  };

  const handleTouchEnd = () => {
    const shouldRefresh = pullDistanceRef.current >= 44;
    pullStartYRef.current = null;
    pullDistanceRef.current = 0;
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
    setMonthlyTotals({});
    setInstrumentFilter('ALL');
    setScreenStack([{ type: 'home' }]);
    await signOutFirebase().catch(() => {});
  };

  const handleSaveBudget = async (params: {
    monthlyBudgetLimit: number | null;
    alertThresholdPct: number;
  }) => {
    const updatedUser = await updateMonthlyBudgetSettings(params);
    setUser(updatedUser);
    const nextSummary = await loadWorkspaceData();
    notifyIfBudgetCrossed(nextSummary, updatedUser);
    showToast(
      updatedUser.monthly_budget_limit
        ? `Monthly budget target saved: ${formatCurrency(updatedUser.monthly_budget_limit)}.`
        : 'Monthly budget target removed.'
    );
  };

  const openCreateModal = (monthOverride?: string) => {
    setEditingTx(null);
    setModalDefaultMonth(monthOverride);
    setModalOpen(true);
  };

  const openEditModal = (tx: Transaction) => {
    setEditingTx(tx);
    setModalDefaultMonth(undefined);
    setModalOpen(true);
  };

  if (!authReady) {
    return (
      <div className="bg-txn-gradient flex min-h-screen items-center justify-center">
        <div className="text-xs font-bold uppercase tracking-widest text-[#1A1A2E]/70 dark:text-[#F5F5EE]/70">
          Loading PennyPost...
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="bg-txn-gradient flex min-h-screen flex-col justify-between text-[#1A1A2E] dark:text-[#F5F5EE]">
        <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
          <div className="text-2xl font-bold tracking-tight text-[#1A2332] dark:text-[#C8E63C]">
            PennyPost
          </div>
          <div className="flex items-center gap-2.5">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[#D8D8CE] bg-white/80 text-[#1A1A2E] hover:bg-white dark:border-[#2A2F3A] dark:bg-[#1E2430] dark:text-[#F5F5EE]"
              aria-label="Toggle color theme"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-5xl flex-1 items-center px-5 py-8 sm:px-8">
          <div className="grid w-full grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-12">
            <div className="flex flex-col justify-center lg:col-span-7">
              <div className="text-[11px] font-bold uppercase tracking-widest text-[#1A2332]/75 dark:text-[#C8E63C]">
                On-Device Expense Ledger · PWA
              </div>
              <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl leading-[1.12]">
                Sync every UPI &amp; card spend straight to your device.
              </h1>
              <p className="mt-4 max-w-xl text-sm sm:text-base leading-relaxed text-[#1A1A2E]/75 dark:text-[#F5F5EE]/75">
                Forward your bank and UPI alerts to a dedicated secondary Gmail account, then connect it here. PennyPost parses new emails locally, backs them up to your private Firestore database, and updates daily.
              </p>
            </div>

            <div className="flex flex-col justify-center lg:col-span-5">
              <div className="glass-card rounded-[24px] p-6 sm:p-7 shadow-sm">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#888888] dark:text-[#A8A8A0]">
                  Account Connection
                </div>
                <h2 className="mt-1.5 text-2xl font-bold">
                  Connect Your Expense Gmail
                </h2>
                <p className="mt-1.5 text-sm text-[#1A1A2E]/70 dark:text-[#F5F5EE]/70">
                  Choose the Gmail account where your bank and UPI alerts are forwarded.
                </p>

                {authError && (
                  <div
                    role="alert"
                    className="mt-4 rounded-[12px] border border-red-300 bg-red-50 p-3 text-xs font-medium text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                  >
                    {authError}
                  </div>
                )}

                <div className="mt-6">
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

        <footer className="mx-auto w-full max-w-5xl px-5 py-5 text-[11px] font-medium text-[#1A1A2E]/60 sm:px-8 dark:text-[#F5F5EE]/55">
          PennyPost Expense Tracker · Client-Only Progressive Web App
        </footer>
        <OfflineIndicator />
      </div>
    );
  }

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      className="min-h-screen"
    >
      {(pullDistance > 8 || quickSyncing) && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed top-3 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full border border-[#D8D8CE] bg-white/95 px-4 py-2 text-xs font-bold text-[#1A1A2E] shadow-md backdrop-blur-xs dark:border-[#2A2F3A] dark:bg-[#1E2430]/95 dark:text-[#F5F5EE]"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 text-[#1A2332] dark:text-[#C8E63C] ${
              quickSyncing ? 'animate-spin' : ''
            }`}
          />
          <span>
            {quickSyncing
              ? 'Syncing Gmail inbox...'
              : pullDistance >= 44
                ? 'Release to sync Gmail'
                : 'Pull down to sync Gmail'}
          </span>
        </div>
      )}

      <LayoutGroup>
        <AnimatePresence mode="wait">
          {currentScreen.type === 'home' && (
            <motion.div
              key="home"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
            >
              <SpendTrackerHome
                user={user}
                month={homeMonth}
                onMonthChange={(m) => {
                  setHomeMonth(m);
                  setSelectedMonth(m);
                }}
                summary={summary}
                monthlyTotals={monthlyTotals}
                transactions={transactions}
                timeFilter={homeTimeFilter}
                onTimeFilterChange={setHomeTimeFilter}
                loading={loadingData}
                syncing={quickSyncing}
                darkMode={darkMode}
                onOpenSettings={() =>
                  pushScreen({ type: 'settings', section: null })
                }
                onOpenLedger={() =>
                  pushScreen({ type: 'settings', section: 'ledger' })
                }
                onOpenMethod={(instrument) =>
                  pushScreen({ type: 'method', instrument, month: homeMonth })
                }
                onOpenMonthCategories={(m) =>
                  pushScreen({ type: 'categorySpends', month: m })
                }
                onOpenTrends={(m) =>
                  pushScreen({ type: 'trends', month: m })
                }
                onOpenTransaction={(tx) =>
                  pushScreen({ type: 'detail', transaction: tx })
                }
                onAddTransaction={(m) => openCreateModal(m)}
              />
            </motion.div>
          )}

          {currentScreen.type === 'method' && (
            <motion.div
              key={`method-${currentScreen.instrument.instrumentKey}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
            >
              <MethodDetailView
                instrument={currentScreen.instrument}
                month={currentScreen.month}
                transactions={transactions}
                onBack={popScreen}
                onOpenTransaction={(tx) =>
                  pushScreen({ type: 'detail', transaction: tx })
                }
              />
            </motion.div>
          )}

          {currentScreen.type === 'categorySpends' && (
            <motion.div
              key={`cat-${currentScreen.month}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
            >
              <MonthCategoryView
                month={currentScreen.month}
                onBack={popScreen}
                onOpenTransaction={(tx) =>
                  pushScreen({ type: 'detail', transaction: tx })
                }
              />
            </motion.div>
          )}

          {currentScreen.type === 'trends' && (
            <motion.div
              key={`trends-${currentScreen.month}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
            >
              <SpendTrendsView
                month={currentScreen.month}
                onSelectMonth={(m) => {
                  setHomeMonth(m);
                  setSelectedMonth(m);
                  replaceTopScreen({ type: 'trends', month: m });
                }}
                onBack={popScreen}
              />
            </motion.div>
          )}

          {currentScreen.type === 'detail' && (
            <motion.div
              key={`detail-${currentScreen.transaction.id}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
            >
              <TransactionDetailView
                transaction={currentScreen.transaction}
                onBack={popScreen}
                onEditFull={(tx) => openEditModal(tx)}
                onUpdated={async (updatedTx) => {
                  replaceTopScreen({ type: 'detail', transaction: updatedTx });
                  const nextSummary = await loadWorkspaceData();
                  notifyIfBudgetCrossed(nextSummary, user);
                }}
                onDeleted={async () => {
                  popScreen();
                  await loadWorkspaceData();
                  showToast('Transaction deleted.');
                }}
              />
            </motion.div>
          )}

          {currentScreen.type === 'settings' && (
            <motion.div
              key={`settings-${currentScreen.section ?? 'menu'}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
            >
              <SettingsView
                section={currentScreen.section}
                onSectionChange={(section) =>
                  replaceTopScreen({ type: 'settings', section })
                }
                onBackHome={resetToHome}
                user={user}
                isSandboxMode={isSandboxMode}
                darkMode={darkMode}
                onToggleDarkMode={() => setDarkMode((d) => !d)}
                onSignOut={handleSignOut}
                selectedMonth={selectedMonth}
                onMonthChange={(m) => {
                  setSelectedMonth(m);
                  if (/^\d{4}-\d{2}$/.test(m)) {
                    setHomeMonth(m);
                  }
                }}
                summary={summary}
                onSaveBudget={handleSaveBudget}
                filterQuery={filterQuery}
                gmailAccessToken={gmailAccessToken}
                syncLogs={webhookLogs}
                onGmailTokenChange={setGmailAccessToken}
                onGoogleAuthenticated={handleGoogleAuthenticatedFromSync}
                onUserUpdated={setUser}
                onSyncComplete={revealImportedMonthsIfNeeded}
                transactions={transactions}
                loadingData={loadingData}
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
                onSelectTransaction={(tx) =>
                  pushScreen({ type: 'detail', transaction: tx })
                }
                onAddManual={() => openCreateModal()}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </LayoutGroup>

      {modalOpen && (
        <TransactionModal
          transaction={editingTx}
          defaultMonth={modalDefaultMonth}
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
            setModalDefaultMonth(undefined);
          }}
          onSaved={async () => {
            const nextSummary = await loadWorkspaceData();
            notifyIfBudgetCrossed(nextSummary, user);
            if (currentScreen.type === 'detail' && editingTx) {
              const refreshed = await fetchTransactions({});
              const updated = refreshed.find((t) => t.id === editingTx.id);
              if (updated) {
                replaceTopScreen({ type: 'detail', transaction: updated });
              } else {
                popScreen();
              }
            }
          }}
        />
      )}

      {toast && (
        <div
          role="status"
          className={`fixed inset-x-4 bottom-4 sm:inset-x-auto sm:bottom-5 sm:left-5 sm:max-w-sm z-50 rounded-full border bg-white px-4 py-3 text-xs font-semibold shadow-lg dark:bg-[#1E2430] ${
            toast.tone === 'alert'
              ? 'border-red-300 text-red-700 dark:border-red-800 dark:text-red-300'
              : toast.tone === 'warning'
                ? 'border-amber-300 text-amber-800 dark:border-amber-800 dark:text-amber-300'
                : 'border-[#D8D8CE] text-[#1A1A2E] dark:border-[#2A2F3A] dark:text-[#F5F5EE]'
          }`}
        >
          {toast.message}
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
