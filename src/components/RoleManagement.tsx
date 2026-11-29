import React, { useState } from 'react';
import { Check, Lock, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import {
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  type RoleInvite,
  type UserRoleRecord,
  type UserRoleTier,
} from '../types';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../services/firebase';

interface RoleManagementProps {
  currentUserEmail: string;
  currentRole: UserRoleTier;
  isAdmin: boolean;
  userRoles: UserRoleRecord[];
  roleInvites: RoleInvite[];
  onInviteMember: (payload: { email: string; displayName: string; role: UserRoleTier }) => Promise<void>;
  onUpdateMemberRole: (uid: string, nextRole: UserRoleTier) => Promise<void>;
  onDeleteInvite: (inviteKey: string) => Promise<void>;
  onDeleteMemberRole: (uid: string) => Promise<void>;
  onRequestConfirmAction: (opts: {
    title: string;
    description: string;
    confirmLabel: string;
    variant?: 'primary' | 'danger';
    onConfirm: () => Promise<void>;
  }) => void;
}

const PERMISSION_MATRIX = [
  { capability: '瀏覽與搜尋客戶名錄', admin: true, editor: true, viewer: true },
  { capability: '線上與離線新增客戶建檔', admin: true, editor: true, viewer: false },
  { capability: '修改客戶資料與消費標籤', admin: true, editor: true, viewer: false },
  { capability: '執行 Google 試算表雙向同步', admin: true, editor: true, viewer: false },
  { capability: '封存或永久刪除客戶檔案', admin: true, editor: false, viewer: false },
  { capability: '連結與變更 Google 試算表設定', admin: true, editor: false, viewer: false },
  { capability: '新增與管理團隊三級角色權限', admin: true, editor: false, viewer: false },
];

export const RoleManagement: React.FC<RoleManagementProps> = ({
  currentUserEmail,
  currentRole,
  isAdmin,
  userRoles,
  roleInvites,
  onInviteMember,
  onUpdateMemberRole,
  onDeleteInvite,
  onDeleteMemberRole,
  onRequestConfirmAction,
}) => {
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRoleTier>('editor');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    const cleanEmail = inviteEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg('請輸入有效的 Google 帳號電子郵件。');
      return;
    }

    setErrorMsg('');
    setFeedback('');
    setSubmitting(true);
    try {
      await onInviteMember({
        email: cleanEmail,
        displayName: inviteName.trim() || cleanEmail.split('@')[0],
        role: inviteRole,
      });
      setInviteEmail('');
      setInviteName('');
      setFeedback(`已指派 ${cleanEmail} 為「${ROLE_LABELS[inviteRole]}」。`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '指派成員權限失敗。');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Current User Role Summary */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-900 shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs text-slate-500">您目前的登入帳號與權限等級</div>
            <div className="text-base font-semibold text-slate-900 mt-0.5">
              {ROLE_LABELS[currentRole]} · <span className="font-normal text-slate-600">{currentUserEmail}</span>
            </div>
            <p className="text-xs text-slate-500 mt-1">{ROLE_DESCRIPTIONS[currentRole]}</p>
          </div>
        </div>
      </div>

      {/* Admin Member & Invite Controls */}
      {isAdmin ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Invite Form */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">新增或預先指派成員權限</h3>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                輸入團隊成員的 Google 信箱並選擇角色，成員首次登入系統時將自動套用對應權限。
              </p>
            </div>

            {errorMsg && (
              <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800">
                {errorMsg}
              </div>
            )}
            {feedback && (
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
                {feedback}
              </div>
            )}

            <form onSubmit={handleInviteSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  成員 Google 電子郵件 <span className="text-red-600">*</span>
                </label>
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="colleague@gmail.com"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  顯示名稱（選填）
                </label>
                <input
                  type="text"
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="例：王業務"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  指派權限等級
                </label>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as UserRoleTier)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                >
                  <option value="editor">業務編輯員（可建檔與同步）</option>
                  <option value="viewer">唯讀檢視者（僅供查詢瀏覽）</option>
                  <option value="admin">系統管理員（完整控制權）</option>
                </select>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-900 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 transition-colors cursor-pointer disabled:opacity-50"
              >
                <UserPlus className="w-4 h-4" />
                {submitting ? '指派中...' : '儲存成員指派'}
              </button>
            </form>
          </div>

          {/* Active Team Members & Pending Invites */}
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">團隊成員權限清單</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  已登入成員 {userRoles.length} 位 · 待登入預先授權 {roleInvites.length} 筆
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4">成員</th>
                    <th className="py-2.5 px-4">狀態</th>
                    <th className="py-2.5 px-4">角色權限</th>
                    <th className="py-2.5 px-4 text-right">管理</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {userRoles.map((member) => {
                    const isPrimaryOwner =
                      member.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
                    return (
                      <tr key={member.uid} className="hover:bg-slate-50">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{member.displayName}</div>
                          <div className="text-xs text-slate-500">{member.email}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-emerald-700 font-medium whitespace-nowrap">
                          已啟用
                        </td>
                        <td className="py-3 px-4">
                          <select
                            value={member.role}
                            disabled={isPrimaryOwner}
                            onChange={(e) => {
                              const nextRole = e.target.value as UserRoleTier;
                              onRequestConfirmAction({
                                title: '變更成員角色權限',
                                description: `確定將 ${member.displayName}（${member.email}）的權限調整為「${ROLE_LABELS[nextRole]}」嗎？`,
                                confirmLabel: '確認變更',
                                onConfirm: () => onUpdateMemberRole(member.uid, nextRole),
                              });
                            }}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-700 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                          >
                            <option value="admin">系統管理員</option>
                            <option value="editor">業務編輯員</option>
                            <option value="viewer">唯讀檢視者</option>
                          </select>
                        </td>
                        <td className="py-3 px-4 text-right">
                          {isPrimaryOwner ? (
                            <span className="text-xs text-slate-400">主管理員</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                onRequestConfirmAction({
                                  title: '移除成員權限',
                                  description: `移除後，${member.email} 將降回預設受限狀態，確定移除嗎？`,
                                  confirmLabel: '確認移除',
                                  variant: 'danger',
                                  onConfirm: () => onDeleteMemberRole(member.uid),
                                })
                              }
                              className="inline-flex items-center gap-1 text-xs text-red-700 hover:text-red-900 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              移除
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}

                  {roleInvites.map((invite) => (
                    <tr key={invite.inviteKey} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{invite.displayName}</div>
                        <div className="text-xs text-slate-500">{invite.email}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-amber-800 font-medium whitespace-nowrap">
                        待首次登入啟用
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-slate-700">
                        {ROLE_LABELS[invite.role]}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            onRequestConfirmAction({
                              title: '撤銷權限指派',
                              description: `確定撤銷對 ${invite.email} 的「${ROLE_LABELS[invite.role]}」預先指派嗎？`,
                              confirmLabel: '確認撤銷',
                              variant: 'danger',
                              onConfirm: () => onDeleteInvite(invite.inviteKey),
                            })
                          }
                          className="inline-flex items-center gap-1 text-xs text-red-700 hover:text-red-900 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          撤銷
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex items-center gap-3 text-sm text-slate-600">
          <Lock className="w-4 h-4 text-slate-400 shrink-0" />
          團隊成員名單與角色指派僅限系統管理員檢視及調整，如需提升權限請聯繫管理員。
        </div>
      )}

      {/* 3-Tier Permission Matrix */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">三級權限矩陣總覽</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            所有權限同時受前端介面與 Firestore 雲端安全規則雙重強制驗證
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-5">功能項目</th>
                <th className="py-2.5 px-5 text-center">系統管理員 (Admin)</th>
                <th className="py-2.5 px-5 text-center">業務編輯員 (Editor)</th>
                <th className="py-2.5 px-5 text-center">唯讀檢視者 (Viewer)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {PERMISSION_MATRIX.map((row) => (
                <tr key={row.capability}>
                  <td className="py-2.5 px-5 text-slate-800">{row.capability}</td>
                  <td className="py-2.5 px-5 text-center">
                    {row.admin ? (
                      <Check className="w-4 h-4 text-emerald-600 mx-auto" />
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                  <td className="py-2.5 px-5 text-center">
                    {row.editor ? (
                      <Check className="w-4 h-4 text-emerald-600 mx-auto" />
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                  <td className="py-2.5 px-5 text-center">
                    {row.viewer ? (
                      <Check className="w-4 h-4 text-emerald-600 mx-auto" />
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
