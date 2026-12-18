# Tekzow Workforce — Production Deployment, Backup & Privacy Compliance Guide

## 1. Architecture Summary
- **Administrator Portal (`apps/admin`):** Next.js 15 + TypeScript + Tailwind CSS + Recharts + TanStack Query. Proxies `/api/*` to the central NestJS backend and connects to `/realtime` via authenticated Socket.IO.
- **Central Backend (`apps/api`):** NestJS 11 + Prisma ORM + PostgreSQL 17 + Socket.IO + Helmet + Throttler.
- **Employee Desktop (`apps/desktop`):** Tauri 2 + React + TypeScript + Rust native aggregate activity collector and AES-256-GCM encrypted offline queue.

## 2. Production Environment Checklist
1. **TLS / HTTPS Termination:** Place Nginx or Caddy in front of `apps/admin` (port 3000) and `apps/api` (port 4000), enforce HTTPS, and set `COOKIE_SECURE=true` in `.env`.
2. **Secrets Rotation:** Replace `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` with 64-byte CSPRNG values.
3. **Database Migrations:** Run `pnpm --filter @tekzow/api prisma:migrate` against managed PostgreSQL 17 before starting the API.
4. **Email Delivery:** Configure either `RESEND_API_KEY` or `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` and verified `EMAIL_FROM` domain SPF/DKIM records.
5. **Windows Desktop Signing:** Configure `bundle.windows.certificateThumbprint` in `apps/desktop/src-tauri/tauri.conf.json` with an EV/OV code-signing certificate and run `pnpm --filter @tekzow/desktop tauri:build`.

## 3. Database Backup & Restore
- **Backup:** `powershell -ExecutionPolicy Bypass -File scripts/db-backup.ps1`
- **Restore:** `powershell -ExecutionPolicy Bypass -File scripts/db-restore.ps1 -BackupFile backups/tekzow-YYYYMMDD-HHmmss.dump`
- Schedule daily automated backups and verify restore drills monthly on a staging database.

## 4. Privacy & Indian Employment / DPDP Compliance Baseline (SRS V1.0)
- **Purpose Limitation & Data Minimization:** Only declared work-session timestamps, explicit break intervals, and aggregate interaction counts (`keyboardCount`, `mouseClickCount`, `mouseMovementCount`) are collected. Key identities, typed text, clipboard contents, screenshots, screen recordings, webcam, microphone, and mouse coordinates are strictly prohibited by architecture.
- **Notice & Consent / Transparency:** Every session clock-in requires explicit monitoring notice acknowledgement (`monitoring_acknowledgements` table), and the desktop header displays a continuous `MONITORING ACTIVE` indicator.
- **Access & Isolation Controls:** Employees can only access their own profile, attendance, sessions, and devices (`403 Forbidden` enforced server-side on cross-employee access).
- **Retention & Auditability:** Data retention window is configurable (`dataRetentionDays`, default 365 days) under Organization Settings, and administrative actions/corrections are recorded immutably in `audit_logs` and `session_corrections`.
- **Non-Punitive Interpretation:** Low interaction counts are never equated to low productivity, and no automated AI appraisal/ranking is included in V1.0.
