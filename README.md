# FogRoute

A responsive **winter rail connection assistant** for two-leg journeys. Test how arrival delays, platform walking time, departure holds, stale reports, and missing timings affect a connection — with explainable rule-based risk, ranked alternatives, alert subscriptions with duplicate suppression, and deployable AWS SAM infrastructure.

> **Important disclaimer:** All train numbers, names, stations, schedules, delays, and platforms in demo mode are **fictional sample data**. FogRoute is a decision-support tool; it does not book tickets, guarantee connections, replace official announcements, or claim live railway status without a permitted, verified API.

## Winter Hacks deployment in Mumbai

[Watch the 2:36 demo](https://github.com/Kavyansh2006/Winter_AWS_project/raw/refs/heads/release/aws-mumbai/docs/demo/FogRoute.mp4) · [English captions](docs/demo/FogRoute.srt)

[Open FogRoute](https://2yfd2smob5.execute-api.ap-south-1.amazonaws.com/) · [Check the API](https://2yfd2smob5.execute-api.ap-south-1.amazonaws.com/api/v1/health) · [Read the project writeup](WINTER-HACKS.md)

This release uses a single API Gateway origin for the UI and API. It has no Amplify dependency. Select Dense fog to see a missed transfer and F404, then Stale report to see how missing updates affect advice. Railway data and delivery are simulated. Use sample addresses only.

To reproduce the package with Node 24, run the following from this branch.

```sh
npm ci
npm test
npm run build:mumbai
npm run verify
sam validate --lint --region ap-south-1 --template-file FogRoute-Mumbai.yaml
node smoke.mjs https://2yfd2smob5.execute-api.ap-south-1.amazonaws.com
```

The last command checks the deployed site without creating subscriptions. SAM CLI is needed for template validation. The build generates the Sydney baseline locally before producing the Mumbai template. Deploy only the Mumbai file. For changes, review a change set for the existing stack `fogroute-mumbai` in ap-south-1. Retain its BudgetEmail and demo defaults. The stack includes account-wide monthly cost notifications above USD 0.10 and USD 1 before credits, an API rate of four requests per second with burst capacity of 20, and a five-minute EventBridge schedule. Alerts can be delayed and do not stop usage. Retiring the stack removes its budget and can delete stored data. Check retained resources and template uploads afterward.


## Quick Start (Clean Clone)

Install Git and **Node.js 22.18+ LTS** (see [.nvmrc](.nvmrc)). No AWS account, API keys, or `.env` file are required to run locally.

```sh
git clone https://github.com/Kavyansh2006/Winter_AWS_project.git
cd Winter_AWS_project
npm ci
npm run dev
```

Open `http://localhost:5173`. Keep the terminal running; press `Ctrl+C` to stop. On Windows PowerShell, use `npm.cmd` if execution policy blocks `npm`.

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
| `npm run verify` | Release gate: artifact budgets, leak scan, and compiled Lambda smoke test |

See [SUBMISSION.md](SUBMISSION.md) for the hackathon submission dossier, demo script, and one-command AWS deployment scripts (`scripts/deploy-aws.ps1` / `scripts/deploy-aws.sh`).

## Screenshots

| Dense Fog Dashboard & Live Weather | Ranked Alternatives & Inline Compare |
| --- | --- |
| ![FogRoute Dashboard showing High risk buffer and live Open-Meteo weather banner](docs/screenshots/dashboard-dense-fog.png) | ![Alternative train comparison table and one-click Switch button](docs/screenshots/alternatives-compare.png) |

| Stale Report Honesty (`>10 min`) | Alerts Subscription (`MockNotifier`) |
| --- | --- |
| ![Stale report withdrawing confident buffer while preserving leads](docs/screenshots/stale-report.png) | ![Email alert subscription with masked address and unsubscribe button](docs/screenshots/alerts-subscription.png) |

| Dark Mode & Data Status Transparency |
| --- |
| ![Dark mode Data status view documenting live vs demo sources and risk rules](docs/screenshots/dark-data-status.png) |

## Try the Demo

1. **Dashboard — Dense fog (`F101 → F202`):** `F101` arrives `18:24` (+24 min), `F202` departs `18:35`. With a `12 min` walk + `3 min` boarding (`15 min` transfer buffer), remaining buffer is **`-4 min` → High risk**, displayed alongside live Open-Meteo visibility for the interchange station.
2. **Ranked alternatives, Compare & Switch (PRD §5 rules):** `F303` (`1 min` spare) is excluded. Under PRD §5 (`>=20 min` = Low risk), both `F404` (`26 min` spare) and `F505` (`51 min` spare) qualify as **Low risk**, so **`F404` ranks first** because it arrives earlier (`20:20` vs `21:05`). Click **Compare** for an inline side-by-side table (`+25 min later`) and **Switch** to update the journey in one click.
3. **Stale & missing data honesty:** Switch to **`Stale report`** to see FogRoute withdraw confident buffer numbers and mark alternatives as unverified timetable leads (computed from scheduled arrival so stale delays cannot hide trains). Click **Refresh** to recover. Try **`Insufficient data`** to see missing-timing handling.
4. **Origin → Destination search, Edit & Share URLs:** Click **Edit** (`Plan journey`) to filter corridors by city, adjust delays (e.g., `F104 → F808` overnight departing `00:20 +1` with `10 min` buffer → Medium risk), or check *"Station transfer time unknown — use disclosed default (15 min)"*. Use **Share** to copy a deep-link URL and the moon/sun icon to toggle **Dark mode**.
5. **Home, Alerts & Data status:**
   - **Home:** Quick scenario shortcuts and device-local recent checks.
   - **Alerts:** Subscribe with an email and risk threshold (`POST /api/v1/alerts/subscriptions`), view masked active subscriptions, unsubscribe with one click (`DELETE /api/v1/alerts/subscriptions/{id}`), and optionally enable browser notifications. Local dev uses **`MockNotifier`** (no external emails sent).
   - **Data status:** Inspect live API health (`/api/v1/health`), active provider, staleness cutoff, risk rules, and what is live vs. simulated vs. unsupported.
6. **Replay mode:** Click **Run replay** to cycle through scenarios (~1 step/min) via `/api/watch` (or local clock inside `FogRoute.html`).

## Architecture

```mermaid
flowchart LR
  User["Browser (Desktop / Mobile)"] --> CF["CloudFront HTTPS CDN"]
  CF -->|"/"| S3[("Private S3 Bucket (dist/)")]
  CF -->|"/api/*"| APIGW["API Gateway HTTP API"]
  APIGW --> ApiFn["Lambda: api"]
  EB["EventBridge (5 min)"] --> MonFn["Lambda: monitor"]
  ApiFn --> OM["Open-Meteo Live Weather"]
  ApiFn --> DDBSub[("DynamoDB: AlertSubscriptions + GSI")]
  MonFn --> DDBSub
  MonFn --> DDBStatus[("DynamoDB: JourneyStatus (TTL)")]
  MonFn --> DDBEvents[("DynamoDB: AlertEvents (dedupe + TTL)")]
  MonFn -.->|"Optional SNS mode"| SNS["Amazon SNS Topic"]
  ApiFn --> CW["CloudWatch Logs & Alarms"]
  MonFn --> CW
```

```text
Browser (React + Vite + TypeScript)
  ├─ components/        Header, HomeView, DashboardView, AlertsView, DataStatusView, dialogs, ErrorBoundary
  ├─ hooks/             useLocalState, useJourneyApi (/api/v1/* w/ fallback), useStationWeather, useWatchReplay
  ├─ shared/            Pure PRD §5 risk engine, route finder (routes.ts), Share URL codec (tripUrl.ts), types
  ├─ providers/         TrainDataProvider contract, DemoTrainDataProvider, Open-Meteo weatherProvider & fault simulator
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
| `GET /api/v1/stations/{station}/weather` | Return live Open-Meteo visibility, fog severity, temperature & humidity (5-min cache, 6s timeout) |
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

## AWS Open-Source Tools & Cloud Blueprint (Not Yet Deployed)

FogRoute has **not** been deployed to live AWS cloud services in this repository because newly created AWS Free Plan projects are currently held at `accountPlanStatus: "NOT_STARTED"` (returning `NotSignedUp` / `SubscriptionRequiredException` / `OptInRequired` / `UnauthorizedException` on deploy calls). No live AWS deployment is claimed.

- **AWS open-source tools used locally:** **AWS SAM CLI** (`sam validate --template infra/template.yaml`), **AWS SDK for JavaScript v3** (`@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb`, `@aws-sdk/client-sns`), and **AWS CLI v2**.
- **AWS cloud services architected in [infra/template.yaml](infra/template.yaml):**
  1. **Amazon CloudFront + Private S3 (OAC):** Same-origin HTTPS CDN serving built `dist/` assets (`/`) and proxying `/api/*` to API Gateway (zero CORS friction, private bucket blocked from public access).
  2. **Amazon API Gateway HTTP API v2:** Stage throttling (`10 req/s`, burst `20`).
  3. **AWS Lambda (`×2`, `nodejs22.x`):** Separate zip-packaged bundles (`dist-lambda/api`, `dist-lambda/monitor`, `41 KB` each) with **separate least-privilege IAM roles** — replacing the earlier inline `Code.ZipFile` approach that exceeded CloudFormation's `4,096`-byte limit.
  4. **Amazon DynamoDB (`×3`):** On-demand tables with SSE & PITR — `JourneyStatus` (TTL), `AlertSubscriptions` (`ActiveAlertsIndex` sparse GSI — **no table `Scan`**), and `AlertEvents` (TTL + conditional dedupe).
  5. **Amazon EventBridge:** Schedule (`rate(5 minutes)` default) invoking `MonitorFunction`.
  6. **Amazon CloudWatch:** Structured PII-redacted LogGroups (`7`-day retention) & Lambda error alarms.
  7. **Amazon SNS (optional):** Anonymous high-risk signal topic when `AlertSenderMode=sns` (no default email subscriptions).
- **One-command deploy (once AWS Free Plan activation clears):** Set an AWS Budgets billing alarm (e.g., \$5–\$10/month), run `npm run build`, then run `./scripts/deploy-aws.ps1` (Windows) or `./scripts/deploy-aws.sh` (Linux/macOS), or copy [infra/samconfig.toml.example](infra/samconfig.toml.example) to `infra/samconfig.toml` and run `sam deploy --config-file infra/samconfig.toml`.
- **Optional alternative frontend hosting:** [amplify.yml](amplify.yml) builds `dist/` via `npm run build:web` if deploying the frontend separately on AWS Amplify Hosting (`VITE_API_BASE_URL` = SAM `ApiEndpoint`, `ALLOWED_ORIGIN` = Amplify domain).
- **Cleanup:** Delete unused CloudFormation stacks and Amplify apps after hackathon demos.

## What Is Live, Simulated, or Unsupported

| Capability | Status |
| --- | --- |
| Live interchange weather & visibility (Open-Meteo, 5 stations) | **Live** (free, no key, cached 5 min, CORS fallback) |
| Two-leg validation, PRD §5 buffer/risk engine, ranked alternatives, Compare/Switch, Share URLs, Dark mode | **Working** (local & API) |
| `TrainDataProvider` adapter & fault handling (`429`/`502`/`503`/`504`) | **Working** (demo adapter) |
| Alert subscriptions, deduplication & token-protected unsubscribe | **Working** (in-memory locally / DynamoDB store code) |
| AWS serverless stack (`infra/template.yaml`) | **Validated locally** (`sam validate` OK · **not deployed**) |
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
- Automated Playwright E2E tests are not yet configured in CI.

Verify schedules, platforms, and tickets directly with [Indian Railways enquiry](https://enquiry.indianrail.gov.in/).

## Sydney console deployment

For a small demo with one HTTPS origin, use Node 24 and run the following from the repo root.

```sh
npm ci
npm test
npm run build:console
npm run verify
sam validate --lint --region ap-southeast-2 --template-file FogRoute-Sydney.yaml
```

The last check requires SAM CLI. The generated YAML embeds the web assets with the API Lambda and omits the separate S3 website and CloudFront resources. The scheduled monitor and DynamoDB tables remain. Train data is simulated and alerts use mock delivery by default. Production replay uses the browser clock so it works across Lambda instances.

1. Check account activation, budget alerts and the Sydney region. Usage can incur charges.
2. In CloudFormation, check existing stacks before creating `fogroute-sydney`. Update an existing inline stack if present. Do not apply this variant to an existing CloudFront deployment without reviewing resource removals.
3. Upload `FogRoute-Sydney.yaml` as a template file. Keep the demo defaults, review the IAM roles and resource changes, then deploy.
4. After completion, open `ApiEndpoint` in Outputs. Run `node smoke.mjs https://YOUR-API-HOST` with that origin to check the web assets, health, risk, alternatives and overnight trips.
5. When retiring the demo, export any required data before deleting the stack. Review retained resources and uploaded template files for ongoing charges.
