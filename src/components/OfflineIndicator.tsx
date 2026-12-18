import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-4 sm:inset-x-auto sm:bottom-5 sm:left-4 z-50 flex items-center gap-2.5 rounded-[4px] border border-amber-300 bg-amber-50 px-3.5 py-2 font-mono-tabular text-xs font-bold text-amber-950 shadow-md dark:border-amber-700/60 dark:bg-amber-950 dark:text-amber-200"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>Offline Mode — Showing cached ledger snapshot</span>
    </div>
  );
};
