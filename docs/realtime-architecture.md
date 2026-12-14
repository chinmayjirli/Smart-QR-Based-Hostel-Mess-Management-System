# MessMate Real-Time Synchronization Architecture

This document explains the production-conscious real-time synchronization layer connecting the Student Dashboard and Admin Dashboard.

## 1. Architecture Selected

**Transactional PostgreSQL Outbox + Server-Side In-Process Event Bus + Authenticated Server-Sent Events (SSE) + JSON Sync Catch-Up Fallback**

```
Student / Admin Action
   -> Next.js App Router API Route (Zod + requireAuth)
   -> Prisma Service Layer inside prisma.$transaction(...)
       1. Authoritative domain write (Postgres)
       2. In-app Notification write (if applicable)
       3. Outbox row insert -> realtime_events (monotonic seq)
   -> Post-commit publishCommittedRealtimeEvents(...) -> globalThis EventEmitter bus
   -> Authenticated SSE Stream (GET /api/realtime/stream) -> Client RealtimeProvider
       (if offline/reconnecting/serverless instance boundary -> GET /api/realtime/sync?since=<seq>)
```

### Why This Architecture Was Selected

1. **Preserves Strict Deny-All Supabase RLS**: The database uses strict deny-all Row-Level Security policies (`0002_rls_and_immutability` and `0009_realtime_outbox_and_complaint_status`). Enabling client-side Supabase Postgres Changes would require opening table read policies to `anon`/`authenticated` Supabase roles or minting Supabase JWTs. With Server-Side Outbox + SSE, 100% of PostgreSQL access stays inside server-side Prisma with deny-all RLS completely intact.
2. **Database Is Always the Single Source of Truth**: Events are inserted inside the exact same `prisma.$transaction` as the domain mutation and dispatched on the bus **only after the transaction commits**. Rolled-back or `409 Conflict` transactions produce zero events.
3. **Zero External Broker Overhead**: Uses `globalThis.__messmateRealtimeEmitter` (`src/lib/realtime/bus.ts`) for sub-millisecond delivery in single-process / Node runtime deployments while persisting every event in `realtime_events` (`seq`) so reconnects never miss updates.

## 2. Channel Structure & Authorization

Defined in `src/lib/realtime/types.ts`:

| Channel Pattern        | Authorized Audience                                               | Examples                                                  |
| ---------------------- | ----------------------------------------------------------------- | --------------------------------------------------------- |
| `admin`                | Active authenticated users with `Role.ADMIN` only                 | Registrations, complaints, cancellations, scans, guests   |
| `student:${userId}`    | Only the matching authenticated `Role.STUDENT` (`user.id`)        | Approval/rejection/suspension, QR served, refund, ticket  |
| `broadcast:students`   | Only authenticated `Role.STUDENT` with `approvalStatus=APPROVED`  | Menu changes, meal closures/reopenings, mess settings     |

- Pending, Rejected, and Suspended students receive **only** `student:${userId}` (e.g., `student.approved`, `student.rejected`, `student.rejection_reversed`, `student.unsuspended`) and never receive `broadcast:students`.
- `isChannelAuthorizedForUser` enforces authorization identically on both `GET /api/realtime/stream` and `GET /api/realtime/sync`.
- Heartbeat checks every 15 seconds verify user `isActive` and session version (`sessionVersion`) and emit `realtime.unauthorized` on revocation/logout/suspension mismatch.

## 3. Event Types (`REALTIME_EVENT_TYPES`)

- **Student & Registration Lifecycle**: `student.registered`, `student.email_verified`, `student.reapplied`, `student.approved`, `student.rejected`, `student.rejection_reversed`, `student.suspended`, `student.unsuspended`
- **Meals & Cancellations**: `meal.cancelled`, `meal.uncancelled`, `meal.closed`, `meal.reopened`
- **Menus**: `menu.daily_updated`, `menu.template_updated`, `menu.cycle_updated`
- **QR & Gate Scanner**: `qr.served`, `qr.scan_recorded`
- **Guests**: `guest.booked`, `guest.served`
- **Complaints & Ratings**: `complaint.submitted`, `complaint.updated`, `rating.submitted`
- **Subscriptions, Refunds & Settings**: `subscription.updated`, `refund.paid`, `settings.updated`
- **Notifications**: `notification.created`, `notification.read`

### Payload Sanitization

`sanitizeRealtimePayload()` recursively strips sensitive/PII keys before persistence and emission (`qrSecret`, `secret`, `token`, `rotatingToken`, `password`, `passwordHash`, `phone`, `phoneEncrypted`, `otp`, `codeHash`, `sessionSecret`, `serviceRoleKey`, `supabase_service_role_key`).

## 4. Client Connection State & Reconciliation

`src/components/realtime/realtime-provider.tsx` provides:
- Single shared `EventSource("/api/realtime/stream")` per browser tab inside `StudentShell` and `AdminShell` (preventing per-widget duplicate connections).
- Five truthful connection states rendered via `ConnectionStatusPill`: `connecting`, `live`, `reconnecting`, `offline`, `syncing`.
- Bounded `seq` deduplication (`MAX_SEEN_SEQS = 600`) to ignore duplicate deliveries or overlaps across SSE/sync.
- Automatic reconnect with exponential backoff (`1s`..`15s`), `online`/`offline` listeners, `Last-Event-ID`/`?since=<seq>` replay, and `/api/realtime/sync?since=<seq>` catch-up reconciliation calling registered `useRealtimeResync` handlers.
- Immediate `disconnect()` and client state reset on logout (`#btn-signout`) or account switch (`userId` prop change).

## 5. Database Migration & Environment Variables

- **Migration**: `prisma/migrations/0009_realtime_outbox_and_complaint_status/migration.sql`
  - Adds `ComplaintStatus` (`OPEN`, `IN_REVIEW`, `RESOLVED`) plus `status`, `admin_response`, `resolved_at`, `resolved_by_id` on `complaints`.
  - Creates `realtime_events` (`seq SERIAL PRIMARY KEY`, `channel`, `event_type`, `entity_type`, `entity_id`, `payload_json`, `created_at`) with indexes `(channel, seq)` and `(created_at)`, plus RLS `ENABLE ROW LEVEL SECURITY` and `deny_all_access` policy.
- **Environment Variables**: No additional secret env vars are required; uses existing `DATABASE_URL`, `DIRECT_URL`, `SESSION_SECRET`. Optional fallback intervals: `NEXT_PUBLIC_PENDING_POLL_MS`, `NEXT_PUBLIC_ADMIN_POLL_MS`.

## 6. Deployment & Known Limitations

- **Deployment**: Run `npx prisma migrate deploy` before or during release so `0009_realtime_outbox_and_complaint_status` is applied, then `npm run build`.
- **Multi-Instance Serverless Limitation**: Because `globalThis.__messmateRealtimeEmitter` is in-process, horizontal multi-instance serverless functions (such as separate Vercel lambda workers) do not share live in-memory events across distinct worker processes. **Mitigation**: `GET /api/realtime/stream` replays missed `realtime_events` from PostgreSQL via `?since=` / `Last-Event-ID`, `GET /api/realtime/sync` catches up after reconnects, and shells keep a conservative 30s fallback check when running across stateless edges. For true multi-node fan-out at high concurrency, swap `src/lib/realtime/bus.ts` to PostgreSQL `LISTEN/NOTIFY` or Upstash Redis Pub/Sub without touching any service or UI files.
