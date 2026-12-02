# Asset Desk

**Enterprise Hardware Asset Management + Human-Approved AI Data Quality**

Asset Desk is a production-minded hardware inventory and data-quality platform built for global IT operations teams managing laptops, phones, monitors, and tablets across multiple countries. It automatically ingests raw asset records without silently discarding anomalies, surfaces deterministic data-quality findings, and lets operators review, approve, or reject structured AI correction proposals before any database field is changed.

Deployed link: https://asset-desk-m7ck.vercel.app/

---

## 1. Problem Statement

Enterprise IT teams inherit messy CMDB/spreadsheet exports containing duplicate serial numbers, regional country abbreviations (`DE`, `Espana`, `U.K.`), inconsistent lifecycle statuses (`Assigned`, `Spare`, `Under repair`), regional date formats (`22/07/2026`), warranty dates preceding purchase dates, and negative or missing unit costs.

Blindly overwriting source data hides underlying operational mistakes, while letting an LLM directly mutate a database introduces hallucination and compliance risks. **Asset Desk** separates deterministic detection, schema-validated AI proposal generation, and explicit human approval into an auditable workflow.

---

## 2. Key Features

- **Operations Overview Dashboard:** Live PostgreSQL/SQLite metrics for Total Assets, In Use, In Stock, In Repair, Retired, open data-quality issues, expired/expiring warranties, country distribution chart, and recent updates.
- **Asset Operations Copilot:** Context-aware natural-language assistant backed by 9 validated backend tools (`get_asset_summary`, `search_devices`, `get_device_details`, `get_data_quality_summary`, `get_data_quality_issues`, `get_warranty_summary`, `get_expiring_warranties`, `explain_device_issue`, `create_correction_suggestion`)—never executes raw SQL, never alters devices directly, and routes repair proposals into the human approval queue.
- **Inventory Catalog (Search, Filter, Sort, Pagination):** Server-side search across `asset_tag`, `serial_number`, `model`, `manufacturer`, `assigned_to`, and `country`; dropdown filters by country, status, device type, warranty state, and quality state; sortable columns and pagination.
- **Device Detail & Validated Editor:** Slide-over drawer showing complete hardware attributes, warranty risk status, per-device quality findings, change audit history, one-click **"Ask Copilot"** launch, unsaved-edits guard, and strict date/cost/status validation.
- **Data Quality Command Center & Paginated AI Review Queue:** Actionable clickable metrics (`Total Open`, `Critical`, `Dup. Serials`, `Missing Serials`, `Country Variants`, `Invalid Warranty`, `Resolved`, `Awaiting Review`), paginated review queue (`page`, `page_size`, `review_status`, `issue_type`, `search`), diff preview, and explicit `Approve` / `Reject` actions.
- **Warranty Intelligence View:** Five real categories (`Expired`, `Expiring 90d`, `Healthy`, `Invalid Date Relationship`, `Missing / Non-ISO Date`).
- **Structured Audit History:** Distinguishes `AI Approval` vs `Manual Edit` with `Timestamp`, `Asset Tag`, `Field Changed`, `Previous Value`, `New Value`, and `Actor`.

---

## 3. Architecture Overview

```text
+-------------------------------------------------------------------+
|                   Frontend (React + TypeScript + Vite)            |
|  Overview  |  Devices Table + Drawer  |  Data Quality  | Warranty |
+-----------------------------------+-------------------------------+
                                    |  HTTP /api/* (Nginx proxy in Docker,
                                    |  Vite dev proxy locally)
                                    v
+-------------------------------------------------------------------+
|                     Backend API (FastAPI + Pydantic v2)           |
|  Routes: /health  /devices  /dashboard  /data-quality             |
|          /ai/suggestions/{id}/approve|reject  /audit-log          |
+-----------------+----------------------------------+--------------+
                  |                                  |
                  v                                  v
+---------------------------------+    +----------------------------+
| Services & Repositories         |    | AI Provider Abstraction    |
| - csv_import (idempotent)       |    | - Mock mode (default)      |
| - data_quality (10 rules)       |    | - Google Gemini JSON API   |
| - device_service (validated)    |    | - Strict Pydantic validation|
| - suggestion_service (HIL gate) |    | - PII redaction & timeouts |
+-----------------+---------------+    +----------------------------+
                  |
                  v
+-------------------------------------------------------------------+
|           Database (SQLAlchemy 2 + Alembic Migrations)            |
|   PostgreSQL 16 (Docker Compose) / SQLite (Local & Pytest)        |
|   Tables: devices, data_quality_issues, ai_suggestions, audit_logs|
+-------------------------------------------------------------------+
```

---

## 4. Technology Stack

- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, Lucide Icons, Recharts
- **Backend:** Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2.0, Alembic, HTTPX
- **Database:** PostgreSQL 16 (Docker persistent volume) / SQLite (local dev & isolated pytest DB)
- **AI Integration:** Google Gemini API (`generateContent` JSON mode) + deterministic offline Mock provider
- **Infrastructure & CI:** Docker, Docker Compose, Nginx reverse proxy, GitHub Actions CI (`ruff`, `pytest`, `tsc`, `vite build`, `eslint`, `node --test`)

---

## 5. Repository Structure

```text
Asset_Desk/
├── .github/workflows/ci.yml        # Automated CI for backend and frontend checks
├── .env.example                    # Safe environment variable template (no secrets)
├── .python-version                 # Local Python version (3.12)
├── runtime.txt                     # Vercel Python runtime pin (python3.12)
├── vercel.json                     # Vercel build, SPA rewrites, and Python serverless function config
├── api/index.py                    # Vercel serverless entrypoint exposing the FastAPI ASGI app
├── package.json / requirements.txt # Root dependency manifests consumed by the Vercel build
├── data/devices_setA.csv           # Supplied 300-row dataset
├── docker-compose.yml              # One-command Postgres + Backend + Frontend startup
├── backend/
│   ├── alembic/                    # Schema migrations (0001_initial_schema.py)
│   ├── app/
│   │   ├── api/routes/             # health, devices, dashboard, quality, suggestions, copilot, audit
│   │   ├── core/                   # config, constants, structured error handlers
│   │   ├── db/                     # SQLAlchemy base and session factory
│   │   ├── models/                 # Device, DataQualityIssue, AISuggestion, AuditLog
│   │   ├── repositories/           # Parameterized query, search, sort, pagination
│   │   ├── schemas/                # Strict Pydantic v2 request/response contracts
│   │   ├── services/               # csv_import, data_quality, ai_provider, copilot_tools, suggestion_service
│   │   └── main.py                 # FastAPI app factory & startup bootstrap
│   ├── tests/                      # 16 isolated pytest tests covering DB, API, AI, approval
│   ├── Dockerfile
│   ├── entrypoint.sh               # Runs alembic upgrade head before uvicorn
│   └── requirements.txt
└── frontend/
    ├── src/
    │   ├── api/client.ts           # Typed REST client
    │   ├── components/             # Layout, DeviceDetailDrawer, StatusBadge, Toast
    │   ├── pages/                  # OverviewPage, DevicesPage, DataQualityPage, WarrantyPage, SettingsAuditPage
    │   ├── types/asset.ts          # Domain interfaces
    │   └── utils/validation.ts     # Form & date validators and formatters
    ├── tests/                      # Frontend unit & API client tests
    ├── Dockerfile                  # Multi-stage build -> Nginx serving + /api reverse proxy
    └── nginx.conf
```

---

## 6. Quick Start with Docker Compose (Recommended)

From a clean clone, start PostgreSQL, run Alembic migrations, auto-import `data/devices_setA.csv`, and launch both backend and frontend with one command:

```bash
docker compose up --build
```

Once healthy:
- **Web UI:** [http://localhost:3000](http://localhost:3000)
- **FastAPI OpenAPI / Swagger Docs:** [http://localhost:8000/docs](http://localhost:8000/docs)
- **Health Check:** [http://localhost:8000/api/health](http://localhost:8000/api/health)

By default, Docker Compose starts in `AI_PROVIDER=mock` mode so every workflow functions cleanly with zero secrets. To enable live Google Gemini proposals, supply your key at runtime without committing it:

```bash
AI_PROVIDER=gemini GEMINI_API_KEY=your_key_here docker compose up --build
```

---

## 7. Local Development Setup (Without Docker)

### Backend
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

# Run Alembic migrations (defaults to local SQLite ./asset_desk.db)
alembic upgrade head

# Start API server on port 8000 (auto-imports ../data/devices_setA.csv)
uvicorn app.main:app --reload --port 8000
```

### Frontend
```bash
cd frontend
npm install
npm run dev
```
Visit [http://localhost:5173](http://localhost:5173). Vite automatically proxies `/api/*` requests to `http://localhost:8000`.

---

## 8. Environment Variables

See `.env.example` for all supported variables. Never commit `.env` or real API keys.

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | `sqlite:///./asset_desk.db` | SQLAlchemy DB connection string (PostgreSQL in Compose) |
| `CSV_DATA_PATH` | `./data/devices_setA.csv` | Path to supplied hardware asset CSV |
| `AUTO_IMPORT_ON_STARTUP` | `true` | Automatically run idempotent CSV import at startup |
| `AI_PROVIDER` | `mock` | `mock` (offline deterministic), `gemini`, or `groq` |
| `GEMINI_API_KEY` | `""` | Google Gemini API key (required when `AI_PROVIDER=gemini`) |
| `AI_MODEL` | `gemini-2.5-flash` | Gemini model identifier (`gemini-2.0-flash` was shut down by Google on 2026-06-01) |
| `GROQ_API_KEY` | `""` | Groq API key (required when `AI_PROVIDER=groq`) |
| `GROQ_MODEL` | `qwen/qwen3.8-27b` | Groq chat completions model identifier |
| `AI_TIMEOUT_SECONDS` | `12` | Upstream HTTP request timeout |
| `AI_MAX_RETRIES` | `1` | Capped transient retry count for Gemini calls |
| `CORS_ORIGINS` | `http://localhost:5173,...` | Comma-separated allowed CORS origins |
| `VITE_API_BASE_URL` | `/api` | Frontend API prefix (proxied by Vite/Nginx) |

---

## 8b. Production Deployment (Vercel + Neon)

The deployed stack is: Vite frontend (Vercel static), FastAPI backend (Vercel Python serverless function), and PostgreSQL (Neon free tier).

Files that exist specifically for this deployment and are otherwise unused in local development:

- `vercel.json` — build command, `frontend/dist` output, SPA rewrites, and the `api/index.py` function with bundled `backend/` sources
- `api/index.py` — serverless entrypoint that puts `backend/` on `sys.path` and exposes the FastAPI ASGI app
- `runtime.txt` / `.python-version` — pin the Python version (Vercel's builder reads `runtime.txt`; `.python-version` is for local tooling)
- root `package.json` / `requirements.txt` — dependency manifests consumed by the Vercel build (the authoritative backend manifest is `backend/requirements.txt`)

Deploy steps: import the repo in Vercel (framework preset "Other"), set `DATABASE_URL` to the Neon pooled connection string, and deploy. Startup auto-creates the schema and idempotently imports the bundled CSV.

---

## 9. CSV Import & Data Quality Behavior

- **Supplied Dataset:** Uses `data/devices_setA.csv` (300 records, `AD-1001` through `AD-1300`).
- **Zero Silent Data Mutation:** Dirty raw values (`DE`, `Espana`, `Assigned`, `Under repair`, `22/07/2026`, `-370`, blank serials, duplicates) are preserved verbatim in `devices` on import while `purchase_date_parsed` / `warranty_end_parsed` store strict ISO-8601 parsed dates for range filtering.
- **Idempotency:** Each startup checks existing primary keys (`asset_tag`). Previously imported or operator-edited devices are skipped (`skipped_existing_count`), ensuring restarts never duplicate rows or revert human fixes.
- **Stable Issue Keys:** `data_quality_issues` uses a unique `issue_key` (`{asset_tag}:{field_name}:{issue_type}`), preventing duplicate issues across page loads or re-scans and automatically marking issues `resolved` when fixed manually or `approved` when applied via AI review.

Across `devices_setA.csv`, initial startup flags **150 open data-quality issues**:
`inconsistent_country` (36), `inconsistent_status` (30), `inconsistent_manufacturer` (18), `duplicate_serial_number` (16 across 8 pairs), `invalid_date_format` (15), `missing_serial_number` (12), `warranty_before_purchase` (9), `invalid_cost` (6), `missing_assigned_user` (5), `unexpected_assigned_user` (3).

---

## 10. API Endpoints Summary

Full interactive schema documentation is available at `/docs`.

- `GET /api/health` — DB status, AI provider mode (`mock` vs `gemini`), and asset count
- `GET /api/dashboard/summary` — Status counts, country breakdown, quality summary, warranty risks, recent updates
- `GET /api/devices/filters` — Distinct countries, statuses, and device types for UI dropdowns
- `GET /api/devices` — Search, filter (`country`, `status`, `device_type`, `warranty_state`, `has_open_issues`), sort, and paginate. Status and country filters match canonical buckets, so `status=In Use` also matches raw `in-use`/`Assigned` rows and `country=Germany` also matches `DE`/`germany` rows; responses keep raw values so flagged anomalies stay visible
- `GET /api/devices/{asset_tag}` — Full single device record + open issue count + warranty state
- `PATCH /api/devices/{asset_tag}` — Validated manual edit + stale-suggestion handling + audit logging + DQ re-scan
- `GET /api/data-quality/issues` — Filterable and grouped (`issue_type`, `severity`) findings
- `POST /api/data-quality/scan` — Trigger deterministic rule reconciliation
- `POST /api/data-quality/issues/{issue_id}/resolve` — Manual resolution/dismissal
- `GET /api/ai/suggestions` — List review queue (`pending`, `approved`, `rejected`, `stale`)
- `POST /api/ai/suggestions` — Generate schema-validated AI proposals (never mutates devices)
- `POST /api/ai/suggestions/{id}/approve` — Explicit human approval applying validated update + audit event
- `POST /api/ai/suggestions/{id}/reject` — Explicit rejection leaving device untouched + audit event
- `POST /api/ai/suggestions/bulk-approve` — Individual validation across selected pending suggestions
- `POST /api/copilot/chat` — Natural-language assistant backed by 9 validated backend tools (`get_asset_summary`, `search_devices`, `get_device_details`, `get_data_quality_summary`, `get_data_quality_issues`, `get_warranty_summary`, `get_expiring_warranties`, `explain_device_issue`, `create_correction_suggestion`); read-only queries plus human-queue proposals, never raw SQL
- `GET /api/audit-log` — Chronological mutation and review events

---

## 11. AI Assistant Design, Mock Mode & Human Approval

### Why Human-in-the-Loop?
The AI assistant proposes candidate fixes but has **zero write path** to the `devices` table. Only `POST /api/ai/suggestions/{id}/approve` (explicit operator action) invokes `apply_device_update()`.

### Strict Safety Guardrails
1. **Restricted Field Allowlist:** Only `country`, `status`, `manufacturer`, `purchase_date`, `warranty_end`, `assigned_to`, `cost`, and `serial_number` appear in `AIProposalPayload`. `asset_tag` is immutable.
2. **No Hallucinated Hardware/PII Data:** For `missing_serial_number`, `duplicate_serial_number`, `missing_assigned_user`, or zero/missing unit `cost`, backend validation refuses guessed values (`validation_status="manual_review_required"`), guiding the operator to inspect physical hardware or procurement records manually.
3. **PII Redaction:** External Gemini requests redact `assigned_to` employee names (`[REDACTED_PRESENT]` / `[EMPTY]`) and transmit only the minimum single-device context required.
4. **Staleness Protection:** If an operator manually edits a field after a suggestion was generated, clicking `Approve` fails with `409 Conflict`, marks the suggestion `stale`, and prevents overwriting newer data.
5. **Failure Resilience:** Timeouts (`504 AI_TIMEOUT`), rate limits (`429 AI_RATE_LIMITED`), and malformed JSON (`502 AI_INVALID_OUTPUT`) are handled safely without leaking keys or stack traces.
6. **Mock Mode Labeling:** Every proposal generated offline carries `is_mock: true` and `Mock-Generated` badges in the UI so evaluators and operators always know its provenance.

---

## 12. Running Automated Tests & Linters

### Backend Tests & Lint
```bash
cd backend
ruff check app/ tests/
pytest -v
```
Tests verify CSV idempotency, search/filtering/sorting/pagination, 404/422 error handling, all 10 data-quality rules, Pydantic AI schema validation, Gemini timeout/malformed-JSON/PII-redaction mocking, approval/rejection/staleness guards, and audit logging against an isolated temporary SQLite database.

### Frontend Checks & Tests
```bash
cd frontend
npm run build   # tsc strict typecheck + Vite production bundle
npm run lint    # ESLint (--max-warnings 0)
npm test        # Unit & API client tests via Node test runner
```

---

## 13. Security Considerations

- Zero hardcoded secrets; `.env` is ignored in `.gitignore` and `.env.example` contains placeholders only.
- Parameterized SQLAlchemy ORM queries everywhere (zero raw string SQL interpolation).
- Pydantic v2 request/response validation and React safe JSX text rendering (zero `dangerouslySetInnerHTML`, zero `eval`).
- Authentication: this is a deliberate scope assumption on my part, not a brief requirement. Asset Desk is built for an internal operations deployment behind corporate SSO/VPN; since the brief did not specify auth, the API currently ships unauthenticated and production deployment should enforce OIDC/JWT auth at the API gateway/dependency layer mapped to `AuditLog.actor`.

---

## 14. Key Decisions, Trade-Offs & Limitations

- **Separate `purchase_date` raw string + `purchase_date_parsed` Date column:** Preserves `DD/MM/YYYY` anomalies verbatim from CSV while supporting fast SQL date queries. Trade-off: slightly wider schema vs auto-fixing dates silently at import time.
- **Deterministic Rules + AI Review (Hybrid) vs Pure LLM Scan:** Running deterministic Python rules is instantaneous, zero-cost, 100% reproducible, and avoids sending 300 rows to an LLM. AI focuses strictly on proposing contextual fixes for flagged fields.
- **Mock Provider as Default:** Guarantees clean-clone evaluators can test every workflow immediately without external credentials.
- **Known Limitations & Future Improvements:** No user authentication/RBAC yet (`actor` defaults to `"IT Asset Manager"`), bulk CSV export/re-upload isn't included, and confidence scores represent deterministic/heuristic rule fit rather than statistically calibrated probabilities. With more time, I would add Playwright browser E2E tests in CI, OIDC RBAC roles, and fuzzy device duplicate clustering.

---

## 15. Development Notes & AI Tool Attribution

- **Approximate Build Effort:** Built iteratively across 14 incremental feature commits (26 total on `main`, the remainder being deployment, CI, and documentation fixes; ~5–6 hours of focused engineering equivalent across backend, migrations, DQ rules, AI workflow, React UI, tests, Docker, and CI).
- **AI Coding Tools Used:** Built with Antigravity AI engineering assistance for rapid boilerplate generation (SQLAlchemy models, Alembic migration, Tailwind enterprise components, and test scaffolding), with human-directed architectural review of schema boundaries, raw anomaly preservation, staleness guards, PII redaction, and verified live test runs.
