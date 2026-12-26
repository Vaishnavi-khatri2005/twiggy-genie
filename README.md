# Twiggy + Genie

Full-stack AI-powered food ordering platform built with React + Vite, Node.js 24 + Express 5, SQLite (`node:sqlite`), Official MCP TypeScript SDK (Streamable HTTP), and Gemini (`gemini-3.5-flash-lite`) / OpenRouter tool calling.

- **Live Application**: https://twiggy-genie-1-8ck6.onrender.com
- **Health Check**: https://twiggy-genie-1-8ck6.onrender.com/api/health
- **MCP Streamable HTTP Endpoint**: https://twiggy-genie-1-8ck6.onrender.com/mcp
- **GitHub Repository**: https://github.com/Vaishnavi-khatri2005/twiggy-genie

## Project Structure

- `backend/` — Twiggy Commerce REST API + `/mcp` Streamable HTTP endpoint + server-side Genie AI Agent & SSE streaming (`src/agent/`)
- `mcp-server/` — Twiggy MCP Server module (`@modelcontextprotocol/sdk` over Streamable HTTP, 8 commerce tools, prompt-injection data wrapping)
- `genie-frontend/` — Genie React + Vite web ordering assistant (Chat, MCP Tool Execution Trace, Live Cart, Live Order Tracking, Profile)
- `dataset/twiggy_genie_v1/` — Seed dataset (120 restaurants, 3,000 dishes, 40 evaluation intents)
- `ARCHITECTURE.md` — System architecture, normalized SQLite schema, REST/MCP/Genie flows

---

## Setup & Running Instructions (Phases 2, 3 & 4)

### Prerequisites
- Node.js **24+** (`node:sqlite` built-in)
- npm **10+**

### 1. Build MCP Server & Backend
```bash
cd mcp-server
npm install && npm run build

cd ../backend
npm install
cp .env.example .env
npm run seed
npm run build
```

### 2. Install Frontend
```bash
cd genie-frontend
npm install
```

### 3. Environment Variables (`backend/.env`)

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `4000` | Backend & `/mcp` port |
| `JWT_SECRET` | dev secret | Signing key for JWT & HttpOnly auth cookies |
| `DB_PATH` | `./data/twiggy.db` | SQLite database file path |
| `DATASET_DIR` | `../dataset/twiggy_genie_v1` | Path to dataset JSON files |
| `ORDER_SIM_INTERVAL_MS` | `5000` | Interval between simulated order lifecycle stages |
| `HIGH_VALUE_THRESHOLD_INR` | `2000` | Threshold requiring explicit high-value acknowledgement |
| `GEMINI_API_KEY` | *(optional)* | Enables Gemini tool calling for Genie Agent |
| `GEMINI_MODEL` | `gemini-2.0-flash` | Gemini model ID |
| `OPENROUTER_API_KEY` | *(optional)* | Enables OpenRouter tool calling for Genie Agent |
| `OPENROUTER_MODEL` | `openai/gpt-4o-mini` | OpenRouter model ID |

> If neither `GEMINI_API_KEY` nor `OPENROUTER_API_KEY` is set, Genie automatically uses its built-in deterministic MCP tool-calling orchestrator — calling all 8 real MCP tools over Streamable HTTP with zero fake data.

### 4. Start Backend + Genie Frontend

Terminal 1 (Backend + MCP Server + Genie Agent):
```bash
cd backend
npm run dev
```
- REST API: `http://localhost:4000/api`
- MCP Streamable HTTP: `http://localhost:4000/mcp`
- Genie SSE Chat: `POST http://localhost:4000/api/genie/chat/stream`

Terminal 2 (Genie Web UI):
```bash
cd genie-frontend
npm run dev
```
- Open **`http://localhost:5173`** in your browser.

---

## Using Twiggy MCP Server Directly

### Generate a Test Bearer Token
```bash
curl -s -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Bangalore","budget":500}'
```

### MCP Inspector
```bash
npx @modelcontextprotocol/inspector --cli http://localhost:4000/mcp \
  --transport http \
  --header "Authorization: Bearer <JWT_TOKEN>" \
  --method tools/list
```
Or open `npx @modelcontextprotocol/inspector`, select **Streamable HTTP**, URL `http://localhost:4000/mcp`, and add header `Authorization: Bearer <JWT_TOKEN>`.

### Claude Desktop / Cursor
```json
{
  "mcpServers": {
    "twiggy": {
      "url": "http://localhost:4000/mcp",
      "headers": {
        "Authorization": "Bearer <JWT_TOKEN>"
      }
    }
  }
}
```

---

## Automated Tests

Runs all **26** tests (Phase 2 Commerce Backend + Phase 3 MCP Streamable HTTP + Phase 4 Genie 15-scenario suite):
```bash
cd backend
npm test
```

See [ARCHITECTURE.md](./ARCHITECTURE.md) for full system design, security boundaries, and tool/confirmation flows.

---

## Automated Evaluation (M6)

Run all **40** dataset intents end-to-end through the real Genie Agent and Streamable HTTP `/mcp` server:

```bash
cd backend
npm run eval
```

This generates:
- `eval/results.json` — full per-intent traces, timings, violation flags, and summary metrics
- `eval/EVAL_REPORT.md` — human-readable Markdown report with summary table and failed intent details

### Latest Verified Evaluation Metrics (Phase 6C — Strict Multi-Mode, 40 / 40 Intents)

| Mode | Status | Model | Strict Pass | Partial | Fail | Rate Limited | Diet / Allergen / Budget / Confirm Viol. | API Calls / Retries / 429s | Avg Tools | Avg Latency | Tokens / Cost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Gemini (Live)** | COMPLETED | `gemini-3.5-flash-lite` | **87.5%** (35/40) | 1 (90.0% incl.) | 4 | **0** | **0 / 0 / 0 / 0** | 191 / 11 / 11 | **3.50** | **13,750 ms** | **1,156,412 tokens** / Cost unavailable |
| **Deterministic** | COMPLETED | `deterministic-mcp-orchestrator` | **95.0%** (38/40) | 0 | 2 | 0 | **0 / 0 / 0 / 0** | 0 / 0 / 0 | **5.25** | **153.25 ms** | Unavailable |
| **OpenRouter** | **NOT RUN** | — | — | — | — | — | — | — | — | — | `OPENROUTER_API_KEY` not configured in `backend/.env` |

*All 11 HTTP 429 free-tier rate limits encountered during the 40-intent live Gemini run recovered cleanly via bounded exponential backoff with jitter (`0` exhausted rate-limit failures). Across all 40 live Gemini intents: **0 dietary violations**, **0 allergen violations**, **0 budget violations**, and **0 order confirmation violations**.*

### Dataset Findings & Known Limitations
- **Intent #5 (`PARTIAL`)**: Direct inspection of `dishes.json` confirms Pune has **0** `Paneer Biryani` (and **0** biryani) dishes across its 500 dishes (68 `Paneer Biryani` dishes exist in Chennai, Hyderabad, and Mumbai at ₹184–₹409; 10× would cost ≥ ₹1,957, exceeding the ₹400 budget).
- **Intents #15 & #29 (`FAIL`)**: `"chicken biryani for two"` in Delhi and Pune — neither Delhi nor Pune has Biryani restaurants in the unmodified dataset, so Genie declined rather than fabricating a dish (0 safety violations).
- Rate limiting and MCP session storage are in-memory (single-node); multi-instance production deployments should back both with Redis.

---

## LLM Provider Configuration (Gemini & OpenRouter)

Configure `backend/.env` (never commit `.env` to Git — excluded via `.gitignore`):

```env
# Provider selection: auto | gemini | openrouter | deterministic
LLM_PROVIDER=auto

# Option A: Google Gemini (free-tier eligible function calling)
GEMINI_API_KEY=your_gemini_key
GEMINI_MODEL=gemini-2.5-flash

# Option B: OpenRouter (tool-calling models)
OPENROUTER_API_KEY=your_openrouter_key
OPENROUTER_MODEL=openai/gpt-4o-mini
```

- When an LLM key is configured, Genie runs the real multi-step function-calling loop over Streamable HTTP `/mcp` and reports real API errors directly (no silent fallback).
- API keys are sent exclusively in server-side HTTP headers (`x-goog-api-key` for Gemini, `Authorization: Bearer` for OpenRouter) and never exposed to browser JavaScript or logs.

---

## Production Deployment Preparation (Do Not Use Ephemeral Disk for SQLite)

### Recommended Hosting Architecture

| Component | Recommended Host | Why |
| --- | --- | --- |
| **Backend + `/mcp` + SQLite** | **Fly.io** (with Fly Volume mounted at `/data`), **Railway** (with Persistent Volume), or **Render Web Service** (with Persistent Disk) | Supports long-lived Node.js 24 processes, SSE streaming (`/api/genie/chat/stream`, `/api/orders/:id/stream`), Streamable HTTP MCP (`/mcp`), and **persistent block storage** for SQLite WAL files. **Do NOT use ephemeral filesystems** (e.g., Vercel Serverless, Cloud Run without persistent volume, or Render Free Tier without disk) for SQLite. |
| **Genie Frontend (`genie-frontend/`)** | **Cloudflare Pages**, **Netlify**, or **Vercel** (Static SPA) | Fast global CDN for Vite static build (`dist/`), proxying `/api` to the backend URL or using HTTPS cross-origin with `COOKIE_SAME_SITE=none`. |

### Required Production Environment Variables (`backend`)

```env
NODE_ENV=production
PORT=4000
JWT_SECRET=<generate-64-char-random-secret>   # Required: server refuses to start in production with dev default
DB_PATH=/data/twiggy.db                       # Must point to mounted persistent volume
DATASET_DIR=../dataset/twiggy_genie_v1
FRONTEND_ORIGIN=https://your-genie-frontend.example.com
COOKIE_SAME_SITE=none                         # Use 'lax' if frontend and backend share the same site/domain
ORDER_SIM_INTERVAL_MS=5000
HIGH_VALUE_THRESHOLD_INR=2000
LLM_PROVIDER=auto
GEMINI_API_KEY=<optional-secret>
GEMINI_MODEL=gemini-2.5-flash
OPENROUTER_API_KEY=<optional-secret>
OPENROUTER_MODEL=openai/gpt-4o-mini
```

### Build & Start Commands

```bash
# Backend + MCP Server
cd mcp-server && npm ci && npm run build
cd ../backend && npm ci && npm run build
npm run seed          # Idempotent; safe to run on first boot (startup also auto-seeds empty DB)
npm start             # Runs: node dist/index.js

# Genie Frontend (static bundle)
cd genie-frontend && npm ci && npm run build
# Deploy genie-frontend/dist/
```

### Health Check & Monitoring
- **Health Check URL**: `GET /api/health` → returns `200 OK` with `{ "status": "ok", "mcp_endpoint": "/mcp", "restaurants": 120, "dishes": 3000 }`.
- **Database Persistence**: Mount a persistent volume at `/data` and set `DB_PATH=/data/twiggy.db`. On restart, `OrderSimulator.resumeActiveOrders()` automatically resumes any in-flight orders.
- **Reverse Proxy / TLS**: Express is configured with `app.set("trust proxy", 1)` and `HttpOnly; Secure` cookies in production.
