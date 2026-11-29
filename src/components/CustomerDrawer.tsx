import React, { useEffect, useState } from 'react';
import { Archive, Plus, RotateCcw, Save, Trash2, WifiOff, X } from 'lucide-react';
import {
  BLUEPRINT_LIMITS,
  DEFAULT_TAG_SUGGESTIONS,
  type Customer,
  sanitizeTags,
} from '../types';

interface CustomerDrawerProps {
  open: boolean;
  customer: Customer | null;
  canEdit: boolean;
  canDelete: boolean;
  isOnline: boolean;
  saving: boolean;
  onClose: () => void;
  onSave: (data: {
    name: string;
    phone: string;
    address: string;
    email: string;
    tags: string[];
    notes: string;
  }) => Promise<void>;
  onArchiveToggle?: (customer: Customer) => void;
  onHardDelete?: (customer: Customer) => void;
}

export const CustomerDrawer: React.FC<CustomerDrawerProps> = ({
  open,
  customer,
  canEdit,
  canDelete,
  isOnline,
  saving,
  onClose,
  onSave,
  onArchiveToggle,
  onHardDelete,
}) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [email, setEmail] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [customTag, setCustomTag] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (open) {
      setName(customer?.name || '');
      setPhone(customer?.phone || '');
      setAddress(customer?.address || '');
      setEmail(customer?.email || '');
      setTags(customer?.tags || []);
      setNotes(customer?.notes || '');
      setCustomTag('');
      setFormError('');
    }
  }, [open, customer]);

  if (!open) return null;

  const isEditing = !!customer;

  const handleToggleTag = (tag: string) => {
    if (!canEdit) return;
    if (tags.includes(tag)) {
      setTags(tags.filter((t) => t !== tag));
    } else if (tags.length < BLUEPRINT_LIMITS.TAGS_MAX_COUNT) {
      setTags(sanitizeTags([...tags, tag]));
    }
  };

  const handleAddCustomTag = () => {
    if (!canEdit) return;
    const trimmed = customTag.trim().slice(0, BLUEPRINT_LIMITS.TAG_MAX_LEN);
    if (!trimmed) return;
    if (tags.length >= BLUEPRINT_LIMITS.TAGS_MAX_COUNT) {
      setFormError(`每位客戶最多可設定 ${BLUEPRINT_LIMITS.TAGS_MAX_COUNT} 個消費標籤。`);
      return;
    }
    setTags(sanitizeTags([...tags, trimmed]));
    setCustomTag('');
    setFormError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;

    const cleanName = name.trim();
    const cleanPhone = phone.trim();
    if (!cleanName) {
      setFormError('請輸入客戶姓名。');
      return;
    }
    if (!cleanPhone) {
      setFormError('請輸入手機或聯絡電話。');
      return;
    }

    setFormError('');
    await onSave({
      name: cleanName,
      phone: cleanPhone,
      address: address.trim(),
      email: email.trim(),
      tags,
      notes: notes.trim(),
    });
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/30" role="dialog" aria-modal="true">
      <div className="w-full max-w-lg bg-white h-full border-l border-slate-200 flex flex-col shadow-xl">
        {/* Drawer Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {isEditing ? (canEdit ? '編輯客戶資料' : '檢視客戶資料') : '新增客戶建檔'}
            </h2>
            {customer && (
              <p className="text-xs text-slate-500 font-mono mt-0.5 tabular-nums">
                編號 {customer.id}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉面板"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Offline / Read-Only Notices */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {!isOnline && (
            <div className="flex items-start gap-2.5 rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
              <WifiOff className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span className="leading-relaxed">
                目前處於離線狀態。您仍可正常輸入與儲存客戶資料，系統會將變更暫存於本機佇列，恢復連線後自動同步至雲端與 Google 試算表。
              </span>
            </div>
          )}

          {!canEdit && (
            <div className="rounded-lg bg-slate-100 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700">
              唯讀檢視模式：您的角色權限僅供查閱客戶資料，無法進行新增或修改。
            </div>
          )}

          {formError && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
              {formError}
            </div>
          )}

          <form id="customer-drawer-form" onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  客戶姓名 <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={BLUEPRINT_LIMITS.NAME_MAX}
                  disabled={!canEdit || saving}
                  placeholder="例：林小美"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  手機號碼 <span className="text-red-600">*</span>
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  maxLength={BLUEPRINT_LIMITS.PHONE_MAX}
                  disabled={!canEdit || saving}
                  placeholder="例：0912-345-678"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                聯絡地址
              </label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                maxLength={BLUEPRINT_LIMITS.ADDRESS_MAX}
                disabled={!canEdit || saving}
                placeholder="例：台北市信義區忠孝東路五段 100 號"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                電子郵件（選填）
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                maxLength={BLUEPRINT_LIMITS.EMAIL_MAX}
                disabled={!canEdit || saving}
                placeholder="例：customer@example.com"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>

            {/* Consumption Tags */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-slate-700">
                  消費標籤（最多 {BLUEPRINT_LIMITS.TAGS_MAX_COUNT} 個）
                </label>
                <span className="text-xs text-slate-400 font-mono tabular-nums">
                  {tags.length}/{BLUEPRINT_LIMITS.TAGS_MAX_COUNT}
                </span>
              </div>

              {tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-2.5">
                  {tags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      disabled={!canEdit || saving}
                      onClick={() => handleToggleTag(tag)}
                      className="inline-flex items-center gap-1 rounded-md bg-blue-50 border border-blue-200 px-2.5 py-1 text-xs font-medium text-blue-900 hover:bg-blue-100 transition-colors cursor-pointer disabled:cursor-default"
                    >
                      <span>{tag}</span>
                      {canEdit && <X className="w-3 h-3 text-blue-700" />}
                    </button>
                  ))}
                </div>
              )}

              {canEdit && (
                <>
                  <div className="flex gap-2 mb-2.5">
                    <input
                      type="text"
                      value={customTag}
                      onChange={(e) => setCustomTag(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomTag();
                        }
                      }}
                      maxLength={BLUEPRINT_LIMITS.TAG_MAX_LEN}
                      disabled={saving}
                      placeholder="輸入自訂消費標籤後按新增"
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomTag}
                      disabled={saving || !customTag.trim()}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      加入標籤
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {DEFAULT_TAG_SUGGESTIONS.filter((t) => !tags.includes(t)).map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => handleToggleTag(suggestion)}
                        disabled={saving || tags.length >= BLUEPRINT_LIMITS.TAGS_MAX_COUNT}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-600 hover:border-slate-300 hover:text-slate-900 transition-colors cursor-pointer disabled:opacity-40"
                      >
                        + {suggestion}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                客戶備註與偏好紀錄
              </label>
              <textarea
                rows={4}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={BLUEPRINT_LIMITS.NOTES_MAX}
                disabled={!canEdit || saving}
                placeholder="記錄客戶消費偏好、寄送習慣或門市聯繫備忘..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>

            {customer && (
              <div className="pt-3 border-t border-slate-100 text-xs text-slate-500 space-y-1">
                <div>建立人員：{customer.createdByName || '團隊成員'}</div>
                <div>
                  最後更新：{customer.updatedByName || '團隊成員'} ·{' '}
                  <span className="font-mono tabular-nums">
                    {new Date(customer.clientUpdatedAt).toLocaleString('zh-TW')}
                  </span>
                </div>
              </div>
            )}
          </form>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          {isEditing && canDelete && customer ? (
            <div className="flex items-center gap-2">
              {onArchiveToggle && (
                <button
                  type="button"
                  onClick={() => onArchiveToggle(customer)}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {customer.isDeleted ? (
                    <>
                      <RotateCcw className="w-3.5 h-3.5" />
                      還原客戶
                    </>
                  ) : (
                    <>
                      <Archive className="w-3.5 h-3.5" />
                      封存
                    </>
                  )}
                </button>
              )}
              {customer.isDeleted && onHardDelete && (
                <button
                  type="button"
                  onClick={() => onHardDelete(customer)}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-100 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  永久刪除
                </button>
              )}
            </div>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              {canEdit ? '取消' : '關閉'}
            </button>
            {canEdit && (
              <button
                type="submit"
                form="customer-drawer-form"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-900 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                {saving ? '儲存中...' : isOnline ? '儲存建檔' : '離線暫存'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
