# QueueLess — Real-Time Clinic Queue Management Platform

QueueLess is a full-stack real-time queue management platform built for clinics, diagnostic centres, and appointment-based service businesses. It replaces unpredictable waiting-room guesswork with atomic token allocation, live queue position tracking, and dynamic waiting-time estimates.

---

## 1. Problem Statement & Core Features

Waiting rooms suffer from opaque queues, manual paper tokens, and inaccurate wait expectations. QueueLess addresses this with:

- **Clinic-Code Discovery**: Patients and walk-in guests look up a clinic by its short `clinicCode` (e.g., `SUN01`) and view its active queue without knowing internal database IDs.
- **Guest & Registered Patient Access**: Walk-in guests can join queues with a restricted session JWT, while registered patients retain persistent visit history across sessions.
- **Atomic Token Allocation & Idempotency**: Concurrent queue joins use MongoDB `findOneAndUpdate` atomic counters (`QueueCounter`) and SHA-256 idempotency keys to prevent duplicate tokens or double-joins.
- **Live Queue Tracking & Reconnect Sync**: Authenticated Socket.IO rooms (`queue:<queueId>`) push real-time status updates, while clients reconcile against MongoDB via REST on reconnect.
- **Dynamic Estimated Waiting Time (ETA)**: Uses the average of the clinic's latest 10 completed `ServiceRecord` durations when available, falling back to the queue's configured `averageServiceDuration`.
- **Staff Queue Desk**: Call next patient, start serving, complete service, mark no-show, pause/resume/close queues, and monitor live aggregated queue statistics.
- **Admin Clinic Console**: Create and edit clinics, activate/deactivate clinics, assign/remove staff members, and open daily queues.

---

## 2. Technology Stack

| Layer | Technologies |
| --- | --- |
| **Backend** | Node.js, Express 5, MongoDB, Mongoose, Socket.IO, JWT (`jsonwebtoken`), `bcryptjs`, Zod, Helmet, CORS, `express-rate-limit` |
| **Frontend** | React 19, TypeScript, Vite 6, Tailwind CSS v4, React Router v7, Axios, Socket.IO Client, Lucide React |
| **Testing** | Vitest, Supertest, `mongodb-memory-server`, React Testing Library, `jsdom`, `socket.io-client` |

---

## 3. Architecture Overview

```mermaid
flowchart LR
  Client["React + TypeScript Client (Vite)"]
  REST["Express 5 REST API (/api/*)"]
  WS["Socket.IO Server (queue:<queueId> rooms)"]
  Services["Service Layer (Auth, Clinic, Queue, Patient, Counter)"]
  DB[("MongoDB + Mongoose")]

  Client -- "HTTPS / JSON + Bearer JWT" --> REST
  Client <-- "WebSocket + JWT Handshake" --> WS
  REST --> Services
  WS --> Services
  Services --> DB
```

MongoDB is the single source of truth. Socket.IO events notify subscribed clients of state changes, and clients fetch the authoritative REST snapshot on reconnect.

---

## 4. Folder Structure

```text
QueueLess/
├── .gitignore
├── README.md
├── client/
│   ├── .env.example
│   ├── index.html
│   ├── package.json
│   ├── tsconfig.json
│   ├── vite.config.ts
│   └── src/
│       ├── App.tsx
│       ├── main.tsx
│       ├── index.css
│       ├── components/         # ConfirmDialog, FeedbackBanner, LoadingSkeleton, ProtectedRoute, StatusBadge
│       ├── context/            # AuthContext
│       ├── hooks/              # useQueueSocket
│       ├── layouts/            # AppLayout
│       ├── pages/              # LoginPage, PatientDashboardPage, StaffDashboardPage, AdminDashboardPage
│       ├── services/           # api.ts, auth.service.ts, clinic.service.ts, patient.service.ts, queue.service.ts, socket.ts
│       ├── tests/              # app.test.tsx, setup.ts
│       ├── types/              # api.ts
│       └── utils/              # format.ts, storage.ts
└── server/
    ├── .env.example
    ├── package.json
    └── src/
        ├── app.js
        ├── server.js
        ├── config/             # database.js
        ├── controllers/        # auth, clinic, patient, queue controllers
        ├── middleware/         # auth, error, validate middlewares
        ├── models/             # User, Clinic, Queue, QueueEntry, QueueCounter, ServiceRecord
        ├── routes/             # auth, clinic, patient, queue routes
        ├── services/           # auth, clinic, patient, queue, queueCounter services
        ├── sockets/            # index.js (handshake auth, room authorization, event emitter)
        ├── tests/              # app.test.js, auth.test.js, models.test.js, queue.test.js, socket.test.js, phase6.test.js
        └── validators/         # auth, clinic, patient, queue Zod schemas
```

---

## 5. Database Models & Relationships

- **`User`**: `name`, unique lowercase `email`, `passwordHash` (`select: false`, stripped in `toJSON`), `role` (`patient` | `staff` | `admin`).
- **`Clinic`**: `name`, `address`, unique uppercase `clinicCode`, `owner` (`User` ref), `staff` (`User[]` ref), `isActive`. Indexes: `clinicCode` (unique), `owner`, `staff`, `isActive`.
- **`Queue`**: `clinic` (`Clinic` ref), `queueDate` (normalized UTC day), `status` (`active` | `paused` | `closed`), `averageServiceDuration`, `config` (`maxCapacity`, `allowGuestJoin`, `tokenPrefix`). Indexes: `{ clinic: 1, queueDate: 1 }` (unique), `{ status: 1, queueDate: 1 }`.
- **`QueueEntry`**: `queue` (`Queue` ref), `tokenNumber`, optional `patient` (`User` ref), `guestDisplayName`, `guestIdentityId` (`select: false`), `idempotencyKeyHash` (`select: false`), `status` (`waiting` | `called` | `serving` | `completed` | `cancelled` | `no_show`). Indexes: `{ queue: 1, tokenNumber: 1 }` (unique), `{ queue: 1, status: 1, tokenNumber: 1 }`, `{ patient: 1, createdAt: -1 }`, partial unique index on `{ queue: 1 }` for `called`/`serving`, partial unique index on `{ queue: 1, idempotencyKeyHash: 1 }`.
- **`QueueCounter`**: `queue` (`Queue` ref, unique), `currentTokenNumber`. Atomically incremented via `findOneAndUpdate`.
- **`ServiceRecord`**: `queueEntry` (`QueueEntry` ref, unique), `startedAt`, `completedAt`, `durationSeconds`.

---

## 6. Authentication & Authorization

- Passwords are hashed with `bcryptjs` (10 rounds) and never returned in API responses.
- Public registration (`POST /api/auth/register`) enforces `role: "patient"` via strict Zod validation to prevent privilege escalation.
- Guest sessions (`POST /api/auth/guest`) receive a signed JWT with `role: "guest"` and `isGuest: true`, stored in `sessionStorage` and blocked from registered-only, staff, and admin endpoints.
- Clinic mutations check `clinic.isOwnedBy(userId)` for admins and `clinic.canAccess(user)` for staff.
- Patient history (`GET /api/patients/me/queue-history`) derives identity exclusively from `req.user.id` in the verified JWT.

---

## 7. Queue Lifecycle & ETA Calculation

```text
WAITING ──▶ CALLED ──▶ SERVING ──▶ COMPLETED
   │          │
   ▼          ▼
CANCELLED  NO_SHOW
```

- **State Transitions**: Enforced atomically with `findOneAndUpdate` status preconditions and a partial unique index ensuring at most one `called` or `serving` entry per queue.
- **ETA Calculation**:
  $$\text{estimatedWaitMinutes} = \left\lceil \frac{(\text{waitingAhead} + \text{currentlyActive}) \times \text{averageSeconds}}{60} \right\rceil$$
  where `averageSeconds` uses the mean of the clinic's latest 10 completed `ServiceRecord` entries (when 10 exist) or falls back to `queue.averageServiceDuration * 60`. All ETAs are explicitly labeled as estimates (`isEstimate: true`, `guaranteed: false`).

---

## 8. Socket.IO Event Architecture

- **Handshake Auth**: `io.use(...)` verifies the JWT from `socket.handshake.auth.token` (or `Authorization: Bearer ...`) using the shared `verifyJwtToken` helper.
- **Authorized Rooms**: `queue:join` validates `queueId` and resolves `queue:<queueId>` internally. Staff/admins require `clinic.canAccess(user)`; patients/guests require an existing `QueueEntry` in that queue.
- **Broadcast Events**: Emitted only after successful DB mutations to `queue:<queueId>`:
  - `queue:created`, `queue:paused`, `queue:resumed`, `queue:closed`
  - `queue:entry_joined`, `queue:entry_called`, `queue:entry_serving`, `queue:entry_completed`, `queue:entry_no_show`, `queue:entry_cancelled`
  - `queue:updated` (emitted alongside each specific event with sanitized fields: `queueId`, `entryId`, `tokenNumber`, `status`, `estimatedWaitMinutes`, `isEstimate`, `guaranteed`, `event`, `timestamp` — no patient names, emails, or secrets).

---

## 9. API Endpoints

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Process health check |
| `POST` | `/api/auth/register` | Public | Register patient account |
| `POST` | `/api/auth/login` | Public | Login & receive JWT |
| `POST` | `/api/auth/guest` | Public | Create restricted guest JWT |
| `GET` | `/api/clinics/code/:clinicCode` | Public | Discover active clinic & queue |
| `POST` | `/api/clinics` | Admin | Create clinic |
| `GET` | `/api/clinics` | Admin | List owned clinics |
| `GET` | `/api/clinics/:clinicId` | Admin (owner) | Get clinic details |
| `PATCH` | `/api/clinics/:clinicId` | Admin (owner) | Update clinic details |
| `PATCH` | `/api/clinics/:clinicId/status` | Admin (owner) | Activate/deactivate clinic |
| `POST` | `/api/clinics/:clinicId/staff` | Admin (owner) | Assign staff by email |
| `DELETE` | `/api/clinics/:clinicId/staff/:staffId` | Admin (owner) | Remove staff member |
| `GET` | `/api/patients/me/queue-history` | Patient (registered) | Paginated visit history |
| `POST` | `/api/queues/clinics/:clinicId/queues` | Staff / Admin | Create daily queue |
| `GET` | `/api/queues/:queueId` | Staff / Admin | Active queue snapshot |
| `GET` | `/api/queues/:queueId/stats` | Staff / Admin | Aggregated queue metrics |
| `PATCH` | `/api/queues/:queueId/status` | Staff / Admin | Pause, resume, or close queue |
| `POST` | `/api/queues/:queueId/entries` | Patient / Guest | Join queue (idempotent) |
| `GET` | `/api/queues/:queueId/entries/:entryId` | Entry owner / Staff | Get entry status & ETA |
| `POST` | `/api/queues/:queueId/next` | Staff / Admin | Call next waiting patient |
| `PATCH` | `/api/queues/:queueId/entries/:entryId/serving` | Staff / Admin | Start serving called patient |
| `PATCH` | `/api/queues/:queueId/entries/:entryId/complete` | Staff / Admin | Complete service & record duration |
| `PATCH` | `/api/queues/:queueId/entries/:entryId/no-show` | Staff / Admin | Mark called entry no-show |
| `PATCH` | `/api/queues/:queueId/entries/:entryId/cancel` | Entry owner | Cancel waiting entry |

---

## 10. Environment Setup & Local Startup

### Backend (`server/.env`)
Copy `server/.env.example` to `server/.env` and configure:
```env
PORT=5000
NODE_ENV=development
MONGODB_URI=<your-mongodb-connection-string>
JWT_SECRET=<your-jwt-secret>
JWT_EXPIRES_IN=1d
CLIENT_URL=http://localhost:5173
```

### Frontend (`client/.env`)
Copy `client/.env.example` to `client/.env`:
```env
VITE_API_URL=http://localhost:5000/api
VITE_SOCKET_URL=http://localhost:5000
```

### Install & Run
```bash
# Terminal 1 — Backend
cd server
npm install
npm run dev

# Terminal 2 — Frontend
cd client
npm install
npm run dev
```

---

## 11. Test Commands & Results

- **Backend** (`cd server && npm test`):
  - Runs Vitest + Supertest against isolated `mongodb-memory-server` instances.
  - Latest verified run: **6 test files passed, 43 tests passed**.
- **Frontend** (`cd client && npm test` and `npm run build`):
  - Runs Vitest + React Testing Library (`jsdom`, mocked API/Socket services) and `tsc -b && vite build`.
  - Latest verified run: **1 test file passed, 5 tests passed**; production build succeeded.

---

## 12. Screenshots (Placeholders)

- `[Placeholder: Login / Register / Guest Screen]`
- `[Placeholder: Patient Dashboard — Clinic Discovery, Token Tracker & History]`
- `[Placeholder: Staff Queue Desk — Metrics, Active Patient & Waiting List]`
- `[Placeholder: Admin Console — Clinic Management, Staff Assignment & Queue Creation]`

---

## 13. Known Limitations

- **Single-node Socket.IO**: Uses the default in-memory Socket.IO adapter; horizontal scaling across multiple backend instances would require a Redis adapter.
- **Compensating rollback for `ServiceRecord`**: `completeService` uses a compensating rollback if `ServiceRecord` update fails, as standalone MongoDB instances without a replica set do not support multi-document ACID transactions.
- **Live MongoDB Atlas verification**: Automated tests run against `mongodb-memory-server`; live Atlas connectivity depends on configuring `MONGODB_URI` in `server/.env`.

---

## 14. AI-Assisted Development and Independent Verification

- **Tooling Used**: Google Antigravity was used to scaffold the backend and frontend architecture, implement models/services/routes/components, and author automated test suites.
- **Independent Verification**: All TypeScript compilation (`tsc -b`), Vite production builds (`vite build`), backend Vitest integration tests (`43` tests across `6` files), frontend Vitest tests (`5` tests), `npm audit --omit=dev` checks (`0` vulnerabilities in both `server/` and `client/`), and `.gitignore` secret-exclusion checks were executed and verified locally.
- **Scope Honesty**: No external deployment, live MongoDB Atlas run, or Code0 extension usage occurred in this environment.
