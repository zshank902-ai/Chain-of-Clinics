# Meridian Clinic Network — Multi-Clinic Scheduling & Clinical Operations Platform

A full-stack clinical scheduling, queue management, and utilization analytics system built for a chain of **5 clinics** and **22 physicians**.

---

## 1. Existing Condition vs. Target Solution (Presentation Reference)

### Existing Condition
- **Scale:** 5 clinic locations, 22 physicians.
- **Manual Workflow:** Appointments booked solely via phone and walk-in, tracked on a **paper queue** at each front desk.
- **Operational Pain Points:**
  1. Patients wait on hold and still get **double-booked** or lose slots.
  2. **~18% no-show rate** causes physicians to sit idle while other patients wait.
  3. Front desks at one branch cannot manage digital queues cleanly without central coordination.
  4. Management has no numbers on **who is busy, when, and why**.

### Unified Target Architecture

```mermaid
flowchart TD
  Patient["Patient Portal (/book, /manage, /my-appointments, /profile)"] --> API
  Desk["Front Desk Tablet Queue (/desk)"] --> API
  Doctor["Physician My Day Workspace (/doctor)"] --> API
  Admin["Admin Analytics, Reminders & CSV Import (/admin)"] --> API

  subgraph Core["Next.js App Router (src/app) + Backend Core (backend/)"]
    API["API Controllers (backend/api/*) + RBAC Proxy (backend/middleware/proxy.ts)"]
    Slots["Slot & Cross-Clinic Engine (backend/services/slots.ts)"]
    Atomic["Serializable Booking Transactions (backend/services/appointments.ts)"]
    Reminders["24h/2h Automated Reminders & Optional SMTP (backend/services/reminders.ts, mailer.ts)"]
    Analytics["Live SQL Utilization & Heatmap Engine (backend/services/analytics.ts)"]
  end

  API --> Slots
  API --> Atomic
  API --> Reminders
  API --> Analytics
  Atomic --> DB[("SQLite / Prisma\nPartial Unique Index:\nidx_active_doctor_slot")]
  Analytics --> DB
```

---

## 2. Success Measures & Verified Implementation

| Client Success Measure | Engineering Implementation | Observed Result |
| :--- | :--- | :--- |
| **No double-booked slots** | SQLite partial unique index `idx_active_doctor_slot` on `Appointment(doctorId, appointmentDate, startTime) WHERE status NOT IN ('CANCELLED', 'RESCHEDULED')` + `Serializable` transaction + interval overlap guard | Concurrent `POST /api/appointments` race test returns strictly `201` + `409` with `0` duplicates |
| **Booking under 2 minutes** | Login-first `/book` wizard with 7-day quick strip, inline next-open slot pills, cross-clinic overflow suggestions, and attendance confirmation | End-to-end Playwright patient booking completed in ~2 seconds |
| **Pages under 2 seconds on clinic tablet** | Server-rendered initial payloads, tablet-first (`768×1024`) layout, self-hosted WOFF2 fonts | `/desk`, `/doctor`, and `/admin` all load in < 600ms |
| **Operable without a developer** | Browser CSV importer (`/admin/import`), automated 24h/2h reminder console + optional SMTP + `/api/cron/reminders` (`/admin/reminders`), and clinic/doctor/shift manager (`/admin/staff`) | Verified via Vitest integration tests + Playwright E2E |

---

## 3. Role-Based Access Control (All 4 Portals)

Authentication uses `bcryptjs` password hashing and per-role `HttpOnly`, `SameSite=Lax` HMAC-SHA256 JWT cookies (`clinic_session_patient`, `clinic_session_desk`, `clinic_session_doctor`, `clinic_session_admin`) verified in both Next.js proxy (`src/proxy.ts` -> `backend/middleware/proxy.ts`) and server route guards (`requireAuth` in `backend/services/auth.ts`).

| Role | Entry & Routes | Permissions & Isolation |
| :--- | :--- | :--- |
| `PATIENT` | `/login`, `/register`, `/book`, `/my-appointments`, `/manage`, `/profile` | Login-first online booking; view, confirm attendance, reschedule, cancel own bookings (or via matching Booking Code + Phone/Email on `/manage`), and manage profile/password. |
| `FRONT_DESK` | `/staff/login`, `/desk` | Strict single-branch daily live queue, walk-in/phone intake, 1-tap check-in/status transitions, reschedule within branch, and cancel with reason. |
| `DOCTOR` | `/staff/login`, `/doctor` | Strictly isolated to own `doctorId` daily schedule, lobby waiting highlights, status updates (`IN_PROGRESS`, `COMPLETED`, `NO_SHOW`), clinical encounter notes, and assigned patient history drawer. |
| `ADMIN` | `/staff/login`, `/admin`, `/admin/reminders`, `/admin/import`, `/admin/staff`, `/desk` | Chain-wide utilization & no-show analytics (*who, when, why*) with CSV export and appointment search, automated 24h/2h reminders (with optional SMTP), browser CSV importer, and clinic/doctor/front-desk/shift management. |

See [CREDENTIALS.md](./CREDENTIALS.md) for all seeded demo emails and passwords across Admin (`1`), Front Desk (`5`), Physicians (`22`), and sample Patients (`5`).

---

## 4. Tech Stack & Database Schema

- **Framework:** Next.js `16.4.6` (App Router, TypeScript)
- **Styling & Typography:** Tailwind CSS v4, self-hosted `@fontsource` (`Newsreader`, `Plus Jakarta Sans`, `IBM Plex Mono`)
- **Database & ORM:** SQLite (`dev.db`) + Prisma ORM `7.10.1` (`@prisma/adapter-better-sqlite3`)
- **Validation & Parsing:** `zod`, `papaparse`
- **Charts:** `recharts` + custom day/hour congestion heatmap
- **Testing:** `vitest` (unit + concurrent booking + RBAC integration) and `playwright` (E2E + tablet performance)

**Core Tables (`prisma/schema.prisma`):**
`User` · `Clinic` · `Doctor` · `DoctorSchedule` · `Patient` · `Appointment` · `ReminderLog` · `ImportBatch`

### Project Folder Structure
- `frontend/` — UI views and client components (`frontend/portals/*`, `frontend/components/*`, `frontend/styles/globals.css`)
- `backend/` — Server API route controllers (`backend/api/*`), services (`backend/services/*`), and RBAC middleware (`backend/middleware/proxy.ts`)
- `shared/` — Shared pure types, date/slot utilities, and input validation helpers (`shared/types.ts`, `shared/date-utils.ts`, `shared/validation.ts`)
- `src/app/` & `src/proxy.ts` — Thin Next.js App Router entrypoints and generated Prisma client (`src/generated/prisma`)

---

## 5. Local Setup & Commands

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment:**
   Copy `.env.example` to `.env` and set a strong `AUTH_SECRET` (minimum 32 characters). Optional `SMTP_*` and `CRON_SECRET` variables enable real email reminder delivery and cron execution via `/api/cron/reminders`.

3. **Generate Prisma Client, apply migrations & seed realistic baseline data (5 clinics, 22 doctors, 180 patients, ~18.2% historical no-show dataset):**
   ```bash
   npx prisma generate --config prisma7.config.ts
   npx prisma migrate deploy --config prisma7.config.ts
   npm run db:seed
   ```

4. **Start development or production server:**
   ```bash
   npm run dev
   # or production build + start:
   npm run build
   npm run start
   ```

5. **Run verification checks:**
   ```bash
   npm run lint
   npx tsc --noEmit
   npm test
   npm run build
   npm run test:e2e
   ```

---

## 6. Deploy on Render

This repository includes [render.yaml](./render.yaml) and an idempotent boot script ([scripts/render-start.mjs](./scripts/render-start.mjs)) that runs Prisma migrations and seeds baseline clinic data automatically on first start.

### Option A: 1-Click Blueprint Deploy
1. Sign in to [Render](https://dashboard.render.com) and click **New + -> Blueprint**.
2. Connect repository `zshank902-ai/Chain-of-Clinics` (`main` branch).
3. Render reads `render.yaml`, generates `AUTH_SECRET`, builds the app, checks `/api/health`, and launches on the **Free** plan.

### Option B: Manual Render Web Service
- **Runtime:** Node (`22.x`)
- **Build Command:** `npm ci --include=dev && npm run build`
- **Start Command:** `npm start` (or `npm run start:render`)
- **Health Check Path:** `/api/health`
- **Environment Variables:** `DATABASE_URL=file:./dev.db`, `AUTH_SECRET=<64-char hex>`, `FORCE_SECURE_COOKIES=true`, `DISABLE_DEMO_CREDENTIALS=true`
- *(Note: Render Free plan uses an ephemeral filesystem so SQLite re-seeds automatically on restart; for permanent storage across deploys on a paid Render plan, attach a Persistent Disk at `/var/data` and set `DATABASE_URL=file:/var/data/clinic.db`.)*
