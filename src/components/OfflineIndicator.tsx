import React from 'react';
import { WifiOff, CloudUpload } from 'lucide-react';

interface OfflineIndicatorProps {
  isOnline: boolean;
  pendingCount: number;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  isOnline,
  pendingCount,
}) => {
  if (isOnline && pendingCount === 0) return null;

  return (
    <div
      className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
        !isOnline
          ? 'bg-amber-50 border-amber-200 text-amber-900'
          : 'bg-blue-50 border-blue-200 text-blue-900'
      }`}
    >
      {!isOnline ? (
        <>
          <WifiOff className="w-3.5 h-3.5 text-amber-700 shrink-0" />
          <span>
            離線輸入模式{pendingCount > 0 ? ` · 待同步 ${pendingCount} 筆` : ' · 已啟用本機快取'}
          </span>
        </>
      ) : (
        <>
          <CloudUpload className="w-3.5 h-3.5 text-blue-800 shrink-0" />
          <span className="tabular-nums">本機待同步至試算表 {pendingCount} 筆</span>
        </>
      )}
    </div>
  );
};
