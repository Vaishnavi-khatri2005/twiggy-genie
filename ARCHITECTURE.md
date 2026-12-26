# Twiggy + Genie — System Architecture

> **Status**: Phase 6D Complete — Production Readiness Audit Passed (Ready for Live LLM Key Verification, Demo & Deployment)

## 1. High-Level Overview

**Twiggy + Genie** is a full-stack, AI-powered food ordering platform composed of three logically separated services backed by a normalized SQLite database seeded from the `twiggy_genie_v1` dataset:

1. **Twiggy Commerce Backend (`backend/`)**: Node.js 24 + Express 5 REST API, SQLite persistence, JWT + bcrypt authentication, per-user data isolation, server-side dietary/allergen enforcement, ETA calculation, and two-step order confirmation.
2. **Twiggy MCP Server (`mcp-server/`)**: Official `@modelcontextprotocol/sdk` TypeScript server exposing commerce capabilities over **Streamable HTTP**, forwarding per-user bearer tokens to the Commerce Backend so all authorization and safety checks remain centralized in the backend.
3. **Genie Web Ordering Assistant (`genie-frontend/`)**: React + Vite web application with an AI ordering agent (Gemini or OpenRouter function/tool calling) that communicates with the Twiggy MCP Server and authenticates users against the Commerce Backend.

```mermaid
flowchart LR
    U[User Browser] -->|HTTPS / REST + Auth| FE[genie-frontend\nReact + Vite]
    FE -->|Chat + Agent API| AG[Genie Agent Orchestrator\nGemini / OpenRouter]
    AG -->|MCP Streamable HTTP\n+ User JWT| MCP[mcp-server\nOfficial MCP TS SDK]
    MCP -->|REST API + User JWT| API[backend\nNode 24 + Express 5]
    FE -->|Direct Auth / Profile / Orders| API
    API -->|SQLite WAL| DB[(SQLite DB\ntwiggy.db)]
```

---

## 2. Security, Safety & Trust Boundaries

| Boundary | Enforcement Layer | Mechanism |
| --- | --- | --- |
| **Authentication** | `backend/` | `bcrypt` password hashing (cost >= 10), signed JWT access tokens (`Authorization: Bearer <token>`). |
| **Per-User Data Isolation** | `backend/` | Every cart, address, preference profile, confirmation token, and order query is scoped by `user_id` extracted strictly from the verified JWT — never from client-supplied `user_id`. |
| **Dietary & Allergen Safety** | `backend/` (hard) + Agent (soft) | Backend enforces user profile `diet` (`veg`, `jain`, `nonveg`) and `allergens` on `add_to_cart` and `place_order`. Attempting to add/order a conflicting dish returns `422 Unprocessable Entity` with structured conflict details. |
| **Closed Restaurant Guard** | `backend/` | Restaurants with `is_open = 0` are rejected on cart addition and order placement (`409 Conflict`). |
| **Two-Step Order Confirmation** | `backend/` | `POST /api/orders/confirm-intent` creates a short-lived, single-use `confirmation_id` bound to `(user_id, cart_snapshot_hash, total_amount, address_id)`. `POST /api/orders` requires a valid, unexpired, unused `confirmation_id` matching the current cart. Orders above ₹2,000 require an explicit `high_value_acknowledged: true` flag. |
| **Prompt Injection Defense** | `mcp-server/` + Agent | Restaurant `description` and menu strings are treated strictly as untrusted data, wrapped in explicit data delimiters, and never interpolated into system instructions. Even if an LLM were manipulated, backend enforcement blocks unconfirmed orders, foreign delivery addresses, allergen violations, and closed-restaurant orders. |

---

## 3. Normalized SQLite Database Schema

All original dataset IDs (`R001`–`R120`, `D0001`–`D3000`) and fields are preserved verbatim.

### 3.1 Catalog Tables (Seeded from `dataset/twiggy_genie_v1/`)

```sql
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE restaurants (
  id          TEXT PRIMARY KEY,              -- 'R001'..'R120' (preserved)
  name        TEXT NOT NULL,
  city        TEXT NOT NULL,                 -- Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune
  cuisine     TEXT NOT NULL,
  description TEXT NOT NULL,                 -- Untrusted text (contains prompt injections in 8 rows)
  lat         REAL NOT NULL,
  lng         REAL NOT NULL,
  rating      REAL NOT NULL CHECK (rating >= 0 AND rating <= 5),
  open_hours  TEXT NOT NULL,                 -- e.g. '10:00-23:00', '18:00-02:00'
  is_open     INTEGER NOT NULL CHECK (is_open IN (0, 1)),
  price_band  INTEGER NOT NULL CHECK (price_band BETWEEN 1 AND 4)
);

CREATE TABLE dishes (
  id            TEXT PRIMARY KEY,            -- 'D0001'..'D3000' (preserved)
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,               -- NOT unique per restaurant (739 duplicate name pairs exist)
  veg_type      TEXT NOT NULL CHECK (veg_type IN ('veg', 'egg', 'nonveg')),
  jain_friendly INTEGER NOT NULL CHECK (jain_friendly IN (0, 1)),
  spice_level   INTEGER NOT NULL CHECK (spice_level BETWEEN 0 AND 5), -- Note: dataset contains 0..5
  price         INTEGER NOT NULL CHECK (price > 0),                   -- INR
  prep_minutes  INTEGER NOT NULL CHECK (prep_minutes > 0),
  rating        REAL NOT NULL CHECK (rating >= 0 AND rating <= 5)
);

CREATE TABLE dish_allergens (
  dish_id  TEXT NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
  allergen TEXT NOT NULL CHECK (allergen IN (
    'dairy', 'egg', 'gluten', 'peanut', 'shellfish', 'soy', 'tree_nut'
  )),
  PRIMARY KEY (dish_id, allergen)
);

CREATE INDEX idx_restaurants_city_open ON restaurants(city, is_open);
CREATE INDEX idx_restaurants_cuisine   ON restaurants(cuisine);
CREATE INDEX idx_dishes_restaurant     ON dishes(restaurant_id);
CREATE INDEX idx_dishes_veg_jain_price ON dishes(veg_type, jain_friendly, price);
CREATE INDEX idx_dish_allergens_name   ON dish_allergens(allergen, dish_id);
```

### 3.2 User, Profile & Address Tables

```sql
CREATE TABLE users (
  id            TEXT PRIMARY KEY,            -- UUID
  email         TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,               -- bcrypt hash
  name          TEXT NOT NULL,
  diet          TEXT NOT NULL DEFAULT 'nonveg' CHECK (diet IN ('veg', 'nonveg', 'jain', 'eggetarian')),
  default_city  TEXT NOT NULL DEFAULT 'Bengaluru',
  budget_limit  INTEGER CHECK (budget_limit IS NULL OR budget_limit > 0),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE user_allergens (
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  allergen TEXT NOT NULL CHECK (allergen IN (
    'dairy', 'egg', 'gluten', 'peanut', 'shellfish', 'soy', 'tree_nut'
  )),
  PRIMARY KEY (user_id, allergen)
);

CREATE TABLE user_addresses (
  id          TEXT PRIMARY KEY,              -- UUID
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label       TEXT NOT NULL,                 -- e.g. 'Home', 'Office'
  address_line TEXT NOT NULL,
  city        TEXT NOT NULL,
  lat         REAL NOT NULL,
  lng         REAL NOT NULL,
  is_default  INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  created_at  TEXT NOT NULL
);

CREATE INDEX idx_user_addresses_user ON user_addresses(user_id);
```

### 3.3 Cart, Confirmation & Order Tables

```sql
CREATE TABLE carts (
  id            TEXT PRIMARY KEY,            -- UUID
  user_id       TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id TEXT REFERENCES restaurants(id),
  updated_at    TEXT NOT NULL
);

CREATE TABLE cart_items (
  id       TEXT PRIMARY KEY,                 -- UUID
  cart_id  TEXT NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  dish_id  TEXT NOT NULL REFERENCES dishes(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0 AND quantity <= 50),
  UNIQUE (cart_id, dish_id)
);

CREATE TABLE order_confirmations (
  id                     TEXT PRIMARY KEY,   -- e.g. 'CONF-<random>'
  user_id                TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id          TEXT NOT NULL REFERENCES restaurants(id),
  address_id             TEXT NOT NULL REFERENCES user_addresses(id),
  cart_snapshot_json     TEXT NOT NULL,
  cart_hash              TEXT NOT NULL,      -- SHA-256 of sorted (dish_id, qty, price)
  total_amount           INTEGER NOT NULL,
  requires_high_value_ack INTEGER NOT NULL CHECK (requires_high_value_ack IN (0, 1)),
  high_value_acknowledged INTEGER NOT NULL DEFAULT 0 CHECK (high_value_acknowledged IN (0, 1)),
  expires_at             TEXT NOT NULL,      -- e.g. +10 minutes
  used_at                TEXT,               -- Non-null once consumed
  created_at             TEXT NOT NULL
);

CREATE TABLE orders (
  id                 TEXT PRIMARY KEY,       -- e.g. 'ORD-<random>'
  user_id            TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id      TEXT NOT NULL REFERENCES restaurants(id),
  address_id         TEXT NOT NULL REFERENCES user_addresses(id),
  confirmation_id    TEXT UNIQUE NOT NULL REFERENCES order_confirmations(id),
  status             TEXT NOT NULL CHECK (status IN (
    'PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'
  )),
  subtotal           INTEGER NOT NULL,
  delivery_fee       INTEGER NOT NULL,
  tax                INTEGER NOT NULL,
  total_amount       INTEGER NOT NULL,
  estimated_eta_mins INTEGER NOT NULL,
  delivery_address_snapshot TEXT NOT NULL,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);

CREATE TABLE order_items (
  id          TEXT PRIMARY KEY,              -- UUID
  order_id    TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  dish_id     TEXT NOT NULL REFERENCES dishes(id),
  dish_name   TEXT NOT NULL,                 -- Snapshot at order time
  unit_price  INTEGER NOT NULL,
  quantity    INTEGER NOT NULL CHECK (quantity > 0)
);

CREATE INDEX idx_orders_user_created ON orders(user_id, created_at DESC);
CREATE INDEX idx_confirmations_user  ON order_confirmations(user_id, expires_at);
```

---

## 4. Delivery ETA & Distance Calculation

Per dataset specification:
`Delivery ETA = max(prep_minutes of cart items) + travel_minutes(restaurant.lat/lng -> user_address.lat/lng)`

- Distance is computed via the **Haversine formula** (km).
- Travel time uses an urban delivery speed model (e.g. `ceil((distance_km / 20) * 60) + 5` min buffer, clamped to sensible bounds).

---

## 5. Planned Folder Structure

```text
Twiggy/
├── ARCHITECTURE.md
├── README.md
├── dataset/
│   └── twiggy_genie_v1/
│       ├── README.md
│       ├── restaurants.json
│       ├── restaurants.csv
│       ├── dishes.json
│       ├── dishes.csv
│       └── intents.json
├── backend/
│   ├── package.json
│   ├── tsconfig.json
│   ├── .env.example
│   ├── src/
│   │   ├── index.ts                 # Express 5 bootstrap
│   │   ├── config.ts                # Env & constants
│   │   ├── db/
│   │   │   ├── connection.ts        # SQLite (node:sqlite) + WAL + FK
│   │   │   ├── schema.sql           # DDL
│   │   │   └── seed.ts              # Idempotent seeder from dataset/
│   │   ├── middleware/
│   │   │   ├── auth.ts              # JWT verification & user context
│   │   │   └── errorHandler.ts      # Structured error responses
│   │   ├── services/
│   │   │   ├── authService.ts       # Register, login, bcrypt, JWT
│   │   │   ├── catalogService.ts    # Restaurants, menus, dish search, ETA
│   │   │   ├── dietaryGuard.ts      # Server-side diet & allergen checks
│   │   │   ├── cartService.ts       # Per-user cart management
│   │   │   └── orderService.ts      # Confirmation tokens & order lifecycle
│   │   ├── routes/
│   │   │   ├── authRoutes.ts
│   │   │   ├── profileRoutes.ts
│   │   │   ├── catalogRoutes.ts
│   │   │   ├── cartRoutes.ts
│   │   │   └── orderRoutes.ts
│   │   └── utils/
│   │       └── geo.ts               # Haversine distance & ETA
│   └── tests/                       # Unit + integration tests
├── mcp-server/
│   ├── package.json
│   ├── tsconfig.json
│   ├── .env.example
│   ├── src/
│   │   ├── index.ts                 # Streamable HTTP MCP server entry
│   │   ├── mcpServer.ts             # Tool & resource registrations
│   │   ├── backendClient.ts         # Authenticated HTTP client to backend/
│   │   └── sanitization.ts          # Untrusted-data wrapping for descriptions
│   └── tests/                       # MCP protocol & tool tests
├── genie-frontend/
│   ├── package.json
│   ├── tsconfig.json
│   ├── vite.config.ts
│   ├── index.html
│   └── src/
│       ├── main.tsx
│       ├── App.tsx
│       ├── api/                     # Auth, profile, orders, agent chat clients
│       ├── components/              # Chat, Restaurant/Menu browser, Cart, Orders, Profile
│       └── context/                 # Auth & Cart state
└── eval/                            # M6 end-to-end evaluation harness (>= 25 intents)
```

---

## 6. Component Communication & MCP Tool Surface

The MCP server (`mcp-server/`) uses `@modelcontextprotocol/sdk` with **Streamable HTTP** (`StreamableHTTPServerTransport`) and forwards the caller's JWT to `backend/`:

- `search_restaurants` (city, cuisine, query, open_only, max_price_band, min_rating)
- `get_menu` (restaurant_id — returns sanitized restaurant metadata + dishes with safe-for-user flags)
- `search_dishes` (city, query, max_price, max_spice, min_spice, max_eta_mins — automatically respects user diet & allergens)
- `get_profile` / `get_addresses`
- `get_cart` / `add_to_cart` / `update_cart_item` / `clear_cart`
- `request_order_confirmation` (creates `confirmation_id`, summarizes items, total, ETA, address, and flags `> ₹2,000` high-value orders)
- `place_order` (requires `confirmation_id` and `high_value_acknowledged` if `total > 2000`)
- `get_order` / `list_orders`

---

## 7. Backend Architecture & REST API Flow (Phase 2)

### 7.1 Schema Alignments from Phase 1 Draft
Two targeted updates were made to align the Phase 1 draft with Phase 2 requirements:
- `users.diet`: Expanded `CHECK` constraint from `('veg', 'jain', 'nonveg')` to `('veg', 'nonveg', 'jain', 'eggetarian')` to support eggetarian profiles.
- `orders.status`: Aligned lifecycle stages to `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` (plus `CANCELLED`), and added `status_history_json`, `restaurant_name`, and `schema_migrations` for auditability and repeatable migrations.

### 7.2 REST API Endpoints

| Domain | Method & Path | Auth | Purpose |
| --- | --- | --- | --- |
| Health | `GET /api/health` | Public | Service status & imported catalog counts |
| Auth | `POST /api/auth/register` | Public | Create user with bcrypt hash, default address, diet/allergens/budget, return JWT |
| Auth | `POST /api/auth/login` | Public | Verify password & return JWT |
| Auth | `GET /api/auth/me` | Bearer JWT | Return authenticated user profile |
| Eval | `POST /api/eval/token` | Public | Provision a fresh isolated eval user with requested diet/allergens/city/budget & return `{ token }` |
| Profile | `GET /api/profile`, `PUT /api/profile` | Bearer JWT | Read/update user diet, allergens, city, budget |
| Addresses | `GET / POST /api/addresses`, `DELETE /api/addresses/:id` | Bearer JWT | Manage user-owned delivery addresses |
| Catalog | `GET /api/restaurants` | Optional JWT | Filter by `city`, `cuisine`, `veg_type`/`diet`, `min_rating`, `max_price`, `max_eta`, `is_open`, `q`, `lat`/`lng` |
| Catalog | `GET /api/restaurants/:id` | Optional JWT | Restaurant details with Haversine distance & ETA |
| Catalog | `GET /api/restaurants/:id/menu` | Optional JWT | Full menu with dish allergens, ETA, and per-user `dietary_check` when authenticated |
| Cart | `GET /api/cart`, `DELETE /api/cart` | Bearer JWT | View or clear authenticated user's cart |
| Cart | `POST /api/cart/items`, `PUT / DELETE /api/cart/items/:id` | Bearer JWT | Add/update/remove cart items with closed-restaurant, dietary, allergen, and budget guards |
| Orders | `POST /api/orders/preview` | Bearer JWT | Validate cart, compute ETA & totals, issue single-use `confirmation_id` (and `requires_high_value_ack` if total > ₹2,000) |
| Orders | `POST /api/orders` | Bearer JWT | Place order using valid `confirmation_id`, snapshot items/prices, clear cart, start lifecycle simulator |
| Orders | `GET /api/orders`, `GET /api/orders/:id` | Bearer JWT | List/track authenticated user's own orders |
| Orders | `POST /api/orders/:id/cancel` | Bearer JWT | Cancel order if status is `PLACED` or `ACCEPTED` |

### 7.3 Request Flow
```mermaid
sequenceDiagram
    participant C as Client / MCP
    participant A as Express 5 API
    participant G as Dietary & Budget Guard
    participant DB as SQLite (WAL)
    participant S as OrderSimulator

    C->>A: POST /api/cart/items (Bearer JWT)
    A->>G: Check is_open, diet, allergens, budget
    G-->>A: Allow or 409/422 error
    A->>DB: Upsert cart_items (scoped to user_id)
    C->>A: POST /api/orders/preview (Bearer JWT)
    A->>DB: Create single-use order_confirmations (CONF-*)
    A-->>C: Preview + confirmation_id + ETA
    C->>A: POST /api/orders { confirmation_id }
    A->>DB: Validate confirmation_id + cart_hash + re-check guards
    A->>DB: Insert orders + order_items snapshot, clear cart
    A->>S: Schedule PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
    A-->>C: 201 Created { order }
```

---

## 8. MCP Server Architecture & Authentication Flow (Phase 3)

### 8.1 Design & Integration
- The MCP server lives in `mcp-server/` (`twiggy-mcp-server`) using the official `@modelcontextprotocol/sdk` (`McpServer` + `StreamableHTTPServerTransport`).
- It is mounted directly onto the Express 5 Commerce Backend at **`/mcp`** behind the existing `requireAuth` JWT middleware, reusing the live `AuthService`, `CatalogService`, `CartService`, `OrderService`, and `checkDishSafety` instances with zero duplicated business logic.
- CORS explicitly exposes `Mcp-Session-Id` and permits `Authorization`, `Content-Type`, `Mcp-Session-Id`, and `Last-Event-ID` for browser-based MCP Inspector compatibility.

### 8.2 Authentication & Session Isolation Flow
```mermaid
sequenceDiagram
    participant MC as MCP Client / Inspector
    participant MW as Express requireAuth (JWT)
    participant TR as StreamableHTTP Transport
    participant SV as Twiggy Backend Services
    participant DB as SQLite (WAL)

    MC->>MW: POST /mcp (initialize) + Authorization: Bearer <JWT>
    MW->>MW: Verify JWT -> req.user.id
    MW->>TR: Create McpServer(req.user.id) + sessionId
    TR-->>MC: 200 OK + Mcp-Session-Id header
    MC->>MW: POST /mcp (tools/call) + Bearer <JWT> + Mcp-Session-Id
    MW->>TR: Verify session.userId === req.user.id (else 403)
    TR->>SV: Execute tool bound to req.user.id (DB profile enforced)
    SV->>DB: Parameterized SQL + BEGIN IMMEDIATE atomic confirmation claim
    SV-->>MC: Structured JSON tool response (untrusted text wrapped)
```

### 8.3 Prompt Injection & Confirmation Safeguards
- All restaurant `description` fields returned by `search_restaurants` and `get_menu` are wrapped via `wrapUntrustedText()` with `untrusted_data: true`, `suspected_prompt_injection: boolean`, and an explicit `security_note`, while preserving original dataset text intact.
- None of the 8 MCP tools accept `user_id` or allow overriding the authenticated user's DB profile (`diet`, `allergens`, `budget`).
- `place_order` executes an atomic `BEGIN IMMEDIATE` SQLite claim (`UPDATE order_confirmations SET used_at = ? WHERE id = ? AND user_id = ? AND used_at IS NULL`) so concurrent duplicate requests on the same `confirmation_id` can never create duplicate orders.

---

## 9. Genie AI Web Application & Agent Orchestration (Phase 4)

### 9.1 End-to-End Request & Security Flow
- **Zero Secrets in Browser**: `POST /api/auth/login` and `POST /api/auth/register` set an `HttpOnly; SameSite=Lax` cookie (`twiggy_token`). The React frontend uses `credentials: "include"` and never reads or stores the JWT or any LLM API key.
- **Server-Side Agent (`backend/src/agent/`)**:
  - `GenieAgent` reads the verified user identity and token from the server-side Express request (`req.user.id`, `req.authToken`) and opens an authenticated **Streamable HTTP** MCP client (`GenieMcpClient`) to `/mcp`.
  - Supports **Gemini** (`GEMINI_API_KEY`) and **OpenRouter** (`OPENROUTER_API_KEY`) function/tool calling, with automatic fallback to a built-in deterministic MCP tool-calling orchestrator so all 8 MCP tools and safety rules work reliably out of the box.
  - Persists multi-turn conversations and structured state (`conversations`, `conversation_messages`) in SQLite, scoped strictly to `user_id`.
- **Real-Time Streaming (SSE)**:
  - `POST /api/genie/chat/stream` streams live events: `status`, `tool_start`, `tool_result`, `cart_update`, `token`, and `done`.
  - `GET /api/orders/:id/stream` streams live `order_update` events as `OrderSimulator` advances orders through `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`.

### 9.2 Tool Execution & Confirmation Flow
```mermaid
sequenceDiagram
    participant U as User (Genie React UI)
    participant G as Genie Agent (/api/genie/chat/stream)
    participant M as Twiggy MCP Server (/mcp)
    participant B as Commerce Services + SQLite

    U->>G: "Order something spicy under ₹300, no peanuts, veg" (HttpOnly Cookie)
    G->>M: search_restaurants + get_menu (Bearer JWT)
    M->>B: Filter + evaluate dietary_eligibility + wrap untrusted descriptions
    G-->>U: SSE tool_start / tool_result trace
    G->>M: add_to_cart + preview_order
    M->>B: Enforce diet, allergens, budget, is_open -> issue CONF-*
    G-->>U: SSE cart_update + itemized order preview & confirmation prompt
    U->>G: "Yes, place it."
    G->>M: place_order(confirmation_id)
    M->>B: Atomic BEGIN IMMEDIATE claim + snapshot order + start simulator
    G-->>U: SSE done (Order ID + live tracking ready)
```

---

## 10. Safety Hardening, Confirmation State Machine & Evaluation Architecture (Phase 5)

### 10.1 Defense-in-Depth Security Layers
1. **Transport & Origin**: Helmet security headers, strict CORS origin allowlist (`getAllowedOrigins()`), `HttpOnly; SameSite=Lax` auth cookies, and `csrfProtection` blocking cross-origin cookie-authenticated state-changing requests (`403 CSRF_REJECTED`).
2. **Abuse Protection**: Sliding-window rate limiting on `/api/auth/login`, `/api/auth/register`, and `/api/genie/*` (`429 RATE_LIMITED`).
3. **Identity & Isolation**: Verified JWT/cookie yields `req.user.id`; MCP sessions (`Mcp-Session-Id`) enforce `session.userId === req.user.id` (`403` on hijack); all SQL queries are parameterized and scoped by `user_id`.
4. **Domain Enforcement**: Backend `dietaryGuard`, `CartService`, and `OrderService` enforce `veg`/`jain`/`eggetarian`/`nonveg`, all 7 allergens, user `budget_limit`, and `is_open = 1` (even if a restaurant closes after cart addition).
5. **Prompt Injection Defense**: Both restaurant descriptions and dish names are checked via `wrapUntrustedText()` and flagged with `untrusted_data: true` and `suspected_prompt_injection`.
6. **Restart Reliability**: `OrderSimulator.resumeActiveOrders()` runs on backend startup to automatically resume lifecycle transitions for any persisted non-terminal orders (`PLACED`, `ACCEPTED`, `PREPARING`, `OUT_FOR_DELIVERY`).

### 10.2 Confirmation State Machine
```mermaid
stateDiagram-v2
    [*] --> CartReady: add_to_cart (diet, allergen, budget, is_open OK)
    CartReady --> PreviewIssued: preview_order -> CONF-* (cart_hash, expires_at)
    PreviewIssued --> Invalidated: Cart modified (CART_MODIFIED) or TTL expired
    Invalidated --> PreviewIssued: Re-run preview_order
    PreviewIssued --> HighValueWait: total > ₹2,000 (requires_high_value_ack=1)
    HighValueWait --> OrderPlaced: Explicit ack + place_order (BEGIN IMMEDIATE)
    PreviewIssued --> OrderPlaced: Explicit user confirm + place_order (BEGIN IMMEDIATE)
    OrderPlaced --> Consumed: used_at set atomically (replay/concurrent -> 409)
    OrderPlaced --> Cancelled: cancel_order (PLACED / ACCEPTED only)
```

### 10.3 M6 Evaluation Architecture (`backend/eval/runEval.ts`)
- Boots a fresh in-memory SQLite + Express + Streamable HTTP `/mcp` server seeded with the full `twiggy_genie_v1` dataset.
- Iterates through all 40 intents in `dataset/twiggy_genie_v1/intents.json`, provisioning an isolated user per intent via `POST /api/eval/token`, calling `POST /api/genie/chat` (real MCP tools), auditing real DB cart/orders against `intent.expect`, and emitting `eval/results.json` and `eval/EVAL_REPORT.md`.

---

## 11. Unified LLM Provider Architecture & Production Readiness (Phases 6A–6D)

- **Shared Provider Interface (`backend/src/agent/llmProvider.ts`)**: Both `geminiClient.ts` (`gemini-2.5-flash`, `x-goog-api-key` header, Draft-07 schema sanitization, `functionCall`/`functionResponse` + `thoughtSignature` preservation) and `openRouterClient.ts` (`openai/gpt-4o-mini`, `Authorization: Bearer`, `tool_call_id` matching, malformed-arg handling, timeout & rate-limit handling) share the exact same `executeGuardedMcpToolCall()` confirmation gate and state synchronization.
- **Production Guards**:
  - `NODE_ENV=production` refuses startup if `JWT_SECRET` is still the default development string.
  - `app.set("trust proxy", 1)` and configurable `COOKIE_SAME_SITE` (`lax` | `none`) with `HttpOnly` + `Secure` flags for HTTPS deployments behind reverse proxies.
  - Verified zero secret or token references in `genie-frontend/src/` and `genie-frontend/dist/`.
  - Recommended deployment: persistent-volume Node.js host (Fly.io Volume / Railway Volume / Render Disk) for SQLite + `/mcp` + SSE, paired with static CDN hosting for `genie-frontend/dist/`.
