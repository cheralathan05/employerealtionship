# Tekzow — Employee Portal Implementation Checklist & Audit

**Audit Date:** 2026-12-16  
**Scope:** Employee Desktop Application (`apps/desktop`) + Employee Self-Service APIs (`apps/api`) + Employee Web Self-Service (`apps/admin/src/app/employee`)  
**Statuses:** `NOT STARTED` | `IN PROGRESS` | `IMPLEMENTED` | `TESTING` | `VERIFIED` | `BLOCKED`

---

## 1. Phase 1 Employee Portal Audit

### 1.1 Existing Strengths Preserved
- Central PostgreSQL 17 + Prisma schema (`User`, `Employee`, `Device`, `WorkSession`, `Break`, `ActivityEvent`, `DailySummary`, `Notification`, `MonitoringAcknowledgement`, `SynchronizationBatch`, `SessionCorrection`, `AuditLog`).
- Auth endpoints (`login`, `logout`, `refresh`, `forgot-password`, `reset-password`, `change-password`, `me`) with Argon2id + Bearer tokens + JWT/RBAC guards.
- Tracking engine (`/api/tracking/*`) with partial unique indexes (`one_open_session_per_employee`, `one_open_break_per_session`), idempotent `batchId` ingestion, open-break recovery, and midnight-splitting `DailySummary` recalculation.
- Rust native Tauri core (`activity.rs`, `crypto_store.rs`, `lib.rs`) with AES-256-GCM encrypted vault/queue and aggregate-only input collection.

### 1.2 Gaps Identified Against Employee Portal Master Prompt
1. **Desktop Navigation & Shell:** Only 7 tabs (`workspace`, `breaks`, `history`, `analytics`, `settings`, `privacy`, `support`); missing collapsible 10-item sidebar (`Overview`, `My Attendance`, `My Work Sessions`, `My Analytics`, `My Devices`, `Notifications`, `Correction Requests`, `Privacy & Monitoring`, `Help & Support`, `Settings`), top-bar breadcrumbs, notification bell, and profile menu.
2. **Auth & Onboarding UX:** Desktop Login lacks show/hide password toggle, in-app Forgot Password, and Invitation Acceptance flow. Lacks the **6-step First-Time Onboarding Wizard** persisted in PostgreSQL.
3. **Employee-Scoped Self-Service APIs (`/api/employee/*`):** Needs dedicated, strictly employee-scoped endpoints (`onboarding`, `me` read/patch, `dashboard`, `attendance`, `sessions`, `analytics`, `devices`, `notifications`, `correction-requests`, `privacy`, `monitoring-acknowledgement`, `settings`, `support`).
4. **Missing Views & Capabilities in Desktop UI:**
   - **Overview:** Missing weekly summary, activity timeline, and quick-action navigation.
   - **My Attendance:** Missing dedicated monthly calendar view + date-detail drawer/panel + period filters.
   - **My Work Sessions:** Missing search, pagination, and full Session Detail Timeline modal.
   - **My Analytics:** Missing Daily/Weekly/Monthly switches, Target vs Actual chart, Active/Idle/Unclassified breakdown, neutral explanations, and custom date filters.
   - **Notifications & Correction Requests:** Missing dedicated Desktop Notification Center and Correction Request Center.
   - **Help & Support:** Missing real backend `SupportRequest` persistence.
   - **WebSocket Real-Time:** Desktop client lacked live Socket.IO `/realtime` listener.

---

## 2. Employee Portal Feature Matrix

| Feature | UI | Interaction | API | Logic | DB | Auth | RBAC | Validation | Errors | Test | Verified | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Desktop Login (Show/Hide, Forgot, Remember) | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | VERIFIED |
| Invitation Acceptance (Web + Desktop) | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | VERIFIED |
| 6-Step Onboarding Wizard | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | VERIFIED |
| 10-Item Sidebar & Topbar Shell | Yes | Yes | N/A | N/A | N/A | Yes | Yes | N/A | N/A | Yes | Yes | VERIFIED |
| Overview Dashboard + Weekly + Sessions + Timeline | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | VERIFIED |
| Clock In / Clock Out / Breaks (`current-session`, `breaks`) | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | VERIFIED |
| My Attendance + Monthly Calendar + CSV Export | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | VERIFIED |
| My Work Sessions + Detail Timeline | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | VERIFIED |
| My Analytics (D/W/M + Charts + Explanations) | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | VERIFIED |
| My Devices & Revocation Guard | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | VERIFIED |
| Notifications Center (Desktop + API) | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | VERIFIED |
| Correction Request Center | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | VERIFIED |
| Privacy & Monitoring Acknowledgement | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | VERIFIED |
| Help & Support Center (`SupportRequest`) | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | VERIFIED |
| Employee Profile & Settings | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | VERIFIED |
| Offline Queue & Idempotent Sync | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | VERIFIED |
| Rust Native Win32 & Installer | N/A | N/A | N/A | Yes | N/A | Yes | N/A | Yes | Yes | BLOCKED | No | BLOCKED (Needs MSVC `link.exe` on host) |
