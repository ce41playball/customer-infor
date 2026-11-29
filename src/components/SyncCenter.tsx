import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  Link2,
  Plus,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import {
  type Customer,
  type PendingMutation,
  type SyncConfig,
  type SyncLog,
} from '../types';
import {
  type SpreadsheetMetadata,
  createCustomerSpreadsheet,
  fetchSpreadsheetMetadata,
  parseSpreadsheetId,
} from '../services/sheetsSync';

interface SyncCenterProps {
  isAdmin: boolean;
  canEdit: boolean;
  isOnline: boolean;
  syncConfig: SyncConfig | null;
  syncLogs: SyncLog[];
  pendingMutations: PendingMutation[];
  sheetsAccessToken: string | null;
  sheetsAuthorizedEmail: string | null;
  isSyncing: boolean;
  onAuthorizeSheets: () => Promise<void>;
  onSaveSyncConfig: (next: Omit<SyncConfig, 'updatedAt'>) => Promise<void>;
  onRequestConfirmAction: (opts: {
    title: string;
    description: string;
    details?: string[];
    confirmLabel: string;
    variant?: 'primary' | 'danger';
    onConfirm: () => Promise<void>;
  }) => void;
  onTriggerSync: (direction: 'bidirectional' | 'push' | 'pull') => Promise<void>;
  customersCount: number;
  actorUid: string;
}

export const SyncCenter: React.FC<SyncCenterProps> = ({
  isAdmin,
  canEdit,
  isOnline,
  syncConfig,
  syncLogs,
  pendingMutations,
  sheetsAccessToken,
  sheetsAuthorizedEmail,
  isSyncing,
  onAuthorizeSheets,
  onSaveSyncConfig,
  onRequestConfirmAction,
  onTriggerSync,
  customersCount,
  actorUid,
}) => {
  const [sheetInput, setSheetInput] = useState(syncConfig?.spreadsheetUrl || '');
  const [loadedMeta, setLoadedMeta] = useState<SpreadsheetMetadata | null>(null);
  const [selectedTab, setSelectedTab] = useState(syncConfig?.sheetName || '');
  const [intervalSec, setIntervalSec] = useState<number>(syncConfig?.syncIntervalSeconds || 60);
  const [busyMessage, setBusyMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  const handleLoadSheet = async () => {
    setErrorMessage('');
    setStatusMessage('');
    const id = parseSpreadsheetId(sheetInput);
    if (!id) {
      setErrorMessage('請輸入有效的 Google 試算表網址或試算表 ID。');
      return;
    }
    if (!sheetsAccessToken) {
      setErrorMessage('請先點擊「授權連結 Google 試算表」以取得存取權限。');
      return;
    }
    setBusyMessage('正在讀取試算表工作表分頁...');
    try {
      const meta = await fetchSpreadsheetMetadata(sheetsAccessToken, id);
      setLoadedMeta(meta);
      setSelectedTab(meta.sheets[0]?.title || '工作表1');
      setStatusMessage(`已讀取試算表「${meta.title}」，請確認分頁後儲存綁定。`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : '無法讀取試算表資訊。');
    } finally {
      setBusyMessage('');
    }
  };

  const handleCreateNewSheet = () => {
    if (!sheetsAccessToken) {
      setErrorMessage('請先完成 Google 試算表帳號授權。');
      return;
    }
    onRequestConfirmAction({
      title: '建立全新標準客戶試算表',
      description:
        '系統將於您的 Google 雲端硬碟建立一份名為「ClientSync 客戶資料主檔」的新試算表，並自動寫入標準欄位標題列。',
      details: [
        '工作表名稱：客戶名錄',
        '包含欄位：客戶編號、姓名、手機號碼、聯絡地址、消費標籤、電子郵件、備註、最後更新時間、更新人員、已封存',
      ],
      confirmLabel: '確認建立並連結',
      onConfirm: async () => {
        setErrorMessage('');
        setBusyMessage('正在建立 Google 試算表...');
        try {
          const meta = await createCustomerSpreadsheet(sheetsAccessToken);
          setLoadedMeta(meta);
          setSheetInput(meta.spreadsheetUrl);
          const tabName = meta.sheets[0]?.title || '客戶名錄';
          setSelectedTab(tabName);
          await onSaveSyncConfig({
            spreadsheetId: meta.spreadsheetId,
            spreadsheetUrl: meta.spreadsheetUrl,
            spreadsheetTitle: meta.title,
            sheetName: tabName,
            autoSyncEnabled: true,
            syncIntervalSeconds: intervalSec,
            lastSyncedAt: '',
            updatedBy: actorUid,
          });
          setStatusMessage(`已建立並綁定試算表「${meta.title}」。`);
        } catch (err) {
          setErrorMessage(err instanceof Error ? err.message : '建立試算表失敗。');
        } finally {
          setBusyMessage('');
        }
      },
    });
  };

  const handleConfirmBindSheet = () => {
    if (!loadedMeta || !selectedTab) return;
    onRequestConfirmAction({
      title: '確認連結目標 Google 試算表',
      description: `確定將客戶資料庫雙向同步目標綁定至「${loadedMeta.title}」（工作表：${selectedTab}）嗎？`,
      details: [
        '後續同步將依「最後更新時間（Last-Write-Wins）」自動比對並更新試算表儲存格',
        `目前資料庫共有 ${customersCount} 筆客戶資料`,
      ],
      confirmLabel: '確認連結試算表',
      onConfirm: async () => {
        setErrorMessage('');
        await onSaveSyncConfig({
          spreadsheetId: loadedMeta.spreadsheetId,
          spreadsheetUrl: loadedMeta.spreadsheetUrl,
          spreadsheetTitle: loadedMeta.title,
          sheetName: selectedTab,
          autoSyncEnabled: syncConfig?.autoSyncEnabled ?? true,
          syncIntervalSeconds: intervalSec,
          lastSyncedAt: syncConfig?.lastSyncedAt || '',
          updatedBy: actorUid,
        });
        setLoadedMeta(null);
        setStatusMessage(`已成功連結試算表「${loadedMeta.title} / ${selectedTab}」。`);
      },
    });
  };

  const handleToggleAutoSync = (nextEnabled: boolean) => {
    if (!syncConfig || !isAdmin) return;
    if (nextEnabled) {
      onRequestConfirmAction({
        title: '啟用自動雙向同步更新',
        description: `啟用後，系統會在線上且授權有效時，每 ${intervalSec} 秒（及離線恢復連線時）自動與「${syncConfig.spreadsheetTitle}」進行雙向比對與更新。`,
        details: [
          '衝突解決原則：同一筆客戶若雙邊皆有修改，將自動保留最新更新時間之版本',
          '所有離線期間累積的變更將於恢復網路後自動補寫至試算表',
        ],
        confirmLabel: '確認啟用自動同步',
        onConfirm: async () => {
          await onSaveSyncConfig({
            ...syncConfig,
            autoSyncEnabled: true,
            syncIntervalSeconds: intervalSec,
            updatedBy: actorUid,
          });
        },
      });
    } else {
      onSaveSyncConfig({
        ...syncConfig,
        autoSyncEnabled: false,
        syncIntervalSeconds: intervalSec,
        updatedBy: actorUid,
      });
    }
  };

  const handleConfirmManualSync = (direction: 'bidirectional' | 'push' | 'pull') => {
    if (!syncConfig) return;
    const labelMap = {
      bidirectional: '雙向自動同步（推送本機更新並拉取試算表最新資料）',
      push: '強制推送（以本機 / 雲端資料寫入覆蓋試算表）',
      pull: '強制拉取（從試算表讀取最新資料更新至工作區）',
    };
    onRequestConfirmAction({
      title: '確認執行 Google 試算表同步',
      description: `即將對「${syncConfig.spreadsheetTitle}（${syncConfig.sheetName}）」執行${labelMap[direction]}。`,
      details: [
        `待推送離線佇列：${pendingMutations.length} 筆`,
        `目前有效與封存紀錄總計：${customersCount} 筆`,
        '依最後更新時間自動保留較新版本',
      ],
      confirmLabel: '開始同步',
      onConfirm: async () => {
        setErrorMessage('');
        setStatusMessage('');
        await onTriggerSync(direction);
      },
    });
  };

  return (
    <div className="space-y-6">
      {/* Top Status & Authorization Panel */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-200">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900">Google 試算表授權與連線設定</h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              支援雙向自動同步與離線補傳，衝突時依據每筆紀錄的最後更新時間（Last-Write-Wins）自動判定保留版本。
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {sheetsAccessToken ? (
              <div className="flex items-center gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-medium text-emerald-800">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  試算表授權有效{sheetsAuthorizedEmail ? `（${sheetsAuthorizedEmail}）` : ''}
                </span>
              </div>
            ) : (
              <button
                type="button"
                onClick={onAuthorizeSheets}
                disabled={!isOnline || !canEdit}
                className="gsi-material-button"
              >
                <div className="gsi-material-button-content-wrapper">
                  <div className="gsi-material-button-icon">
                    <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" style={{ display: 'block' }}>
                      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                    </svg>
                  </div>
                  <span className="gsi-material-button-contents">授權連結 Google 試算表</span>
                </div>
              </button>
            )}
          </div>
        </div>

        {errorMessage && (
          <div className="mt-4 rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
            {errorMessage}
          </div>
        )}
        {statusMessage && (
          <div className="mt-4 rounded-lg bg-blue-50 border border-blue-200 px-3.5 py-2.5 text-xs text-blue-900">
            {statusMessage}
          </div>
        )}
        {busyMessage && (
          <div className="mt-4 rounded-lg bg-slate-100 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700">
            {busyMessage}
          </div>
        )}

        {/* Current Linked Spreadsheet Info */}
        <div className="mt-5 grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-4">
            {syncConfig ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <FileSpreadsheet className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        {syncConfig.spreadsheetTitle}
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5">
                        工作表分頁：<span className="font-medium text-slate-900">{syncConfig.sheetName}</span>
                        <span className="mx-2 text-slate-300">|</span>
                        上次同步：
                        <span className="font-mono tabular-nums">
                          {syncConfig.lastSyncedAt
                            ? new Date(syncConfig.lastSyncedAt).toLocaleString('zh-TW')
                            : '尚未執行'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <a
                    href={syncConfig.spreadsheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
                  >
                    開啟試算表
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>

                {canEdit && (
                  <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleConfirmManualSync('bidirectional')}
                      disabled={!isOnline || !sheetsAccessToken || isSyncing}
                      className="inline-flex items-center gap-2 rounded-lg bg-blue-900 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                      {isSyncing ? '同步中...' : '立即雙向同步'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleConfirmManualSync('push')}
                      disabled={!isOnline || !sheetsAccessToken || isSyncing}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
                    >
                      僅推送至試算表
                    </button>
                    <button
                      type="button"
                      onClick={() => handleConfirmManualSync('pull')}
                      disabled={!isOnline || !sheetsAccessToken || isSyncing}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
                    >
                      僅從試算表拉取
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-5 text-sm text-slate-600">
                尚未綁定 Google 試算表。{isAdmin ? '請於下方貼上現有試算表連結，或一鍵建立標準客戶主檔。' : '請聯繫系統管理員設定同步目標試算表。'}
              </div>
            )}

            {/* Admin-only Link / Create Sheet Controls */}
            {isAdmin && (
              <div className="pt-2 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-800">
                    連結現有 Google 試算表或建立新檔（僅系統管理員）
                  </label>
                  <button
                    type="button"
                    onClick={handleCreateNewSheet}
                    disabled={!isOnline || !sheetsAccessToken}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-900 hover:text-blue-700 cursor-pointer disabled:opacity-40 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    一鍵建立標準客戶試算表
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <div className="relative flex-1">
                    <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={sheetInput}
                      onChange={(e) => setSheetInput(e.target.value)}
                      placeholder="貼上 Google 試算表網址或 Spreadsheet ID..."
                      className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleLoadSheet}
                    disabled={!isOnline || !sheetsAccessToken || !sheetInput.trim()}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
                  >
                    讀取工作表分頁
                  </button>
                </div>

                {loadedMeta && (
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-lg bg-blue-50/70 border border-blue-200 p-3.5">
                    <div className="flex-1 text-xs text-slate-800">
                      已選取：<span className="font-semibold">{loadedMeta.title}</span>
                    </div>
                    <select
                      value={selectedTab}
                      onChange={(e) => setSelectedTab(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                    >
                      {loadedMeta.sheets.map((s) => (
                        <option key={s.sheetId} value={s.title}>
                          分頁：{s.title}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleConfirmBindSheet}
                      className="rounded-lg bg-blue-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      確認綁定
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Auto-Sync Settings Column */}
          <div className="rounded-lg border border-slate-200 p-4 space-y-4 bg-white">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-semibold text-slate-900">自動雙向同步排程</div>
                <div className="text-xs text-slate-500 mt-0.5">背景定期與恢復連線時觸發</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={syncConfig?.autoSyncEnabled ?? false}
                disabled={!isAdmin || !syncConfig}
                onClick={() => handleToggleAutoSync(!(syncConfig?.autoSyncEnabled ?? false))}
                className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  syncConfig?.autoSyncEnabled ? 'bg-blue-900' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    syncConfig?.autoSyncEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                自動輪詢間隔
              </label>
              <select
                value={intervalSec}
                disabled={!isAdmin}
                onChange={async (e) => {
                  const nextVal = Number(e.target.value);
                  setIntervalSec(nextVal);
                  if (syncConfig && isAdmin) {
                    await onSaveSyncConfig({
                      ...syncConfig,
                      syncIntervalSeconds: nextVal,
                      updatedBy: actorUid,
                    });
                  }
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-700 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
              >
                <option value={30}>每 30 秒自動檢查</option>
                <option value={60}>每 1 分鐘自動檢查</option>
                <option value={300}>每 5 分鐘自動檢查</option>
              </select>
            </div>

            <div className="pt-3 border-t border-slate-100 text-xs text-slate-600 space-y-1.5 leading-relaxed">
              <div className="font-medium text-slate-800">雙向衝突判定原則</div>
              <p>
                採最新編輯時間優先（Last-Write-Wins）。無論於本機離線修改或由人員直接在試算表更新，較新時間戳的版本會自動覆蓋舊版。
              </p>
            </div>

            {!isAdmin && (
              <div className="flex items-center gap-1.5 text-xs text-slate-500 pt-1">
                <ShieldAlert className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                僅系統管理員可變更試算表綁定與排程
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Offline Pending Queue & Sync Audit Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Offline Pending Queue */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">離線與本機待同步佇列</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                尚未推送至 Google 試算表的本機建檔與編輯紀錄
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums font-semibold text-slate-700">
              {pendingMutations.length} 筆
            </span>
          </div>

          {pendingMutations.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              目前沒有待同步的離線資料，所有本機輸入均已完成同步。
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {pendingMutations.map((m) => (
                <div key={m.customerId} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 truncate">
                      {m.customerSnapshot.name}
                    </div>
                    <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      {m.customerSnapshot.phone} ·{' '}
                      {m.action === 'create' ? '離線新增' : m.action === 'delete' ? '封存/刪除' : '資料更新'}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 shrink-0">
                    <Clock className="w-3.5 h-3.5 text-amber-600" />
                    待同步
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Sync Audit Logs */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">試算表同步稽核紀錄</h3>
            <p className="text-xs text-slate-500 mt-0.5">最近雙向更新與時間戳衝突處理結果</p>
          </div>

          {syncLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">尚無同步執行紀錄。</div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {syncLogs.map((log) => (
                <div key={log.id} className="px-5 py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-900">
                      {log.executedByName} ·{' '}
                      {log.direction === 'bidirectional'
                        ? '雙向同步'
                        : log.direction === 'push'
                          ? '推送寫入'
                          : '拉取更新'}
                    </span>
                    <span className="font-mono tabular-nums text-slate-500">
                      推送 {log.pushedCount} / 拉取 {log.pulledCount} / 衝突 {log.conflictCount}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{log.summary}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
