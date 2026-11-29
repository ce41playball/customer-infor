# Security Specification & Payload-First TDD (`ClientSync Workspace`)

## 1. Data Invariants
1. **Verified Identity**: No read or write operation is permitted unless `request.auth != null && request.auth.token.email_verified == true`.
2. **Role Authority**: Role privileges (`admin`, `editor`, `viewer`) are derived exclusively from `/user_roles/{uid}` (or bootstrapped admin email `shihyi1104@gmail.com` with `email_verified == true`), never from client claims.
3. **Self-Registration Guard**: A user creating their own `/user_roles/{uid}` document cannot self-assign `admin` or `editor` unless matching a verified `/role_invites/{inviteKey}` created by an admin (or matching the bootstrapped admin email).
4. **Customer Integrity**:
   - Viewers cannot create, update, or soft-delete `/customers/{customerId}`.
   - Editors can create and update non-deleted customer records, but cannot soft-delete (`isDeleted: true`) or hard-delete `/customers/{customerId}`.
   - `createdBy`, `createdByName`, and `createdAt` are immutable after creation.
   - `updatedAt` and `createdAt` must match `request.time`.
5. **Sync Config Isolation**: Only Admins can create, update, or delete `/app_settings/sheets_sync`.
6. **Immutable Audit Logs**: `/sync_logs/{logId}` entries cannot be updated or deleted by any user, and can only be created by Admins or Editors with `executedBy == request.auth.uid`.
7. **PII Isolation**: `/user_roles/{userId}` and `/role_invites/{inviteId}` contain member emails and are readable only by the owner (`userId == request.auth.uid`) or Admins (`isAdmin()`).

## 2. "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unverified Email Spoof**: Sign in with `email: "shihyi1104@gmail.com"` where `email_verified: false` -> Attempt to write `/customers/c1` -> **DENIED**.
2. **Self-Escalation on Profile Create**: Non-admin user attempts `setDoc('/user_roles/' + uid, { role: 'admin', ... })` without an invite -> **DENIED**.
3. **Role Self-Update**: Existing `'viewer'` or `'editor'` attempts `updateDoc('/user_roles/' + uid, { role: 'admin' })` -> **DENIED**.
4. **Shadow Field Injection**: Editor attempts `create` on `/customers/c2` with extra field `isVipApproved: true` -> **DENIED** by `hasOnly(...)`.
5. **Creator Spoofing**: Editor A attempts `create` on `/customers/c3` with `createdBy: 'other-uid'` -> **DENIED**.
6. **Immutable Field Tampering**: Editor attempts `update` on `/customers/c3` changing `createdBy` or `createdAt` -> **DENIED**.
7. **Viewer Write Attempt**: Viewer attempts `create` or `update` on `/customers/c1` -> **DENIED**.
8. **Editor Soft-Delete Attempt**: Editor attempts `update` on `/customers/c1` setting `isDeleted: true` -> **DENIED** (Admin only).
9. **Editor Hard-Delete Attempt**: Editor attempts `delete` on `/customers/c1` -> **DENIED** (Admin only).
10. **Unauthorized Sheets Config Hijack**: Editor or Viewer attempts `setDoc('/app_settings/sheets_sync', { spreadsheetId: 'evil-sheet' })` -> **DENIED** (Admin only).
11. **Resource Exhaustion / Oversized ID**: Editor attempts `setDoc('/customers/' + 'a'.repeat(200), ...)` or `tags` array with 15 items -> **DENIED**.
12. **Audit Log Tampering**: Editor or Admin attempts `deleteDoc('/sync_logs/log1')` or `updateDoc('/sync_logs/log1', { pushedCount: 999 })` -> **DENIED**.
