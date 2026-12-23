# Smart Waste Collection & Recycling Platform — Backend

Production-ready Express.js + TypeScript + MongoDB (Mongoose) API server.

> **Phase 4 status (final backend phase):** all backend features are implemented. This
> adds Stripe Checkout payments (webhook + server-side verification), the public Gemini
> AI waste-management assistant, and MongoDB aggregation analytics for admins, operators,
> and customers on top of all Phase 3 domain APIs (Cloudinary uploads, notifications,
> public catalog, profile, admin management, customer requests, and the operator
> collection → recycling → completion workflow).

## Tech Stack

- **Runtime:** Node.js 20+, Express 5, TypeScript (ESM)
- **Database:** MongoDB with Mongoose
- **Validation:** Zod
- **Security & HTTP:** Helmet, CORS, Morgan
- **File uploads:** Multer (memory storage) + Cloudinary
- **Payments:** Stripe Checkout Sessions + signed webhooks + server-side verification
- **AI:** Google Gemini via `@google/genai` (`gemini-2.5-flash` by default)
- **Auth:** Better Auth (email/password + Google OAuth + JWT plugin) with JWT Bearer verification

## Getting Started

```bash
# 1. Install dependencies
npm install

# 2. Create your local environment file
cp .env.example .env

# 3. Fill in real values in .env, then start MongoDB and run:
npm run dev

# 4. In a second terminal, create the initial ADMIN account (idempotent):
npm run seed:admin
```

The API starts on `http://localhost:5000` by default. Verify it with:

```bash
curl http://localhost:5000/api/health
```

## Scripts

| Script                    | Description                                      |
| ------------------------- | ------------------------------------------------ |
| `npm run dev`             | Start the dev server with `tsx watch`            |
| `npm run build`           | Compile TypeScript from `src/` to `dist/`        |
| `npm start`               | Run the compiled production server               |
| `npm run typecheck`       | Type-check without emitting files                |
| `npm run seed:admin`      | Create/promote the initial ADMIN user (tsx)      |
| `npm run seed:admin:prod` | Run the compiled admin seed (`node dist/...`)    |

## Environment Variables

Copy `.env.example` to `.env` and replace every placeholder. Configuration is validated
with Zod at startup; the process fails fast with a clear message if a variable is missing
or invalid.

| Variable                                                     | Purpose                                          |
| ------------------------------------------------------------ | ------------------------------------------------ |
| `NODE_ENV`, `PORT`, `CLIENT_URL`                             | Runtime, port, and allowed CORS origin           |
| `MONGODB_URI`                                                | MongoDB connection string                        |
| `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`                      | Better Auth configuration                        |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`                   | Google OAuth credentials                         |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Cloudinary image uploads                |
| `GEMINI_API_KEY`                                             | Google Gemini API key. Optional at boot; `POST /api/ai/chat` returns a clean `503` when unset |
| `GEMINI_MODEL`                                               | Optional Gemini model override (default `gemini-2.5-flash`) |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PUBLISHABLE_KEY` | Stripe API secret key, webhook signing secret, and publishable key |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`                | Initial admin account used by `npm run seed:admin`. Development defaults apply when omitted; in production `ADMIN_PASSWORD` is mandatory and must not be the development default. |

## Project Structure

```text
src/
├── config/
│   ├── auth.ts           # Better Auth: MongoDB adapter, email/password, Google, JWT, user fields
│   ├── cloudinary.ts     # Cloudinary SDK configuration
│   ├── db.ts             # MongoDB connection helpers
│   ├── env.ts            # Zod-validated environment config
│   ├── gemini.ts         # Lazy Google Gemini client (clean 503 when unconfigured)
│   └── stripe.ts         # Shared Stripe SDK client
├── controllers/
│   ├── admin/            # Analytics, category, area, operator, and request management
│   ├── customer/         # Analytics + customer collection requests
│   ├── operator/         # Analytics + operator workflow (schedule, collect, recycling, complete)
│   ├── ai.controller.ts
│   ├── auth.controller.ts
│   ├── notification.controller.ts
│   ├── payment.controller.ts # Checkout, webhook, verify-session, payment history
│   ├── profile.controller.ts
│   ├── public.controller.ts
│   └── upload.controller.ts
├── middlewares/
│   ├── auth.ts           # verifyToken (Bearer JWT) + requireRole RBAC guard
│   ├── errorHandler.ts   # 404 + centralized error handler
│   ├── upload.ts         # Multer image upload config (5 MB, images only)
│   └── validate.ts       # Zod request validation middleware
├── models/
│   ├── CollectionRequest.ts
│   ├── Notification.ts
│   ├── Payment.ts
│   ├── ServiceArea.ts
│   ├── User.ts           # Mongoose view of Better Auth's `user` collection
│   ├── WasteCategory.ts
│   └── index.ts
├── routes/
│   ├── admin.routes.ts
│   ├── ai.routes.ts      # Public POST /api/ai/chat
│   ├── auth.routes.ts    # Express-owned auth routes (/api/auth/me)
│   ├── customer.routes.ts
│   ├── notification.routes.ts
│   ├── operator.routes.ts
│   ├── payment.routes.ts # Customer payment endpoints (webhook lives in app.ts)
│   ├── profile.routes.ts
│   ├── public.routes.ts
│   └── upload.routes.ts
├── scripts/
│   └── seedAdmin.ts      # Idempotent initial ADMIN creation
├── services/
│   ├── analytics.service.ts     # MongoDB aggregation pipelines for all analytics endpoints
│   ├── notification.service.ts  # createNotification + notifyAdmins
│   ├── payment.service.ts       # Checkout creation, idempotent PAID/FAILED transitions
│   └── request.service.ts       # Shared request helpers (fees, populate, operator lookup)
├── types/
│   ├── auth.ts           # UserRole / AuthenticatedUser types
│   ├── express.d.ts      # Express Request.user augmentation
│   └── notification.ts   # Notification type constants
├── utils/
│   ├── AppError.ts       # Operational error with HTTP status code
│   ├── asyncHandler.ts   # Async route error wrapper
│   ├── authUser.ts       # getAuthUser helper for protected handlers
│   ├── cloudinaryUpload.ts # Buffer upload, URL → public id, best-effort delete
│   ├── query.ts          # Pagination meta, safe regex escaping, sort parsing
│   └── serialize.ts      # Adds string `id` aliases to lean documents
├── validators/           # Zod schemas for bodies, params, and query strings
├── app.ts                # Express app, middleware, Better Auth mount, /api/health
└── server.ts             # DB connection, HTTP listener, graceful shutdown
```

## Authentication & Authorization

Authentication is handled by **Better Auth** (mounted at `/api/auth/*`), and API routes
accept the JWTs it issues as `Authorization: Bearer <token>` headers.

- **Better Auth endpoints** (handled by Better Auth before `express.json()`):
  - `POST /api/auth/sign-up/email`, `POST /api/auth/sign-in/email` — email/password auth
  - `POST /api/auth/sign-in/social` — Google OAuth (provider `google`)
  - `GET /api/auth/get-session`, `POST /api/auth/sign-out` — session management
  - `GET /api/auth/token` — returns `{ token }` (JWT) for the current session
  - `GET /api/auth/jwks` — public keys used to verify JWTs
- **App endpoint**: `GET /api/auth/me` — protected; returns
  `{ success: true, user: { id, email, name, role } }` for the authenticated user.
- **User fields** (Better Auth `additionalFields`):
  - `role`: `'ADMIN' | 'OPERATOR' | 'CUSTOMER'`, default `'CUSTOMER'`. Server-owned
    (`input: false`), so it cannot be set or changed by clients during sign-up,
    profile update, or OAuth.
  - `phone`: optional string (can be supplied at registration or updated later).
  - `isActive`: boolean, default `true`. Server-owned (`input: false`).
- **Getting a token:** sign in through Better Auth (which sets the session cookie),
  then call `GET /api/auth/token` with that cookie to receive a JWT, or read the
  `set-auth-jwt` response header returned by Better Auth session endpoints.
- **`verifyToken`** (`src/middlewares/auth.ts`): extracts the Bearer token, verifies its
  signature, expiry, issuer, and audience against Better Auth's JWKS, then re-reads the
  user from MongoDB. It rejects missing/invalid tokens (`401`), deleted users (`401`),
  and inactive users (`401`, `isActive !== true`). Role and active status are read from
  the database on every request so changes take effect immediately.
- **`requireRole(...roles)`**: returns `401` if unauthenticated and `403` if the
  authenticated user's role is not allowed. Must be used after `verifyToken`:

  ```ts
  router.get('/admin/users', verifyToken, requireRole('ADMIN'), controller);
  ```

- **Admin seeding:** `npm run seed:admin` creates the initial `ADMIN` account using
  Better Auth's sign-up flow (proper password hashing + credential account), then
  promotes it to `ADMIN` and removes the leftover session. It is idempotent: if an
  admin with that email already exists it makes no changes; if a non-admin account
  already uses the email it refuses to elevate it. Development defaults are
  `admin@smartwaste.local` / `Admin@12345` / `Platform Admin`; in production
  `ADMIN_PASSWORD` must be set to a non-default value.

### Why a separate Better Auth MongoDB client?

Better Auth uses its own native `MongoClient` (`env.MONGODB_URI`) and the `mongodbAdapter`
for its collections (`user`, `session`, `account`, `verification`, `jwks`), while
Mongoose connects to the same database for application models. The adapter is created
without `{ client }`, which keeps it compatible with standalone MongoDB servers (no
multi-document transactions required). During graceful shutdown both clients are closed.

## API Reference

All protected routes require `Authorization: Bearer <JWT>`. Errors use the consistent
shape shown under [API Response Conventions](#api-response-conventions). Lean documents
are returned with both `_id` and a string `id` alias.

### Public — `/api/public` (no auth)

| Method | Path             | Description                                      |
| ------ | ---------------- | ------------------------------------------------ |
| `GET`  | `/categories`    | Active waste categories only                     |
| `GET`  | `/categories/:id`| Single active category (`404` if inactive/missing) |
| `GET`  | `/areas`         | Active service areas only                        |

### Profile — `/api/profile` (any authenticated user)

| Method  | Path | Description |
| ------- | ---- | ----------- |
| `GET`   | `/`  | Full profile of the authenticated user |
| `PATCH` | `/`  | Updates only `name`, `phone`, `image` (blank clears `phone`/`image`); `email`, `role`, `isActive` are stripped and never writable here |

### Uploads — `/api/uploads` (any authenticated user)

- `POST /api/uploads/image` — `multipart/form-data` with an `image` file (JPEG/PNG/WebP/GIF,
  5 MB max). Uploads the buffer to Cloudinary and returns
  `{ success, url, publicId, width, height, format, bytes }`.

### Notifications — `/api/notifications` (any authenticated user)

| Method  | Path         | Description |
| ------- | ------------ | ----------- |
| `GET`   | `/`          | The user's notifications newest first plus `unreadCount` |
| `PATCH` | `/read-all`  | Marks all of the user's unread notifications as read |
| `PATCH` | `/:id/read`  | Marks one notification as read after an ownership check (`404` missing, `403` not the owner) |

### AI Assistant — `/api/ai` (public, no auth)

- `POST /api/ai/chat` — body `{ message: string (1–1000 chars), history?: Array<{ role: 'user' | 'model', text: string }> }`
  (max 20 history entries). Calls Google Gemini (`GEMINI_MODEL`, default `gemini-2.5-flash`)
  with a system instruction that covers waste categories (the active categories are loaded
  from MongoDB into the prompt), how plastic/paper/glass/metal are recycled, the 8-step
  pickup process, and waste-reduction tips, and strictly forbids inventing collection
  records, payment statuses, or platform statistics. Returns `{ success, reply, model }`.
  A missing `GEMINI_API_KEY` returns `503`; upstream quota/auth errors map cleanly to
  `503`/`502` and invalid AI requests to `400`.

### Payments — `/api/payments`

| Method | Path                        | Notes |
| ------ | --------------------------- | ----- |
| `POST` | `/create-checkout-session`  | Customer only. Body `{ requestId }`. Verifies the request is owned by the customer, is `AWAITING_PAYMENT`, has `paymentStatus !== 'PAID'`, `finalFee > 0`, and has no existing `PAID` Payment record. Creates a Stripe Checkout Session (`mode: 'payment'`, success URL `${CLIENT_URL}/dashboard/payments/success?session_id={CHECKOUT_SESSION_ID}`, cancel URL `${CLIENT_URL}/dashboard/payments/cancel?requestId=${requestId}`, metadata `{ requestId, customerId }`) and saves a `PENDING` Payment (`transactionId: session.id`, `method: 'STRIPE'`, `amount: finalFee`). Returns `{ success, sessionId, url }` |
| `POST` | `/webhook`                  | Stripe webhook, no auth. Registered in `src/app.ts` **before** `express.json()` with `express.raw({ type: 'application/json' })`. Verifies the `stripe-signature` header with `STRIPE_WEBHOOK_SECRET`. `checkout.session.completed` idempotently marks the Payment `PAID` and the request `paymentStatus: 'PAID'` + `requestStatus: 'PAID'`, notifying the customer and assigned operator once. `checkout.session.expired` and `payment_intent.payment_failed` mark the Payment `FAILED` and the request `paymentStatus: 'FAILED'` (never `PAID`, never downgrading an already-paid request) so the customer can retry. Unhandled event types and unknown sessions are acknowledged with `200` |
| `POST` | `/verify-session`           | Customer only. Body `{ sessionId }`. Retrieves the session directly from Stripe (never trusting the frontend), requires `payment_status === 'paid'` and `metadata.customerId === req.user.id`, then runs the same idempotent PAID helper as the webhook. Returns `{ success, payment, request }` |
| `GET`  | `/my`                       | Customer only. Own payment records newest first, with the request populated (`requestNumber` is provided both at the top level and under `requestId`) plus pagination (`page`, `limit`) |
| `GET`  | `/:id`                      | Customer only. Single payment with populated request; ownership checked (`404` missing, `403` not the owner) |

For local webhook testing, run `stripe listen --forward-to localhost:5000/api/payments/webhook`
and use the CLI's signing secret as `STRIPE_WEBHOOK_SECRET`.

### Admin — `/api/admin` (`verifyToken` + `requireRole('ADMIN')`)

All list endpoints support `page` (default 1), `limit` (1–100, default 10), `search`,
`sort` (comma-separated fields, prefix `-` for descending), and return
`pagination: { page, limit, total, totalPages, hasNextPage, hasPrevPage }`.

**Analytics** — `GET /analytics` — computed entirely from real MongoDB aggregation
pipelines (no hardcoded values). Response `{ success, summary, charts }`:

- `summary`: `totalCustomers`, `totalOperators`, `totalRequests`, `pendingRequests`
  (`REQUESTED`), `scheduledPickups` (`SCHEDULED`), `completedRequests` (`COMPLETED`),
  `totalWasteCollected` (Σ `items.actualWeight`), `totalRecycledWaste`
  (Σ `items.recyclableWeight`), `totalRevenue` (Σ `PAID` payments).
- `charts`:
  - `monthlyRequests`: `[{ year, month, label, count }]` (by request `createdAt`)
  - `monthlyRevenue`: `[{ year, month, label, revenue }]` (from `PAID` payments)
  - `wasteByCategory`: `[{ categoryId, categoryName, totalWeight }]`
  - `recycledVsNonRecycled`: `{ recyclableWeight, nonRecyclableWeight }`
  - `areaStats`: `[{ areaId, areaName, city, collectionCount, totalWeight }]`
  - `recyclingCenterStats`: `[{ recyclingCenter, totalWeight, recyclableWeight, nonRecyclableWeight, processedItems }]`
  - `statusDistribution`: `[{ status, count }]` (all 9 request statuses, zero-filled)

**Categories** — list also supports `isActive`:

| Method   | Path        | Notes |
| -------- | ----------- | ----- |
| `POST`   | `/categories` | Zod validated. Image is required: send `multipart/form-data` with an `image` file and text fields, or JSON with an `image` URL. Fields: `name`, `description?`, `examples?`, `pricePerKg`, `isActive?` |
| `GET`    | `/categories` | Search matches name, description, and examples |
| `PATCH`  | `/categories/:id` | Partial update; optional new `image` file or URL replaces the old image (old Cloudinary image is deleted best-effort) |
| `DELETE` | `/categories/:id` | Deactivates (`isActive: false`) when referenced by any `CollectionRequest`; otherwise deletes permanently (and removes its Cloudinary image) |

**Areas** — list also supports `isActive`:

| Method   | Path     | Notes |
| -------- | -------- | ----- |
| `POST`   | `/areas` | Body: `name`, `city`, `description?`, `isActive?` |
| `GET`    | `/areas` | Search matches name, city, and description |
| `PATCH`  | `/areas/:id` | Partial update |
| `DELETE` | `/areas/:id` | Deactivates when referenced by any `CollectionRequest`; otherwise deletes permanently |

**Operators** — list also supports `isActive`:

| Method   | Path            | Notes |
| -------- | --------------- | ----- |
| `POST`   | `/operators`    | Creates the account through Better Auth `signUpEmail`, promotes it to `OPERATOR`, deletes the signup session, stores optional `phone`/`image` (also accepts multipart `image`). Body: `name`, `email`, `password` (≥ 8 chars), `phone?`, `image?` |
| `GET`    | `/operators`    | Lists operators with `assignedRequestsCount`, `activeRequestsCount`, `completedRequestsCount` |
| `GET`    | `/operators/:id`| Operator details + all `assignedRequests` |
| `PATCH`  | `/operators/:id`| Updates `name`, `phone`, `image` (or multipart file), or `isActive`; email/role cannot change |
| `DELETE` | `/operators/:id`| Deactivates when the operator has any `CollectionRequest`; otherwise deletes the user plus Better Auth account/session records |

**Requests** — filters `requestStatus`, `paymentStatus`; search matches `requestNumber`,
pickup address, and customer name:

| Method  | Path                       | Notes |
| ------- | -------------------------- | ----- |
| `GET`   | `/requests`                | All requests with populated customer, operator, area summaries |
| `GET`   | `/requests/:id`            | Full details with populated customer, operator, and area |
| `PATCH` | `/requests/:id/approve`    | Body `{ operatorId }`. Only from `REQUESTED`; operator must exist, be an `OPERATOR`, and be active. Assigns operator, sets `APPROVED`, notifies customer + operator |
| `PATCH` | `/requests/:id/reassign`   | Body `{ operatorId }`. Only while `APPROVED` or `SCHEDULED`; new operator must be active and different. Notifies old operator, new operator, and customer |
| `PATCH` | `/requests/:id/reject`     | Body `{ rejectionReason }` (required). Allowed from `REQUESTED`, `APPROVED`, or `SCHEDULED`; sets `REJECTED` and notifies customer |

### Customer — `/api/customer` (`verifyToken` + `requireRole('CUSTOMER')`)

| Method  | Path               | Notes |
| ------- | ------------------ | ----- |
| `POST`  | `/requests`        | Body: `items: [{ categoryId, estimatedWeight, description?, wasteImage? }]`, `pickupAddress`, `areaId`, `preferredDate`, `preferredTimeSlot`, `instructions?`. Every category and the area must exist and be active; duplicate categories are rejected. Snapshots `categoryName`/`unitPrice`, computes `estimatedFee = Σ(estimatedWeight × pricePerKg)`, generates a unique `REQ-YYYYMMDD-XXXX` number, sets `REQUESTED`/`UNPAID`, and notifies all active admins. Accepts JSON or multipart (with `items` as a JSON string) |
| `GET`   | `/requests`        | Only the authenticated customer's requests; supports `search` (request number), `requestStatus`, `sort`, pagination |
| `GET`   | `/requests/:id`    | Ownership checked (`403` for other customers' requests) |
| `PATCH` | `/requests/:id/cancel` | Ownership checked; allowed in `REQUESTED`, `APPROVED`, or `SCHEDULED`. Sets `CANCELLED` and notifies admins (and the assigned operator, if any) |
| `GET`   | `/analytics`       | Own analytics only. Returns `{ success, summary, statusOverview, recentRequests }`. `summary`: `totalRequests`, `pendingRequests`, `scheduledPickups`, `completedCollections`, `totalWasteCollected`, `totalAmountPaid` (Σ `PAID` payments); `statusOverview`: `[{ status, count }]`; `recentRequests`: latest 5 own requests (populated, newest first) |

### Operator — `/api/operator` (`verifyToken` + `requireRole('OPERATOR')`)

All routes only operate on requests where `operatorId === req.user.id` (`403` otherwise).
Lists support `search` (request number, address, customer name), `requestStatus`, `sort`,
and pagination.

| Method  | Path                 | Notes |
| ------- | -------------------- | ----- |
| `GET`   | `/requests`          | Only requests assigned to the authenticated operator |
| `GET`   | `/requests/:id`      | Ownership checked |
| `PATCH` | `/requests/:id/schedule` | Only from `APPROVED`. Body `{ confirmedDate, confirmedTimeSlot }`; sets `SCHEDULED`, notifies customer |
| `PATCH` | `/requests/:id/collect`  | Only from `SCHEDULED`. Body `{ items: [{ categoryId, actualWeight }], collectionProofImage?, collectionNotes? }` (JSON, or multipart with `items` as JSON and a `collectionProofImage` file). Every request item must be supplied with `actualWeight > 0`. Computes `finalFee = Σ(actualWeight × saved unitPrice)` on the server, sets `collectedAt`, moves to `AWAITING_PAYMENT`, and notifies customer |
| `PATCH` | `/requests/:id/recycling` | Only when `requestStatus === 'PAID'` and `paymentStatus === 'PAID'`. Body `{ items: [{ categoryId, recyclableWeight, nonRecyclableWeight, recyclingCenter?, processingNotes? }] }`. Each item must satisfy `|recyclableWeight + nonRecyclableWeight − actualWeight| < 0.001`; marks that item `processingStatus: 'PROCESSED'` |
| `PATCH` | `/requests/:id/complete`  | Only when `requestStatus === 'PAID'` and every item is `processingStatus === 'PROCESSED'`. Sets `COMPLETED` and notifies customer + all active admins |
| `GET`   | `/analytics`             | Strictly scoped to this operator's assigned requests. Returns `{ success, summary, charts }`. `summary`: `totalAssigned`, `newAssigned` (`APPROVED`), `scheduledPickups` (`SCHEDULED`), `collectedRequests` (`COLLECTED` + `AWAITING_PAYMENT` + `PAID`), `completedRequests` (`COMPLETED`), `totalCollectedWeight`; `charts`: `monthlyCollections` (`[{ year, month, label, count }]`), `wasteByCategory` (`[{ categoryId, categoryName, totalWeight }]`) |

### Collection Request Workflow

```text
Customer creates        REQUESTED   (payment UNPAID)
Admin approves          APPROVED    (operator assigned)
Operator schedules      SCHEDULED
Operator collects       AWAITING_PAYMENT  (finalFee computed from snapshots)
Customer pays (Stripe)  PAID / paymentStatus PAID   (webhook or verify-session)
Operator recycles items item.processingStatus = PROCESSED
Operator completes      COMPLETED

Admin can reject:       REQUESTED | APPROVED | SCHEDULED  -> REJECTED (reason required)
Admin can reassign:     APPROVED | SCHEDULED              -> operatorId replaced
Customer can cancel:    REQUESTED | APPROVED | SCHEDULED  -> CANCELLED
```

Notification types: `REQUEST_CREATED`, `REQUEST_APPROVED`, `REQUEST_ASSIGNED`,
`REQUEST_UNASSIGNED`, `REQUEST_REASSIGNED`, `REQUEST_REJECTED`, `REQUEST_CANCELLED`,
`REQUEST_SCHEDULED`, `REQUEST_COLLECTED`, `REQUEST_COMPLETED`, `PAYMENT_SUCCESS`.

## Data Models

| Model              | Collection purpose                                                                 |
| ------------------ | ---------------------------------------------------------------------------------- |
| `User`             | Mongoose view of Better Auth's `user` collection (profile, `role`, `phone`, `isActive`) |
| `WasteCategory`    | Waste types with pricing, examples, image, and active flag                         |
| `ServiceArea`      | Pickup zones/cities                                                                |
| `CollectionRequest`| Pickup request, item snapshots, scheduling, weighing, fees, processing and statuses |
| `Payment`          | Stripe payment attempts (`PENDING`/`PAID`/`FAILED`) linked to a request with gateway response |
| `Notification`     | User notifications, optionally linked to a request                                 |

### Design Notes

- `CollectionRequest.items[].unitPrice` and `categoryName` are snapshots taken when the
  request is created, so later category edits never change historical requests.
- `requestStatus` and `paymentStatus` are **separate fields with separate enums** and are
  never derived from one another.
- `customerId`, `operatorId`, `userId`, and `Payment.customerId` are `ObjectId` refs to
  the `User` model. Better Auth's MongoDB adapter stores users with ObjectId `_id`s and
  exposes them as the string `id` / JWT `sub`, so convert incoming IDs with
  `new Types.ObjectId(id)` when querying these fields; `.populate('customerId')` /
  `.populate('operatorId')` resolve against the shared `user` collection.
- The Mongoose `User` model sets `autoIndex: false` / `autoCreate: false` because Better
  Auth owns index creation on its collections (including the unique index on
  `user.email`).
- Unique indexes are defined on `WasteCategory.name`, `CollectionRequest.requestNumber`,
  and `Payment.transactionId`.
- `upload` uses Multer memory storage and accepts JPEG, PNG, WebP, and GIF images up to
  5 MB each; `src/utils/cloudinaryUpload.ts` streams those buffers to Cloudinary and
  best-effort deletes replaced/removed Cloudinary images (external URLs are never deleted).
- `POST /api/payments/webhook` is registered in `src/app.ts` before `express.json()` with
  `express.raw({ type: 'application/json' })` so Stripe signature verification always sees
  the untouched raw body.
- The webhook and `POST /api/payments/verify-session` share `markPaymentPaid()` in
  `src/services/payment.service.ts`, which uses atomic conditional updates and only lets a
  single call transition a request to `PAID` and emit the customer/operator notifications;
  duplicate webhook deliveries and verify-after-webhook calls are no-ops.
- `GEMINI_API_KEY` is optional at boot so the server runs without AI configured;
  `src/config/gemini.ts` creates the client lazily and throws a clean `503` when the key is
  missing.
- All analytics numbers and chart datasets come from MongoDB aggregation pipelines in
  `src/services/analytics.service.ts` (including `$lookup` for area names), scoped by
  `operatorId` / `customerId` for the operator and customer endpoints.

## API Response Conventions

Success:

```json
{ "success": true, "status": "ok", "timestamp": "2026-01-01T00:00:00.000Z" }
```

Errors (consistent shape from `errorHandler`):

```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [{ "field": "name", "message": "Category name is required" }]
}
```

Handled error types include `AppError`, Zod validation errors, Mongoose validation/cast
errors, duplicate key errors (`409`), Multer upload errors, and malformed JSON bodies.



#   w a s t e - s e r v e r  
 