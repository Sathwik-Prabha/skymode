import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-16 md:bottom-4 left-4 z-[190] flex items-center gap-2 rounded-xl border border-amber-400/45 bg-amber-950/92 px-3.5 py-2 text-xs font-medium text-amber-100 shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0 text-amber-300" aria-hidden="true" />
      <span>Offline mode · showing cached weather where available</span>
    </div>
  );
};
