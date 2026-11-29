import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  CheckCircle2,
  Clock,
  Download,
  Plus,
  Search,
  UserPlus,
} from 'lucide-react';
import type { Customer } from '../types';

interface CustomerDirectoryProps {
  customers: Customer[];
  pendingCustomerIds: Set<string>;
  loading: boolean;
  canEdit: boolean;
  isAdmin: boolean;
  onCreateNew: () => void;
  onSelectCustomer: (customer: Customer) => void;
}

type ViewFilter = 'active' | 'pending' | 'archived';
type SortKey = 'updated' | 'name';

export const CustomerDirectory: React.FC<CustomerDirectoryProps> = ({
  customers,
  pendingCustomerIds,
  loading,
  canEdit,
  isAdmin,
  onCreateNew,
  onSelectCustomer,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [viewFilter, setViewFilter] = useState<ViewFilter>('active');
  const [selectedTag, setSelectedTag] = useState<string>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('updated');

  const activeCustomers = useMemo(
    () => customers.filter((c) => !c.isDeleted),
    [customers]
  );

  const archivedCustomers = useMemo(
    () => customers.filter((c) => c.isDeleted),
    [customers]
  );

  const pendingCustomers = useMemo(
    () =>
      activeCustomers.filter(
        (c) => pendingCustomerIds.has(c.id) || c.hasPendingWrites
      ),
    [activeCustomers, pendingCustomerIds]
  );

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of activeCustomers) {
      for (const t of c.tags) {
        counts.set(t, (counts.get(t) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([tag]) => tag);
  }, [activeCustomers]);

  const recentCount = useMemo(() => {
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return activeCustomers.filter((c) => Date.parse(c.clientUpdatedAt) >= sevenDaysAgo).length;
  }, [activeCustomers]);

  const filteredCustomers = useMemo(() => {
    let base =
      viewFilter === 'archived'
        ? archivedCustomers
        : viewFilter === 'pending'
          ? pendingCustomers
          : activeCustomers;

    if (selectedTag !== 'ALL') {
      base = base.filter((c) => c.tags.includes(selectedTag));
    }

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      base = base.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          c.address.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q) ||
          c.notes.toLowerCase().includes(q) ||
          c.tags.some((t) => t.toLowerCase().includes(q))
      );
    }

    return [...base].sort((a, b) => {
      if (sortKey === 'name') {
        return a.name.localeCompare(b.name, 'zh-Hant');
      }
      return Date.parse(b.clientUpdatedAt) - Date.parse(a.clientUpdatedAt);
    });
  }, [
    viewFilter,
    archivedCustomers,
    pendingCustomers,
    activeCustomers,
    selectedTag,
    searchQuery,
    sortKey,
  ]);

  const handleExportCsv = () => {
    const headers = ['客戶編號', '姓名', '手機號碼', '聯絡地址', '消費標籤', '電子郵件', '備註', '最後更新時間'];
    const escapeCell = (val: string) => `"${(val || '').replace(/"/g, '""')}"`;
    const rows = filteredCustomers.map((c) => [
      escapeCell(c.id),
      escapeCell(c.name),
      escapeCell(c.phone),
      escapeCell(c.address),
      escapeCell(c.tags.join(' / ')),
      escapeCell(c.email),
      escapeCell(c.notes),
      escapeCell(c.clientUpdatedAt),
    ]);
    const csv = '\uFEFF' + [headers.map(escapeCell).join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `clientsync-customers-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip — Single flat white container with hairline vertical dividers */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">有效客戶總數</div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {activeCustomers.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">零售與個人建檔名錄</div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">近七日異動筆數</div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {recentCount}
          </div>
          <div className="mt-1 text-xs text-slate-500">包含線上與離線建檔</div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">待同步至試算表</div>
          <div
            className={`mt-1.5 text-2xl font-semibold font-mono tabular-nums ${
              pendingCustomers.length > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {pendingCustomers.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {pendingCustomers.length > 0 ? '連線與授權後自動推送' : '本機與雲端資料一致'}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">活躍消費標籤</div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {allTags.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">支援快速分群篩選</div>
        </div>
      </div>

      {/* Main Directory Table Container */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Toolbar */}
        <div className="p-4 border-b border-slate-200 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            {/* Search Box */}
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜尋姓名、手機、地址、消費標籤..."
                className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              {/* View Segmented Control */}
              <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => setViewFilter('active')}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    viewFilter === 'active'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  全部客戶 ({activeCustomers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setViewFilter('pending')}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    viewFilter === 'pending'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  待同步 ({pendingCustomers.length})
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setViewFilter('archived')}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      viewFilter === 'archived'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    已封存 ({archivedCustomers.length})
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setSortKey(sortKey === 'updated' ? 'name' : 'updated')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <ArrowUpDown className="w-3.5 h-3.5 text-slate-500" />
                {sortKey === 'updated' ? '依更新時間排序' : '依姓名筆劃排序'}
              </button>

              <button
                type="button"
                onClick={handleExportCsv}
                disabled={filteredCustomers.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-slate-500" />
                匯出 CSV
              </button>
            </div>
          </div>

          {/* Consumption Tag Filter Buttons */}
          {allTags.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <span className="text-xs text-slate-500 shrink-0 mr-1">消費標籤篩選：</span>
              <button
                type="button"
                onClick={() => setSelectedTag('ALL')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  selectedTag === 'ALL'
                    ? 'bg-blue-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                }`}
              >
                全部標籤
              </button>
              {allTags.slice(0, 12).map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSelectedTag(selectedTag === tag ? 'ALL' : tag)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    selectedTag === tag
                      ? 'bg-blue-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                  }`}
                >
                  {tag}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Data Grid */}
        {loading ? (
          <div className="divide-y divide-slate-100">
            {[1, 2, 3, 4, 5].map((row) => (
              <div key={row} className="px-5 py-3.5 flex items-center gap-4 animate-pulse">
                <div className="h-4 w-24 bg-slate-200 rounded" />
                <div className="h-4 w-28 bg-slate-100 rounded" />
                <div className="h-4 flex-1 bg-slate-100 rounded" />
                <div className="h-4 w-32 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        ) : filteredCustomers.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <div className="mx-auto w-11 h-11 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 mb-3">
              <UserPlus className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-semibold text-slate-900">
              {searchQuery || selectedTag !== 'ALL' || viewFilter !== 'active'
                ? '找不到符合條件的客戶資料'
                : '尚無客戶建檔紀錄'}
            </h3>
            <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
              {searchQuery || selectedTag !== 'ALL'
                ? '請嘗試調整搜尋關鍵字或切換消費標籤篩選條件。'
                : '點擊下方按鈕新增第一位個人/零售客戶，或前往「試算表同步」從 Google 試算表匯入現有資料。'}
            </p>
            {canEdit && viewFilter === 'active' && !searchQuery && selectedTag === 'ALL' && (
              <button
                type="button"
                onClick={onCreateNew}
                className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-900 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                新增第一位客戶
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4 whitespace-nowrap">姓名</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">手機號碼</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">聯絡地址</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">消費標籤</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">同步狀態</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">最後更新時間</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredCustomers.map((c) => {
                  const isPending = pendingCustomerIds.has(c.id) || !!c.hasPendingWrites;
                  return (
                    <tr
                      key={c.id}
                      onClick={() => onSelectCustomer(c)}
                      className="hover:bg-slate-50 transition-colors cursor-pointer group"
                    >
                      <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                        <span className="group-hover:text-blue-900 transition-colors">
                          {c.name}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {c.phone}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 max-w-xs truncate">
                        {c.address || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 max-w-xs truncate">
                        {c.tags.length > 0 ? c.tags.join(' · ') : '無標籤'}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        {isPending ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800">
                            <Clock className="w-3.5 h-3.5 text-amber-600" />
                            待同步
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            已同步
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {new Date(c.clientUpdatedAt).toLocaleString('zh-TW', {
                          month: '2-digit',
                          day: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
