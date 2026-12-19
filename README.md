# FogRoute

[Run, verify and deploy the tested release on AWS](DEPLOY.md)

A responsive **winter rail connection assistant** for two-leg journeys. Test how arrival delays, platform walking time, departure holds, stale reports, and missing timings affect a connection — with explainable rule-based risk, ranked alternatives, alert subscriptions with duplicate suppression, and deployable AWS SAM infrastructure.

> **Important disclaimer:** All train numbers, names, stations, schedules, delays, and platforms in demo mode are **fictional sample data**. FogRoute is a decision-support tool; it does not book tickets, guarantee connections, replace official announcements, or claim live railway status without a permitted, verified API.

## Quick Start (Clean Clone)

Install Git and **Node.js 22.18+ LTS** (see [.nvmrc](.nvmrc)). No AWS account, API keys, or `.env` file are required to run locally.

```sh
git clone https://github.com/Kavyansh2006/Winter_AWS_project.git
cd Winter_AWS_project
npm ci
npm run dev
```

Open `http://localhost:5173`. Keep the terminal running; press `Ctrl+C` to stop. On Windows PowerShell, use `npm.cmd` if execution policy blocks `npm`.

### Test the entire local release

Install Google Chrome and run `npm ci` followed by `npm run verify`. This runs the Node tests, type-checks the project, builds the web, Lambda and standalone artifacts and exercises them in headless Chrome. Keep port 5187 free. Use a clean local environment with no cloud table settings and no custom VITE_API_BASE_URL. For a bundled Chromium installation run `npx playwright install chromium` and set PW_BROWSER=chromium before testing.

For a manual test, start the dev server, open Alerts with Dense fog selected and use passenger@example.test. Check the simulated alert, reload to verify duplicate suppression, switch to On time and then back to Dense fog to see a new warning. Unsubscribe before finishing. In local development this uses an authenticated demo check for the selected trip while the page is open. Restarting the server clears the in-memory subscriptions. No email is delivered. The hosted monitor evaluates the saved scenario, and a live provider is still needed to track actual train changes.

The package test intercepts requests to an isolated test origin and passes API Gateway v2 events into the compiled Lambda code. It never deploys or calls AWS. To validate the template with the AWS SAM CLI, run `sam validate --lint --region ap-southeast-2 --template-file infra/template.yaml`. The current template is infra/template.yaml. Disregard stack.json from older builds.

### Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite frontend + `/api/v1/*` and legacy `/api/*` local middleware |
| `npm test` | Run all unit & integration tests (`node --test tests.mjs`) |
| `npm run typecheck` | Run strict TypeScript check (`tsc`) |
| `npm run build` | Type-check, build web app (`dist/`), bundle split Lambda artifacts (`dist-lambda/`), and build standalone offline `FogRoute.html` |
| `npm run build:web` | Frontend production build only (`dist/`) — used by AWS Amplify |
| `npm run build:lambda` | Build separate `api` and `monitor` Lambda bundles (`dist-lambda/`) |
| `npm run build:offline` | Inline web assets into standalone `FogRoute.html` |

## Try the Demo

1. **Dashboard — Dense fog (`F101 → F202`):** `F101` arrives `18:24` (+24 min), `F202` departs `18:35`. With a `12 min` walk + `3 min` boarding (`15 min` transfer buffer), remaining buffer is **`-4 min` → High risk**.
2. **Ranked alternatives (PRD §5 rules):** `F303` (`1 min` spare) is excluded. Under PRD §5 (`>=20 min` = Low risk), both `F404` (`26 min` spare) and `F505` (`51 min` spare) qualify as **Low risk**, so **`F404` ranks first** because it arrives earlier (`20:20` vs `21:05`).
3. **Stale & missing data honesty:** Switch to **`Stale report`** to see FogRoute withdraw confident buffer numbers and mark alternatives as unverified timetable leads (computed from scheduled arrival so stale delays cannot hide trains). Click **Refresh** to recover. Try **`Insufficient data`** to see missing-timing handling.
4. **Edit & unknown transfer default:** Click **Edit** (`Plan journey`), adjust delays (e.g., `F104 → F808` overnight departing `00:20 +1` with `10 min` buffer → Medium risk), or check *"Station transfer time unknown — use disclosed default (15 min)"*.
5. **Home, Alerts & Data status:**
   - **Home:** Quick scenario shortcuts and device-local recent checks.
   - **Alerts:** Subscribe with an email and risk threshold (`POST /api/v1/alerts/subscriptions`), view masked active subscriptions, unsubscribe with one click (`DELETE /api/v1/alerts/subscriptions/{id}`), and optionally enable browser notifications. Local dev uses **`MockNotifier`** (no external emails sent).
   - **Data status:** Inspect live API health (`/api/v1/health`), active provider, staleness cutoff, risk rules, and what is live vs. simulated vs. unsupported.
6. **Replay mode:** Click **Run replay** to cycle through scenarios (~1 step/min) via `/api/watch` in local development. Production and standalone builds use a browser clock.

## Architecture

```text
Browser (React + Vite + TypeScript)
  ├─ components/        Header, HomeView, DashboardView, AlertsView, DataStatusView, dialogs, ErrorBoundary
  ├─ hooks/             useLocalState, useJourneyApi (/api/v1/* w/ fallback), useWatchReplay
  ├─ shared/            Pure PRD §5 risk engine, types & alternative ranking
  ├─ providers/         TrainDataProvider contract, DemoTrainDataProvider & fault simulator
  ├─ backend/           HTTP helpers, redacted JSON logger, validation, alert stores/monitor/notifiers, Lambda entries
  ├─ server.ts          API router (/api/v1/* + legacy /api/*) & Vite dev middleware
  └─ infra/             AWS SAM template (template.yaml) & samconfig.toml.example
```

### Risk Rules (PRD §5 — Rule-Based, Not AI)

`buffer (min) = connecting departure − incoming arrival − required transfer buffer`

- **High:** `buffer <= 0` min (or incoming arrives after connecting departure)
- **Medium:** `0 < buffer < 20` min
- **Low:** `buffer >= 20` min
- **Insufficient data / Uncertain / Cancelled:** Missing essential timing, reports older than 10 minutes, or cancelled onward trains withdraw confident claims.
- **Schedule-only:** Uses scheduled arrival and explicitly labels the estimate `schedule-based`.
- **Unknown transfer time:** Uses a disclosed configurable default (`15` min).

## API Endpoints

| Method & Path | Purpose |
| --- | --- |
| `GET /api/v1/health` | Backend health, version, active provider, demo flag, defaults |
| `POST /api/v1/journeys/preview` | Validate journey and return PRD risk assessment, summary & ranked alternatives |
| `GET /api/v1/trains/{trainId}/status` | Return normalized train status, source, `dataQuality`, and `updatedAt` |
| `GET /api/v1/journeys/{journeyId}/alternatives` | Return ranked alternatives for `FIRST-NEXT-YYYY-MM-DD` |
| `POST /api/v1/alerts/subscriptions` | Create alert subscription (returns masked email + one-time `unsubscribeToken`) |
| `DELETE /api/v1/alerts/subscriptions/{id}` | Token-protected unsubscribe (Bearer header or `?token=...`) |
| `GET /api/trains` *(legacy)* | Catalogue from active `TrainDataProvider` |
| `POST /api/assess` *(legacy)* | Journey assessment wrapper |
| `POST/GET/DELETE /api/watch` *(legacy)* | Anonymous 6-stage replay watch with bearer token |

Demo mode also supports `?fault=unavailable|rate_limited|malformed|timeout` on provider-backed v1 endpoints for testing error handling (`503`, `429`, `502`, `504`). Fault injection is disabled for non-demo providers.

## Environment Variables

See [.env.example](.env.example) for the full list of placeholders. **Never commit `.env` files, API keys, or secrets, and never place secrets in `VITE_*` variables.**

- Public frontend: `VITE_API_BASE_URL` (empty for same-origin / Vite proxy).
- Backend: `DATA_PROVIDER=demo`, `DEFAULT_TRANSFER_MINUTES=15`, `STALE_AFTER_SECONDS=600`, `ALLOWED_ORIGIN`, `ALERT_SENDER_MODE=mock|sns`, `SNS_TOPIC_ARN`, `JOURNEY_STATUS_TABLE`, `ALERT_SUBSCRIPTIONS_TABLE`, `ALERT_EVENTS_TABLE`, `RAIL_API_SECRET_ARN` (future live provider).

## AWS Deployment Blueprint (Not Yet Deployed)

FogRoute has **not** been deployed to AWS in this repository. Before deploying:

1. **Set an AWS Budgets billing alarm** (e.g., \$5–\$10/month) and verify region & free-tier eligibility. API Gateway, Lambda, DynamoDB, Amplify, CloudWatch Logs, and SNS/SES may incur charges.
2. **Backend (AWS SAM):** [infra/template.yaml](infra/template.yaml) deploys:
   - HTTP API Gateway v2 with stage throttling (`10 req/s`, burst `20`).
   - Two separate zip-packaged Lambdas (`dist-lambda/api`, `dist-lambda/monitor`, `nodejs22.x`) with **separate least-privilege IAM roles** — replacing the earlier inline Lambda package.
   - Three on-demand DynamoDB tables with SSE & PITR: `JourneyStatus` (TTL), `AlertSubscriptions` (`ActiveAlertsIndex` sparse GSI — **no table `Scan`**), and `AlertEvents` (TTL + conditional dedupe).
   - EventBridge schedule (`rate(5 minutes)` default) invoking `MonitorFunction`.
   - CloudWatch LogGroups (`7`-day retention) & Lambda error alarms.
   - Optional anonymous SNS topic when `AlertSenderMode=sns` (no default email subscriptions).
   - *Build & deploy manually only after approval:* copy [infra/samconfig.toml.example](infra/samconfig.toml.example) to `infra/samconfig.toml`, run `npm run build`, then `sam validate --template infra/template.yaml` and `sam deploy --config-file infra/samconfig.toml`.
3. **Frontend (AWS Amplify Hosting):** [amplify.yml](amplify.yml) builds `dist/` via `npm run build:web`. Set `VITE_API_BASE_URL` to the SAM `ApiEndpoint` output and `ALLOWED_ORIGIN` to the Amplify HTTPS domain.
4. **Cleanup:** Delete unused CloudFormation stacks and Amplify apps after hackathon demos.

## What Is Live, Simulated, or Unsupported

| Capability | Status |
| --- | --- |
| Two-leg validation, PRD §5 buffer/risk engine, ranked alternatives | **Working** (local & API) |
| `TrainDataProvider` adapter & fault handling (`429`/`502`/`503`/`504`) | **Working** (demo adapter) |
| Alert subscriptions, deduplication & token-protected unsubscribe | **Working** (in-memory locally / DynamoDB store code) |
| Real railway live train tracking & delay feed | **Not integrated** (needs permitted, verified API) |
| External email delivery (SES / SNS verified subscriptions) | **Not deployed** (local mode uses `MockNotifier`; SES requires `@aws-sdk/client-ses` + verified sender) |
| User accounts & cloud-synced journey history | **Not supported** (anonymous device-local storage only) |
| Ticket booking, payments, PNR management, AI prediction | **Out of scope** |

## Git Collaboration Workflow

Work on feature branches (`feature/*`) and open Pull Requests into `main`. Never push directly to `main`, and never commit secrets, `.env` files, `dist/`, `dist-lambda/`, or `FogRoute.html`.

## Known Limitations

- Railway schedules are fictional sample data for 5 stations (`Kanpur Central`, `Lucknow`, `New Delhi`, `Agra Cantt`, `Prayagraj`).
- Legacy `/api/watch` replay uses an in-memory `Map` locally (or optional `TABLE` env var) and resets on server restart; `infra/template.yaml` scopes cloud deployment to `/api/v1/*` + legacy `/api/trains` & `/api/assess`.
- Build/backend packages remain in `dependencies` in `package.json` to stay synchronized with the existing lockfile; moving them to `devDependencies` with lockfile regeneration is a safe cleanup task.
- Run the Playwright suite locally with npm run verify. A deployed AWS smoke test and real email delivery verification remain outstanding.

Verify schedules, platforms, and tickets directly with [Indian Railways enquiry](https://enquiry.indianrail.gov.in/).

## Single-file AWS console deployment

With a clean VITE_API_BASE_URL, run `npm run build:console` and `sam validate --lint --region ap-southeast-2 --template-file FogRoute-Sydney.yaml`. Upload the generated SAM template to CloudFormation in Sydney. This variant serves the compiled site and API from the same API Gateway endpoint. No Amplify domain or CORS configuration is needed. The default mock delivery mode does not send email. The generated file is ignored by Git. Review the stack permissions and service costs before creation. Verify the ApiEndpoint output and its /api/v1/health route after creation. Remove the demo stack after judging and check for retained data and uploaded template files.
