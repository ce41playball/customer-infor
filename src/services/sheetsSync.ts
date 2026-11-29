import {
  addDoc,
  collection,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  BLUEPRINT_LIMITS,
  type Customer,
  type SyncConfig,
  sanitizeCustomerInput,
  sanitizeId,
  sanitizeTags,
} from '../types';
import { OperationType, db, handleFirestoreError } from './firebase';
import { clearPendingMutations } from './offlineQueue';

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

export const SHEET_HEADERS = [
  '客戶編號 (ID)',
  '姓名',
  '手機號碼',
  '聯絡地址',
  '消費標籤',
  '電子郵件',
  '備註',
  '最後更新時間',
  '更新人員',
  '已封存',
] as const;

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  spreadsheetUrl: string;
  title: string;
  sheets: { sheetId: number; title: string }[];
}

export interface SyncExecutionResult {
  pushedCount: number;
  pulledCount: number;
  conflictCount: number;
  summary: string;
  syncedAt: string;
}

export function parseSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (urlMatch?.[1]) {
    return urlMatch[1];
  }
  if (/^[a-zA-Z0-9_-]{15,128}$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function escapeSheetName(sheetName: string): string {
  const safe = sheetName.replace(/'/g, "''");
  return `'${safe}'`;
}

async function sheetsFetch<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });

  if (!res.ok) {
    let message = `Google Sheets API 錯誤 (${res.status})`;
    try {
      const errBody = await res.json();
      if (errBody?.error?.message) {
        message = errBody.error.message;
      }
    } catch {
      // ignore json parse failure
    }
    if (res.status === 401) {
      throw new Error('AUTH_EXPIRED: Google 試算表授權已過期，請重新授權連線。');
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export async function fetchSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetMetadata> {
  const data = await sheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties: { title: string };
    sheets: { properties: { sheetId: number; title: string } }[];
  }>(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title)`,
    accessToken
  );

  return {
    spreadsheetId: data.spreadsheetId,
    spreadsheetUrl: data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    title: data.properties?.title || '未命名試算表',
    sheets: (data.sheets || []).map((s) => ({
      sheetId: s.properties.sheetId,
      title: s.properties.title,
    })),
  };
}

export async function createCustomerSpreadsheet(
  accessToken: string,
  title = 'ClientSync 客戶資料主檔'
): Promise<SpreadsheetMetadata> {
  const created = await sheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties: { title: string };
    sheets: { properties: { sheetId: number; title: string } }[];
  }>(SHEETS_API_BASE, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title, locale: 'zh_TW' },
      sheets: [
        {
          properties: {
            title: '客戶名錄',
            gridProperties: { frozenRowCount: 1 },
          },
        },
      ],
    }),
  });

  const sheetTitle = created.sheets?.[0]?.properties?.title || '客戶名錄';
  const range = `${escapeSheetName(sheetTitle)}!A1:J1`;
  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(created.spreadsheetId)}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        values: [[...SHEET_HEADERS]],
      }),
    }
  );

  return {
    spreadsheetId: created.spreadsheetId,
    spreadsheetUrl: created.spreadsheetUrl,
    title: created.properties?.title || title,
    sheets: (created.sheets || []).map((s) => ({
      sheetId: s.properties.sheetId,
      title: s.properties.title,
    })),
  };
}

function customerToRow(c: Customer): string[] {
  return [
    c.id,
    c.name,
    c.phone,
    c.address,
    c.tags.join(', '),
    c.email,
    c.notes,
    c.clientUpdatedAt,
    c.updatedByName,
    c.isDeleted ? 'TRUE' : 'FALSE',
  ];
}

function parseEpochMs(isoOrText: string | undefined): number {
  if (!isoOrText) return 0;
  const parsed = Date.parse(isoOrText.trim());
  return Number.isNaN(parsed) ? 0 : parsed;
}

function normalizeRemoteTags(raw: string | undefined): string[] {
  if (!raw) return [];
  return sanitizeTags(
    raw
      .split(/[,，、;；|]/)
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

function isRowDifferent(local: Customer, row: string[]): boolean {
  const rName = (row[1] || '').trim();
  const rPhone = (row[2] || '').trim();
  const rAddr = (row[3] || '').trim();
  const rTags = normalizeRemoteTags(row[4]).join(', ');
  const rEmail = (row[5] || '').trim();
  const rNotes = (row[6] || '').trim();
  const rDeleted = (row[9] || '').trim().toUpperCase() === 'TRUE';

  return (
    local.name !== rName ||
    local.phone !== rPhone ||
    local.address !== rAddr ||
    local.tags.join(', ') !== rTags ||
    local.email !== rEmail ||
    local.notes !== rNotes ||
    local.isDeleted !== rDeleted
  );
}

export async function runBidirectionalSync(params: {
  accessToken: string;
  config: SyncConfig;
  localCustomers: Customer[];
  actor: { uid: string; displayName: string; isAdmin: boolean };
  direction?: 'bidirectional' | 'push' | 'pull';
}): Promise<SyncExecutionResult> {
  const { accessToken, config, localCustomers, actor, direction = 'bidirectional' } = params;
  const sheetRangePrefix = escapeSheetName(config.sheetName);
  const readRange = `${sheetRangePrefix}!A1:J`;

  const response = await sheetsFetch<{ values?: string[][] }>(
    `${SHEETS_API_BASE}/${encodeURIComponent(config.spreadsheetId)}/values/${encodeURIComponent(readRange)}`,
    accessToken
  );

  const rawValues = response.values || [];
  let pushedCount = 0;
  let pulledCount = 0;
  let conflictCount = 0;

  const updatesToSheet: { range: string; values: string[][] }[] = [];
  const rowsToAppend: string[][] = [];

  // Ensure Header Row exists if sheet is empty
  const firstRow = rawValues[0] || [];
  const hasHeaderRow =
    rawValues.length > 0 &&
    (firstRow[0] === SHEET_HEADERS[0] || firstRow[1] === SHEET_HEADERS[1] || firstRow[1] === '姓名');

  if (rawValues.length === 0) {
    updatesToSheet.push({
      range: `${sheetRangePrefix}!A1:J1`,
      values: [[...SHEET_HEADERS]],
    });
  }

  const localMap = new Map<string, Customer>();
  for (const c of localCustomers) {
    localMap.set(c.id, c);
  }

  const seenIds = new Set<string>();
  const dataRows = hasHeaderRow ? rawValues.slice(1) : rawValues;
  const headerOffset = hasHeaderRow ? 2 : 1;

  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i] || [];
    const rowNumber = i + headerOffset;
    const rawId = (row[0] || '').trim();
    const rawName = (row[1] || '').trim();
    const rawPhone = (row[2] || '').trim();

    if (!rawId && !rawName && !rawPhone) {
      continue;
    }

    const rowId = rawId ? sanitizeId(rawId) : sanitizeId(`gs_${rowNumber}_${Date.now()}`);
    seenIds.add(rowId);

    const local = localMap.get(rowId);
    const remoteUpdatedAtStr = (row[7] || '').trim() || new Date(0).toISOString();
    const remoteMs = parseEpochMs(row[7]);
    const remoteDeleted = (row[9] || '').trim().toUpperCase() === 'TRUE';

    if (!local) {
      // Exists only in Google Sheets -> Pull into Firestore
      if (direction === 'push') continue;
      if (remoteDeleted && !actor.isAdmin) continue;

      const pulledPayload = sanitizeCustomerInput(
        {
          id: rowId,
          name: rawName || '未命名客戶',
          phone: rawPhone || '未填寫',
          address: row[3] || '',
          tags: normalizeRemoteTags(row[4]),
          email: row[5] || '',
          notes: row[6] || '',
          isDeleted: actor.isAdmin ? remoteDeleted : false,
          clientUpdatedAt:
            remoteMs > 0 ? remoteUpdatedAtStr : new Date().toISOString(),
        },
        actor
      );

      try {
        await setDoc(doc(db, 'customers', rowId), {
          ...pulledPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        pulledCount++;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `customers/${rowId}`);
      }

      // If Google Sheet row didn't have ID or timestamp populated yet, write back canonical ID/timestamp
      if (!rawId || remoteMs === 0) {
        updatesToSheet.push({
          range: `${sheetRangePrefix}!A${rowNumber}:J${rowNumber}`,
          values: [
            customerToRow({
              ...pulledPayload,
            }),
          ],
        });
      }
    } else {
      // Exists in both Local Firestore & Google Sheets -> Last-Write-Wins by timestamp
      const localMs = parseEpochMs(local.clientUpdatedAt);
      const differs = isRowDifferent(local, row);

      if (!differs && rawId === local.id) {
        continue;
      }

      if (direction === 'push' || localMs > remoteMs) {
        // Local wins -> Push to Google Sheets
        if (differs) conflictCount++;
        updatesToSheet.push({
          range: `${sheetRangePrefix}!A${rowNumber}:J${rowNumber}`,
          values: [customerToRow(local)],
        });
        pushedCount++;
      } else if (direction === 'pull' || remoteMs > localMs) {
        // Remote wins -> Pull into Firestore
        if (differs) conflictCount++;
        const nextIsDeleted = actor.isAdmin ? remoteDeleted : local.isDeleted;
        const merged = sanitizeCustomerInput(
          {
            id: local.id,
            name: rawName || local.name,
            phone: rawPhone || local.phone,
            address: row[3] ?? '',
            tags: normalizeRemoteTags(row[4]),
            email: row[5] ?? '',
            notes: row[6] ?? '',
            isDeleted: nextIsDeleted,
            clientUpdatedAt: remoteUpdatedAtStr,
          },
          actor,
          local
        );

        try {
          await updateDoc(doc(db, 'customers', local.id), {
            name: merged.name,
            phone: merged.phone,
            address: merged.address,
            email: merged.email,
            tags: merged.tags,
            notes: merged.notes,
            ...(actor.isAdmin ? { isDeleted: merged.isDeleted } : {}),
            clientUpdatedAt: merged.clientUpdatedAt,
            updatedBy: merged.updatedBy,
            updatedByName: merged.updatedByName,
            updatedAt: serverTimestamp(),
          });
          pulledCount++;
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `customers/${local.id}`);
        }
      } else if (differs) {
        // Same timestamp fallback -> Local wins deterministically
        conflictCount++;
        updatesToSheet.push({
          range: `${sheetRangePrefix}!A${rowNumber}:J${rowNumber}`,
          values: [customerToRow(local)],
        });
        pushedCount++;
      }
    }
  }

  // Records only in Local Firestore -> Append to Google Sheets
  if (direction !== 'pull') {
    for (const local of localCustomers) {
      if (!seenIds.has(local.id)) {
        rowsToAppend.push(customerToRow(local));
        pushedCount++;
      }
    }
  }

  // Execute Google Sheets batch updates
  if (updatesToSheet.length > 0) {
    await sheetsFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(config.spreadsheetId)}/values:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: updatesToSheet,
        }),
      }
    );
  }

  if (rowsToAppend.length > 0) {
    const appendRange = `${sheetRangePrefix}!A:J`;
    await sheetsFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(config.spreadsheetId)}/values/${encodeURIComponent(appendRange)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          values: rowsToAppend,
        }),
      }
    );
  }

  // Clear local offline queue after successful sync
  await clearPendingMutations();

  const syncedAt = new Date().toISOString().slice(0, BLUEPRINT_LIMITS.CLIENT_UPDATED_AT_MAX);
  const summary = `推送 ${pushedCount} 筆至試算表、拉取 ${pulledCount} 筆更新，自動解決 ${conflictCount} 筆時間戳衝突。`.slice(
    0,
    BLUEPRINT_LIMITS.SUMMARY_MAX
  );

  // Update lastSyncedAt on app_settings/sheets_sync if Admin
  if (actor.isAdmin) {
    try {
      await updateDoc(doc(db, 'app_settings', 'sheets_sync'), {
        lastSyncedAt: syncedAt,
        updatedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // non-fatal if settings doc deleted concurrently
    }
  }

  // Write immutable sync log
  try {
    await addDoc(collection(db, 'sync_logs'), {
      executedBy: actor.uid,
      executedByName: (actor.displayName || '團隊成員').slice(0, BLUEPRINT_LIMITS.NAME_MAX),
      direction,
      pushedCount,
      pulledCount,
      conflictCount,
      status: 'success',
      summary,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'sync_logs');
  }

  return {
    pushedCount,
    pulledCount,
    conflictCount,
    summary,
    syncedAt,
  };
}
