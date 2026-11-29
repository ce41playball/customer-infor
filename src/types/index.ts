export type UserRoleTier = 'admin' | 'editor' | 'viewer';

export const ROLE_LABELS: Record<UserRoleTier, string> = {
  admin: '系統管理員',
  editor: '業務編輯員',
  viewer: '唯讀檢視者',
};

export const ROLE_DESCRIPTIONS: Record<UserRoleTier, string> = {
  admin: '可完整建檔、編輯、封存刪除客戶，連結 Google 試算表並管理團隊權限',
  editor: '可線上及離線新增、編輯客戶資料，並可執行雙向資料同步',
  viewer: '僅可瀏覽、搜尋、篩選客戶名錄與檢視試算表同步紀錄',
};

export const BLUEPRINT_LIMITS = {
  ID_MAX: 128,
  NAME_MAX: 100,
  PHONE_MAX: 32,
  ADDRESS_MAX: 300,
  EMAIL_MAX: 150,
  NOTES_MAX: 1000,
  TAGS_MAX_COUNT: 10,
  TAG_MAX_LEN: 30,
  CLIENT_UPDATED_AT_MAX: 40,
  SUMMARY_MAX: 500,
} as const;

export const DEFAULT_TAG_SUGGESTIONS = [
  'VIP會員',
  '門市常客',
  '線上回購',
  '高客單價',
  '節慶送禮',
  '團購主',
  '新客首購',
  '待跟進',
];

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address: string;
  email: string;
  tags: string[];
  notes: string;
  isDeleted: boolean;
  clientUpdatedAt: string;
  createdBy: string;
  createdByName: string;
  updatedBy: string;
  updatedByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  hasPendingWrites?: boolean;
}

export interface UserRoleRecord {
  uid: string;
  email: string;
  displayName: string;
  role: UserRoleTier;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface RoleInvite {
  inviteKey: string;
  email: string;
  displayName: string;
  role: UserRoleTier;
  createdBy: string;
  updatedAt?: unknown;
}

export interface SyncConfig {
  spreadsheetId: string;
  spreadsheetUrl: string;
  spreadsheetTitle: string;
  sheetName: string;
  autoSyncEnabled: boolean;
  syncIntervalSeconds: number;
  lastSyncedAt: string;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface SyncLog {
  id: string;
  executedBy: string;
  executedByName: string;
  direction: 'bidirectional' | 'push' | 'pull';
  pushedCount: number;
  pulledCount: number;
  conflictCount: number;
  status: 'success' | 'partial' | 'error';
  summary: string;
  createdAt?: unknown;
}

export interface PendingMutation {
  customerId: string;
  action: 'create' | 'update' | 'delete';
  customerSnapshot: Omit<Customer, 'createdAt' | 'updatedAt' | 'hasPendingWrites'>;
  clientUpdatedAt: string;
  queuedAt: string;
}

export function sanitizeId(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return (cleaned || `cust_${Date.now()}`).slice(0, BLUEPRINT_LIMITS.ID_MAX);
}

export function toInviteKey(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, BLUEPRINT_LIMITS.ID_MAX);
}

export function sanitizeTags(tags: string[]): string[] {
  const unique: string[] = [];
  for (const tag of tags) {
    const trimmed = tag.trim().slice(0, BLUEPRINT_LIMITS.TAG_MAX_LEN);
    if (trimmed && !unique.includes(trimmed)) {
      unique.push(trimmed);
    }
    if (unique.length >= BLUEPRINT_LIMITS.TAGS_MAX_COUNT) break;
  }
  return unique;
}

export function sanitizeCustomerInput(
  input: Partial<Customer>,
  actor: { uid: string; displayName: string },
  existing?: Customer
): Omit<Customer, 'createdAt' | 'updatedAt' | 'hasPendingWrites'> {
  const nowIso = new Date().toISOString().slice(0, BLUEPRINT_LIMITS.CLIENT_UPDATED_AT_MAX);
  const id = sanitizeId(input.id || existing?.id || `cust_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
  const name = (input.name ?? existing?.name ?? '').trim().slice(0, BLUEPRINT_LIMITS.NAME_MAX) || '未命名客戶';
  const phone = (input.phone ?? existing?.phone ?? '').trim().slice(0, BLUEPRINT_LIMITS.PHONE_MAX) || '未填寫';
  const address = (input.address ?? existing?.address ?? '').trim().slice(0, BLUEPRINT_LIMITS.ADDRESS_MAX);
  const email = (input.email ?? existing?.email ?? '').trim().slice(0, BLUEPRINT_LIMITS.EMAIL_MAX);
  const tags = sanitizeTags(input.tags ?? existing?.tags ?? []);
  const notes = (input.notes ?? existing?.notes ?? '').trim().slice(0, BLUEPRINT_LIMITS.NOTES_MAX);
  const isDeleted = typeof input.isDeleted === 'boolean' ? input.isDeleted : (existing?.isDeleted ?? false);
  const clientUpdatedAt = (input.clientUpdatedAt || nowIso).slice(0, BLUEPRINT_LIMITS.CLIENT_UPDATED_AT_MAX);
  const actorName = (actor.displayName || '團隊成員').trim().slice(0, BLUEPRINT_LIMITS.NAME_MAX);

  return {
    id,
    name,
    phone,
    address,
    email,
    tags,
    notes,
    isDeleted,
    clientUpdatedAt,
    createdBy: existing?.createdBy || actor.uid,
    createdByName: (existing?.createdByName || actorName).slice(0, BLUEPRINT_LIMITS.NAME_MAX),
    updatedBy: actor.uid,
    updatedByName: actorName,
  };
}
