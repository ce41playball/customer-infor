import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  CheckCircle2,
  FileSpreadsheet,
  LogOut,
  Menu,
  Plus,
  RefreshCw,
  Shield,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import { ConfirmDialog, type ConfirmDialogProps } from './components/ConfirmDialog';
import { CustomerDirectory } from './components/CustomerDirectory';
import { CustomerDrawer } from './components/CustomerDrawer';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RoleManagement } from './components/RoleManagement';
import { SyncCenter } from './components/SyncCenter';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  OperationType,
  authorizeGoogleSheets,
  clearSheetsAccessToken,
  db,
  getSheetsAccessToken,
  handleFirestoreError,
  logoutWorkspace,
  signInWorkspace,
  subscribeAuthState,
  testFirestoreConnection,
} from './services/firebase';
import {
  enqueuePendingMutation,
  getAllPendingMutations,
} from './services/offlineQueue';
import { runBidirectionalSync } from './services/sheetsSync';
import {
  BLUEPRINT_LIMITS,
  ROLE_LABELS,
  type Customer,
  type PendingMutation,
  type RoleInvite,
  type SyncConfig,
  type SyncLog,
  type UserRoleRecord,
  type UserRoleTier,
  sanitizeCustomerInput,
  toInviteKey,
} from './types';

type ActiveTab = 'customers' | 'sync' | 'roles';

interface ToastState {
  type: 'success' | 'info' | 'error';
  message: string;
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');

  const [role, setRole] = useState<UserRoleTier>('viewer');
  const [roleResolved, setRoleResolved] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>('customers');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customersLoading, setCustomersLoading] = useState(true);
  const [syncConfig, setSyncConfig] = useState<SyncConfig | null>(null);
  const [syncLogs, setSyncLogs] = useState<SyncLog[]>([]);
  const [userRoles, setUserRoles] = useState<UserRoleRecord[]>([]);
  const [roleInvites, setRoleInvites] = useState<RoleInvite[]>([]);
  const [pendingMutations, setPendingMutations] = useState<PendingMutation[]>([]);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [savingCustomer, setSavingCustomer] = useState(false);

  const [sheetsAccessToken, setSheetsAccessToken] = useState<string | null>(null);
  const [sheetsAuthorizedEmail, setSheetsAuthorizedEmail] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  const [toast, setToast] = useState<ToastState | null>(null);
  const [fatalError, setFatalError] = useState<Error | null>(null);

  const [confirmState, setConfirmState] = useState<Omit<ConfirmDialogProps, 'open' | 'onCancel'> | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  const isSyncingRef = useRef(false);
  const wasOfflineRef = useRef(!isOnline);

  if (fatalError) {
    throw fatalError;
  }

  const showToast = useCallback((type: ToastState['type'], message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  const refreshPendingQueue = useCallback(async () => {
    const items = await getAllPendingMutations();
    setPendingMutations(items);
  }, []);

  // Test Firestore connection on boot
  useEffect(() => {
    testFirestoreConnection();
    refreshPendingQueue();
  }, [refreshPendingQueue]);

  // Subscribe to Firebase Auth state
  useEffect(() => {
    const unsubscribe = subscribeAuthState(async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setRole('viewer');
        setRoleResolved(false);
        setCustomers([]);
        setUserRoles([]);
        setRoleInvites([]);
        setSyncConfig(null);
        setSyncLogs([]);
        setSheetsAccessToken(null);
        setSheetsAuthorizedEmail(null);
      }
    });
    return () => unsubscribe();
  }, []);

  // Resolve and subscribe to current user's RBAC role
  useEffect(() => {
    if (!user) return;
    let active = true;
    const userEmail = (user.email || '').trim().toLowerCase();
    const isBootstrapped = userEmail === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

    const ensureRoleDoc = async () => {
      const roleRef = doc(db, 'user_roles', user.uid);
      try {
        const snap = await getDoc(roleRef);
        if (!snap.exists()) {
          let targetRole: UserRoleTier = isBootstrapped ? 'admin' : 'viewer';
          const invKey = toInviteKey(userEmail);
          if (!isBootstrapped && userEmail) {
            try {
              const invSnap = await getDoc(doc(db, 'role_invites', invKey));
              if (invSnap.exists()) {
                const invData = invSnap.data() as RoleInvite;
                if (invData.email === userEmail) {
                  targetRole = invData.role;
                }
              }
            } catch {
              // ignore if no invite exists
            }
          }

          await setDoc(roleRef, {
            uid: user.uid,
            email: userEmail,
            displayName: (user.displayName || userEmail.split('@')[0] || '成員').slice(
              0,
              BLUEPRINT_LIMITS.NAME_MAX
            ),
            role: targetRole,
            updatedBy: user.uid,
            updatedAt: serverTimestamp(),
          });

          if (!isBootstrapped && targetRole !== 'viewer') {
            try {
              await deleteDoc(doc(db, 'role_invites', invKey));
            } catch {
              // ignore cleanup error
            }
          }
        }
        if (active && isBootstrapped) {
          setRole('admin');
          setRoleResolved(true);
        }
      } catch (err) {
        console.warn('Role initialization deferred or failed:', err);
        if (active && isBootstrapped) {
          setRole('admin');
          setRoleResolved(true);
        }
      }
    };

    const unsubRole = onSnapshot(
      doc(db, 'user_roles', user.uid),
      (snap) => {
        if (!active) return;
        if (isBootstrapped) {
          setRole('admin');
          setRoleResolved(true);
        } else if (snap.exists()) {
          const data = snap.data() as UserRoleRecord;
          setRole(data.role || 'viewer');
          setRoleResolved(true);
        } else {
          // Wait for ensureRoleDoc() to finish creating user_roles/{uid}
          setRoleResolved(false);
        }
      },
      (err) => {
        if (!active) return;
        if (isBootstrapped) {
          setRole('admin');
          setRoleResolved(true);
        } else {
          try {
            handleFirestoreError(err, OperationType.GET, `user_roles/${user.uid}`);
          } catch (wrapped) {
            setFatalError(wrapped as Error);
          }
        }
      }
    );

    ensureRoleDoc();

    return () => {
      active = false;
      unsubRole();
    };
  }, [user]);

  // Subscribe to Customers, SyncConfig, and SyncLogs once authenticated & role resolved
  useEffect(() => {
    if (!user || !roleResolved) return;
    setCustomersLoading(true);

    const unsubCustomers = onSnapshot(
      collection(db, 'customers'),
      { includeMetadataChanges: true },
      (snapshot) => {
        const list: Customer[] = snapshot.docs.map((d) => {
          const data = d.data() as Omit<Customer, 'hasPendingWrites'>;
          return {
            ...data,
            id: data.id || d.id,
            tags: Array.isArray(data.tags) ? data.tags : [],
            hasPendingWrites: d.metadata.hasPendingWrites,
          };
        });
        setCustomers(list);
        setCustomersLoading(false);
      },
      (err) => {
        setCustomersLoading(false);
        try {
          handleFirestoreError(err, OperationType.LIST, 'customers');
        } catch (wrapped) {
          setFatalError(wrapped as Error);
        }
      }
    );

    const unsubConfig = onSnapshot(
      doc(db, 'app_settings', 'sheets_sync'),
      (snap) => {
        if (snap.exists()) {
          setSyncConfig(snap.data() as SyncConfig);
        } else {
          setSyncConfig(null);
        }
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, 'app_settings/sheets_sync');
        } catch (wrapped) {
          setFatalError(wrapped as Error);
        }
      }
    );

    const logsQuery = query(
      collection(db, 'sync_logs'),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const unsubLogs = onSnapshot(
      logsQuery,
      (snap) => {
        const list: SyncLog[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SyncLog, 'id'>),
        }));
        setSyncLogs(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'sync_logs');
        } catch (wrapped) {
          setFatalError(wrapped as Error);
        }
      }
    );

    return () => {
      unsubCustomers();
      unsubConfig();
      unsubLogs();
    };
  }, [user, roleResolved]);

  // Admin-only listeners for user_roles and role_invites
  useEffect(() => {
    if (!user || !roleResolved || role !== 'admin') {
      setUserRoles([]);
      setRoleInvites([]);
      return;
    }

    const unsubRoles = onSnapshot(
      collection(db, 'user_roles'),
      (snap) => {
        setUserRoles(snap.docs.map((d) => d.data() as UserRoleRecord));
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'user_roles');
        } catch (wrapped) {
          setFatalError(wrapped as Error);
        }
      }
    );

    const unsubInvites = onSnapshot(
      collection(db, 'role_invites'),
      (snap) => {
        setRoleInvites(snap.docs.map((d) => d.data() as RoleInvite));
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'role_invites');
        } catch (wrapped) {
          setFatalError(wrapped as Error);
        }
      }
    );

    return () => {
      unsubRoles();
      unsubInvites();
    };
  }, [user, roleResolved, role]);

  const isAdmin = role === 'admin';
  const canEdit = role === 'admin' || role === 'editor';

  const pendingCustomerIds = useMemo(
    () => new Set(pendingMutations.map((m) => m.customerId)),
    [pendingMutations]
  );

  const handleSignIn = async () => {
    setAuthError('');
    setSigningIn(true);
    try {
      await signInWorkspace();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : '登入失敗，請重試。');
    } finally {
      setSigningIn(false);
    }
  };

  const handleAuthorizeSheets = async () => {
    try {
      const res = await authorizeGoogleSheets();
      setSheetsAccessToken(res.accessToken);
      setSheetsAuthorizedEmail(res.email);
      showToast('success', 'Google 試算表授權成功，已啟用自動同步連線。');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Google 試算表授權失敗。');
    }
  };

  const executeSync = useCallback(
    async (direction: 'bidirectional' | 'push' | 'pull' = 'bidirectional', silent = false) => {
      if (!user || !syncConfig || !isOnline || !canEdit) return;
      const token = getSheetsAccessToken() || sheetsAccessToken;
      if (!token) return;
      if (isSyncingRef.current) return;

      isSyncingRef.current = true;
      setIsSyncing(true);
      try {
        const result = await runBidirectionalSync({
          accessToken: token,
          config: syncConfig,
          localCustomers: customers,
          actor: {
            uid: user.uid,
            displayName: user.displayName || user.email || '團隊成員',
            isAdmin,
          },
          direction,
        });
        await refreshPendingQueue();
        if (!silent || result.pushedCount > 0 || result.pulledCount > 0) {
          showToast('success', result.summary);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '試算表同步失敗';
        if (msg.startsWith('AUTH_EXPIRED:')) {
          clearSheetsAccessToken();
          setSheetsAccessToken(null);
          showToast('error', 'Google 試算表授權已逾時，請點擊「授權連結 Google 試算表」重新認證。');
        } else if (!silent) {
          showToast('error', msg);
        }
      } finally {
        isSyncingRef.current = false;
        setIsSyncing(false);
      }
    },
    [user, syncConfig, isOnline, canEdit, sheetsAccessToken, customers, isAdmin, refreshPendingQueue, showToast]
  );

  // Automatic Sync: on reconnect from offline, and periodic polling when enabled
  useEffect(() => {
    const cameBackOnline = wasOfflineRef.current && isOnline;
    wasOfflineRef.current = !isOnline;

    if (!isOnline || !syncConfig?.autoSyncEnabled || !sheetsAccessToken || !canEdit) {
      return;
    }

    if (cameBackOnline && pendingMutations.length > 0) {
      executeSync('bidirectional', false);
    }

    const intervalMs = Math.max(10, syncConfig.syncIntervalSeconds || 60) * 1000;
    const timer = setInterval(() => {
      executeSync('bidirectional', true);
    }, intervalMs);

    return () => clearInterval(timer);
  }, [
    isOnline,
    syncConfig?.autoSyncEnabled,
    syncConfig?.syncIntervalSeconds,
    sheetsAccessToken,
    canEdit,
    pendingMutations.length,
    executeSync,
  ]);

  const handleSaveCustomer = async (formData: {
    name: string;
    phone: string;
    address: string;
    email: string;
    tags: string[];
    notes: string;
  }) => {
    if (!user || !canEdit) return;
    setSavingCustomer(true);
    try {
      const actor = {
        uid: user.uid,
        displayName: user.displayName || user.email || '團隊成員',
      };
      const sanitized = sanitizeCustomerInput(formData, actor, editingCustomer || undefined);
      const action: 'create' | 'update' = editingCustomer ? 'update' : 'create';

      // Always record into IndexedDB pending queue first for offline resilience & Sheets tracking
      await enqueuePendingMutation({
        customerId: sanitized.id,
        action,
        customerSnapshot: sanitized,
        clientUpdatedAt: sanitized.clientUpdatedAt,
        queuedAt: new Date().toISOString(),
      });
      await refreshPendingQueue();

      // Write to Firestore (works both online & offline via persistentLocalCache!)
      const docRef = doc(db, 'customers', sanitized.id);
      if (editingCustomer) {
        const updatePromise = updateDoc(docRef, {
          name: sanitized.name,
          phone: sanitized.phone,
          address: sanitized.address,
          email: sanitized.email,
          tags: sanitized.tags,
          notes: sanitized.notes,
          clientUpdatedAt: sanitized.clientUpdatedAt,
          updatedBy: sanitized.updatedBy,
          updatedByName: sanitized.updatedByName,
          updatedAt: serverTimestamp(),
        });
        if (isOnline) {
          await updatePromise;
        } else {
          updatePromise.catch((err) => handleFirestoreError(err, OperationType.UPDATE, `customers/${sanitized.id}`));
        }
      } else {
        const createPromise = setDoc(docRef, {
          ...sanitized,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        if (isOnline) {
          await createPromise;
        } else {
          createPromise.catch((err) => handleFirestoreError(err, OperationType.CREATE, `customers/${sanitized.id}`));
        }
      }

      setDrawerOpen(false);
      setEditingCustomer(null);
      showToast(
        isOnline ? 'success' : 'info',
        isOnline
          ? `已儲存客戶「${sanitized.name}」`
          : `已離線暫存「${sanitized.name}」，連線後將自動同步。`
      );

      // If online + autoSyncEnabled + Sheets authorized, trigger quick background sync
      if (isOnline && syncConfig?.autoSyncEnabled && (getSheetsAccessToken() || sheetsAccessToken)) {
        setTimeout(() => {
          executeSync('bidirectional', true);
        }, 350);
      }
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          editingCustomer ? OperationType.UPDATE : OperationType.CREATE,
          `customers/${editingCustomer?.id || 'new'}`
        );
      } catch (wrapped) {
        setFatalError(wrapped as Error);
      }
    } finally {
      setSavingCustomer(false);
    }
  };

  const handleRequestArchiveToggle = (customer: Customer) => {
    if (!isAdmin || !user) return;
    const nextDeleted = !customer.isDeleted;
    setConfirmState({
      title: nextDeleted ? '確認封存客戶資料' : '確認還原客戶資料',
      description: nextDeleted
        ? `封存「${customer.name}」後將從主要名錄隱藏，並於下次同步時標記至 Google 試算表。`
        : `確定將「${customer.name}」還原至有效客戶名錄嗎？`,
      confirmLabel: nextDeleted ? '確認封存' : '確認還原',
      variant: nextDeleted ? 'danger' : 'primary',
      onConfirm: async () => {
        const nowIso = new Date().toISOString().slice(0, BLUEPRINT_LIMITS.CLIENT_UPDATED_AT_MAX);
        const actorName = (user.displayName || user.email || '系統管理員').slice(0, BLUEPRINT_LIMITS.NAME_MAX);
        await enqueuePendingMutation({
          customerId: customer.id,
          action: nextDeleted ? 'delete' : 'update',
          customerSnapshot: {
            ...customer,
            isDeleted: nextDeleted,
            clientUpdatedAt: nowIso,
            updatedBy: user.uid,
            updatedByName: actorName,
          },
          clientUpdatedAt: nowIso,
          queuedAt: new Date().toISOString(),
        });
        await refreshPendingQueue();

        const p = updateDoc(doc(db, 'customers', customer.id), {
          isDeleted: nextDeleted,
          clientUpdatedAt: nowIso,
          updatedBy: user.uid,
          updatedByName: actorName,
          updatedAt: serverTimestamp(),
        });
        if (isOnline) await p;
        setDrawerOpen(false);
        setEditingCustomer(null);
        showToast('info', nextDeleted ? `已封存「${customer.name}」` : `已還原「${customer.name}」`);
      },
    });
  };

  const handleRequestHardDelete = (customer: Customer) => {
    if (!isAdmin) return;
    setConfirmState({
      title: '永久刪除客戶檔案',
      description: `此操作將永久刪除「${customer.name}（${customer.phone}）」的雲端資料庫紀錄，無法復原。`,
      confirmLabel: '永久刪除',
      variant: 'danger',
      onConfirm: async () => {
        await deleteDoc(doc(db, 'customers', customer.id));
        setDrawerOpen(false);
        setEditingCustomer(null);
        showToast('info', `已永久刪除「${customer.name}」`);
      },
    });
  };

  const handleSaveSyncConfig = async (next: Omit<SyncConfig, 'updatedAt'>) => {
    if (!isAdmin || !user) return;
    try {
      await setDoc(doc(db, 'app_settings', 'sheets_sync'), {
        ...next,
        updatedBy: user.uid,
        updatedAt: serverTimestamp(),
      });
      showToast('success', 'Google 試算表連線設定已儲存。');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'app_settings/sheets_sync');
    }
  };

  const handleInviteMember = async (payload: {
    email: string;
    displayName: string;
    role: UserRoleTier;
  }) => {
    if (!isAdmin || !user) return;
    const cleanEmail = payload.email.trim().toLowerCase();
    const inviteKey = toInviteKey(cleanEmail);
    const existingMember = userRoles.find((m) => m.email.toLowerCase() === cleanEmail);

    if (existingMember) {
      await updateDoc(doc(db, 'user_roles', existingMember.uid), {
        displayName: payload.displayName.slice(0, BLUEPRINT_LIMITS.NAME_MAX),
        role: payload.role,
        updatedBy: user.uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'role_invites', inviteKey), {
        inviteKey,
        email: cleanEmail.slice(0, BLUEPRINT_LIMITS.EMAIL_MAX),
        displayName: payload.displayName.slice(0, BLUEPRINT_LIMITS.NAME_MAX),
        role: payload.role,
        createdBy: user.uid,
        updatedAt: serverTimestamp(),
      });
    }
  };

  const handleUpdateMemberRole = async (uid: string, nextRole: UserRoleTier) => {
    if (!isAdmin || !user) return;
    await updateDoc(doc(db, 'user_roles', uid), {
      role: nextRole,
      updatedBy: user.uid,
      updatedAt: serverTimestamp(),
    });
    showToast('success', '已更新成員角色權限。');
  };

  const handleDeleteInvite = async (inviteKey: string) => {
    if (!isAdmin) return;
    await deleteDoc(doc(db, 'role_invites', inviteKey));
    showToast('info', '已撤銷成員權限指派。');
  };

  const handleDeleteMemberRole = async (uid: string) => {
    if (!isAdmin) return;
    await deleteDoc(doc(db, 'user_roles', uid));
    showToast('info', '已移除成員存取權限。');
  };

  const openConfirmDialog = (opts: Omit<ConfirmDialogProps, 'open' | 'onCancel'>) => {
    setConfirmState(opts);
  };

  const handleConfirmRun = async () => {
    if (!confirmState) return;
    setConfirmLoading(true);
    try {
      await confirmState.onConfirm();
      setConfirmState(null);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '操作執行失敗');
    } finally {
      setConfirmLoading(false);
    }
  };

  // Auth loading state
  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-500">正在初始化 ClientSync 工作區...</div>
      </div>
    );
  }

  // Unauthenticated Sign-In Gate
  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8 space-y-6">
          <div className="space-y-2">
            <div className="text-lg font-bold tracking-tight text-blue-900">ClientSync</div>
            <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
              客戶資料建檔與試算表同步工作區
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              支援個人與零售客戶快速建檔、離線資料輸入暫存、Google 試算表雙向自動更新以及三級權限管控。
            </p>
          </div>

          {authError && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
              {authError}
            </div>
          )}

          <div className="pt-2 space-y-3">
            <button
              type="button"
              onClick={handleSignIn}
              disabled={signingIn}
              className="gsi-material-button w-full"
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
                <span className="gsi-material-button-contents">
                  {signingIn ? '登入驗證中...' : '使用 Google 帳號登入工作區'}
                </span>
              </div>
            </button>
            <div className="pt-1">
              <PWAInstallButton />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 text-xs text-slate-500 flex items-center justify-between">
            <span>三級角色權限驗證</span>
            <span>離線 IndexedDB 快取支援</span>
          </div>
        </div>
      </div>
    );
  }

  const navItems: { id: ActiveTab; label: string; icon: React.ReactNode }[] = [
    { id: 'customers', label: '客戶名錄', icon: <Users className="w-4 h-4" /> },
    { id: 'sync', label: '試算表同步', icon: <FileSpreadsheet className="w-4 h-4" /> },
    { id: 'roles', label: '權限管理', icon: <Shield className="w-4 h-4" /> },
  ];

  const pageTitleMap: Record<ActiveTab, string> = {
    customers: '客戶名錄',
    sync: '試算表同步',
    roles: '權限管理',
  };

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar (240px) */}
      <aside className="hidden lg:flex lg:w-60 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-20">
        <div className="h-16 px-5 flex items-center border-b border-slate-200">
          <span className="text-lg font-bold tracking-tight text-blue-900 whitespace-nowrap">
            ClientSync
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 text-blue-900'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className={active ? 'text-blue-900' : 'text-slate-400'}>{item.icon}</span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <PWAInstallButton />

          <div className="pt-2 border-t border-slate-100">
            <div className="text-xs font-medium text-slate-900 truncate">
              {user.displayName || user.email}
            </div>
            <div className="text-xs text-slate-500 mt-0.5 truncate">{ROLE_LABELS[role]}</div>
            <button
              type="button"
              onClick={logoutWorkspace}
              className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-red-700 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              登出帳號
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/35"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-xs bg-white h-full border-r border-slate-200 flex flex-col z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
              <span className="text-lg font-bold tracking-tight text-blue-900">ClientSync</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-blue-50 text-blue-900'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 space-y-3">
              <PWAInstallButton />
              <div className="text-xs text-slate-600 truncate">
                {user.displayName || user.email} · {ROLE_LABELS[role]}
              </div>
              <button
                type="button"
                onClick={logoutWorkspace}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                登出帳號
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0">
        {/* Top Header Bar (3-zone single-row contract) */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-10">
          {/* Zone 1: Mobile Menu + Breadcrumb */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="開啟導覽選單"
              className="lg:hidden rounded-lg p-2 text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">工作區</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-semibold text-slate-900 truncate whitespace-nowrap">
                {pageTitleMap[activeTab]}
              </h1>
            </div>
          </div>

          {/* Zone 2 & 3: Connectivity / Sync State + Primary Action */}
          <div className="flex items-center gap-3 shrink-0">
            <OfflineIndicator isOnline={isOnline} pendingCount={pendingMutations.length} />

            {isOnline && pendingMutations.length === 0 && (
              <div className="hidden md:flex items-center gap-1.5 text-xs text-slate-500 whitespace-nowrap">
                <Wifi className="w-3.5 h-3.5 text-emerald-600" />
                <span>{isSyncing ? '試算表同步中' : '雲端連線正常'}</span>
              </div>
            )}

            {canEdit && syncConfig && sheetsAccessToken && isOnline && (
              <button
                type="button"
                onClick={() =>
                  openConfirmDialog({
                    title: '立即執行 Google 試算表雙向同步',
                    description: `將比對雲端與「${syncConfig.spreadsheetTitle}（${syncConfig.sheetName}）」的最新編輯時間並自動完成雙向更新。`,
                    confirmLabel: '開始同步',
                    onConfirm: () => executeSync('bidirectional', false),
                  })
                }
                disabled={isSyncing}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                同步試算表
              </button>
            )}

            {canEdit ? (
              <button
                type="button"
                onClick={() => {
                  setEditingCustomer(null);
                  setDrawerOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-900 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                新增客戶
              </button>
            ) : (
              <span className="rounded-lg bg-slate-100 border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 whitespace-nowrap shrink-0">
                唯讀檢視者
              </span>
            )}
          </div>
        </header>

        {/* Main Workspace Canvas */}
        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {activeTab === 'customers' && (
            <CustomerDirectory
              customers={customers}
              pendingCustomerIds={pendingCustomerIds}
              loading={customersLoading}
              canEdit={canEdit}
              isAdmin={isAdmin}
              onCreateNew={() => {
                setEditingCustomer(null);
                setDrawerOpen(true);
              }}
              onSelectCustomer={(customer) => {
                setEditingCustomer(customer);
                setDrawerOpen(true);
              }}
            />
          )}

          {activeTab === 'sync' && (
            <SyncCenter
              isAdmin={isAdmin}
              canEdit={canEdit}
              isOnline={isOnline}
              syncConfig={syncConfig}
              syncLogs={syncLogs}
              pendingMutations={pendingMutations}
              sheetsAccessToken={sheetsAccessToken}
              sheetsAuthorizedEmail={sheetsAuthorizedEmail}
              isSyncing={isSyncing}
              onAuthorizeSheets={handleAuthorizeSheets}
              onSaveSyncConfig={handleSaveSyncConfig}
              onRequestConfirmAction={openConfirmDialog}
              onTriggerSync={(dir) => executeSync(dir, false)}
              customersCount={customers.length}
              actorUid={user.uid}
            />
          )}

          {activeTab === 'roles' && (
            <RoleManagement
              currentUserEmail={user.email || ''}
              currentRole={role}
              isAdmin={isAdmin}
              userRoles={userRoles}
              roleInvites={roleInvites}
              onInviteMember={handleInviteMember}
              onUpdateMemberRole={handleUpdateMemberRole}
              onDeleteInvite={handleDeleteInvite}
              onDeleteMemberRole={handleDeleteMemberRole}
              onRequestConfirmAction={openConfirmDialog}
            />
          )}
        </main>
      </div>

      {/* Customer Create / Edit Slide-Over Drawer */}
      <CustomerDrawer
        open={drawerOpen}
        customer={editingCustomer}
        canEdit={canEdit}
        canDelete={isAdmin}
        isOnline={isOnline}
        saving={savingCustomer}
        onClose={() => {
          setDrawerOpen(false);
          setEditingCustomer(null);
        }}
        onSave={handleSaveCustomer}
        onArchiveToggle={handleRequestArchiveToggle}
        onHardDelete={handleRequestHardDelete}
      />

      {/* Confirmation Dialog */}
      <ConfirmDialog
        open={!!confirmState}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        details={confirmState?.details}
        confirmLabel={confirmState?.confirmLabel}
        variant={confirmState?.variant}
        loading={confirmLoading}
        onConfirm={handleConfirmRun}
        onCancel={() => !confirmLoading && setConfirmState(null)}
      />

      {/* Transient Notification Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2.5 rounded-lg border px-4 py-3 text-xs font-medium shadow-lg max-w-sm ${
            toast.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-900'
              : toast.type === 'info'
                ? 'bg-slate-900 border-slate-800 text-white'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          {toast.type === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
          <span className="leading-relaxed">{toast.message}</span>
        </div>
      )}
    </div>
  );
}
