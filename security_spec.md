# Security Specification — PennyPost Firestore Rules (Phase 0)

## 1. Data Invariants
1. A `UserProfile` at `/users/{userId}` can only be read, created, or updated by the verified Firebase user whose `request.auth.uid == userId`, with `uid == userId` immutable after creation and `createdAt == request.time`.
2. No `list` queries are permitted on `/users` (PII isolation: users cannot enumerate other user profiles).
3. A `Transaction` at `/users/{userId}/transactions/{transactionId}` cannot exist without an existing parent `/users/{userId}` document whose `uid == request.auth.uid`.
4. `Transaction.user_id` must match `userId` and `request.auth.uid`, `Transaction.id` must match `transactionId`, both must satisfy `^[a-zA-Z0-9_\-]+$` and length `<= 128`, `amount > 0`, `createdAt` is immutable and equals `request.time` on create, and `updatedAt == request.time` on both create and update.
5. A `SyncLogEntry` at `/users/{userId}/syncLogs/{logId}` cannot exist without a verified parent `/users/{userId}` document, is append-only (no client updates), and enforces strict key allowlists and string bounds.
6. Every `allow list` rule explicitly evaluates `resource.data.user_id == request.auth.uid` alongside `userId == request.auth.uid`.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Cross-user read**: Authenticated user `userB` reads `/users/userA` or `/users/userA/transactions/tx_1`.
2. **Unverified email write**: Authenticated user with `request.auth.token.email_verified == false` creates `/users/userA`.
3. **Users collection enumeration**: Authenticated user issues `list` on `/users`.
4. **Identity spoofing on create**: `userA` creates `/users/userA/transactions/tx_1` with `user_id: "userB"`.
5. **Orphaned subcollection create**: `userA` creates `/users/userA/transactions/tx_1` when `/users/userA` does not exist.
6. **Shadow field injection**: `userA` creates or updates a `Transaction` with extra field `isAdmin: true`.
7. **Immutable field mutation**: `userA` updates a `Transaction` trying to change `id`, `user_id`, or `createdAt`.
8. **Timestamp forgery**: `userA` creates `/users/userA` with a client-supplied past timestamp in `createdAt` instead of `request.time`.
9. **Resource poisoning (oversized ID or string)**: `userA` creates a transaction with `transactionId` > 128 chars, invalid characters (`../x`), or `merchant` > 120 chars.
10. **Invalid amount or negative spend**: `userA` creates or updates a `Transaction` with `amount: -500` or `amount: "100"`.
11. **Invalid enum poisoning**: `userA` creates a `Transaction` with `category: "Crypto"` or `transaction_type: "STEAL"`.
12. **Client update on append-only syncLogs**: `userA` attempts to `update` `/users/userA/syncLogs/log_1`.
