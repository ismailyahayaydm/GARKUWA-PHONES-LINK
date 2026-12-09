# Security Specification — Garkuwa Phones Links

## 1. Data Invariants
1. **Default Deny**: All unmatched paths are denied read/write.
2. **Admin-Only Catalog Mutations**: Only verified admins (`ismailyahaya4real@gmail.com`, `limamingyarakayanka@gmail.com`, or UIDs in `/admins/{uid}`) may create, update, or delete `/phones`, `/promotions`, `/media`, `/settings`, or `/admins`.
3. **Strict Schema & Bounds**: Every write validates exact keys (`hasAll` + `hasOnly`), types, string lengths, enum allowlists, color array bounds (`<= 6`), and server timestamps (`request.time`).
4. **PII Isolation**: `/inquiries/{inquiryId}` contains customer name and address. Only admins may `get`, `list`, `update`, or `delete` inquiries. Public creation is strictly schema-validated and forced to `status == 'New'`.
5. **Immutable Audit Fields**: `id` and `createdAt` cannot change after creation.
6. **Customer Photo Validation**: `/inquiry_media/{mediaId}` restricts public creation to `inq_m_*` IDs and validated raster image data URLs (`<= 350KB`), allows single-doc `get` by ID only, and limits `list`/`delete` to admins.

## 2. Dirty Dozen Attack Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated `create` on `/phones/p1` -> Denied (`!isAdmin()`).
2. Non-admin signed-in user `update` on `/phones/p1` -> Denied (`!isAdmin()`).
3. Unverified email matching admin email `create` on `/phones/p1` -> Denied (`email_verified == false`).
4. Shadow field injection (`isAdmin: true`) in `/phones/p1` -> Denied (`hasOnly` rejects).
5. Oversized ID (`/phones/` + 200-char string) -> Denied (`isValidId`).
6. Non-admin `get` on `/inquiries/inq1` -> Denied (PII protection).
7. Non-admin `list` on `/inquiries` -> Denied (PII protection).
8. Inquiry creation with pre-approved `status: 'Completed'` -> Denied (`status == 'New'`).
9. Inquiry creation with 10KB `question` string -> Denied (`size() <= 500`).
10. Phone update mutating `createdAt` -> Denied (`incoming().createdAt == existing().createdAt`).
11. Unauthenticated `delete` on `/promotions/promo1` -> Denied.
12. Non-admin `create` on `/admins/hackerUid` -> Denied (Privilege escalation blocked).
