# FogRoute — Hackathon Submission Guide

Use this ready-to-paste summary for the **Winter Hacks by Amazon** submission page.

## 1. Project Details

- **Title:** FogRoute — Smart Winter Rail Connection Assistant
- **Tagline:** Explainable two-leg train-connection risk, live interchange fog visibility, ranked alternatives, and deduplicated alerts — built with serverless AWS architecture.
- **Repository:** `https://github.com/Kavyansh2006/Winter_AWS_project`
- **GitHub Pages Live Demo (after enabling Pages → Source: GitHub Actions):** `https://kavyansh2006.github.io/Winter_AWS_project/`
- **GitHub Repo About (copy-paste):** `Winter rail connection assistant with explainable PRD risk rules, live Open-Meteo fog visibility, ranked alternatives, deduplicated alerts, and AWS SAM serverless infrastructure.`
- **Topics:** `aws`, `serverless`, `aws-sam`, `lambda`, `dynamodb`, `cloudfront`, `react`, `typescript`, `hackathon`

## 2. Problem

During Indian winter fog, delayed incoming trains silently break tight rail connections. Passengers often cannot tell how much transfer buffer remains after walking between platforms, whether reported timings are stale, or which later train is actually safest.

## 3. Solution

FogRoute is an honest, decision-support rail connection assistant:
- **Origin → Destination & Train Search:** Filter demo corridors naturally by city or search by train ID/name; handles overnight (`+1` day) transfers.
- **Explainable Rule-Based Risk (PRD §5 — not AI hype):**
  `buffer = onward departure − incoming arrival − required transfer buffer`
  - **High:** `<= 0 min` (or missed connection)
  - **Medium:** `1–19 min`
  - **Low:** `>= 20 min`
  - Disclosed `15 min` default transfer buffer when station transfer time is unknown; distinct **`Insufficient data`**, **`schedule-based`**, **`Stale report`**, and **`Cancelled`** states.
- **Live Interchange Weather & Visibility:** Real-time temperature, humidity, visibility (m/km), and fog severity via **Open-Meteo** (free, no key, 5-min cache, honest unavailable fallback) — clearly separated from fictional train delays.
- **Smart Alternatives:** Ranked by safety band → earliest arrival → shortest wait, with per-option reasons, **side-by-side Compare table**, **one-click Switch**, and **stale-report protection** (stale delays never hide timetable leads).
- **Alert Subscriptions & Deduplication:** `POST /api/v1/alerts/subscriptions` and SHA-256/`timingSafeEqual` token-protected `DELETE /api/v1/alerts/subscriptions/{id}`, sparse-GSI DynamoDB querying (zero table `Scan`), and atomic `AlertEvents` deduplication.
- **Shareable Links & Dark Mode:** Deep-link URLs (`?first=...&next=...&date=...`), responsive desktop/mobile layout, keyboard focus, and light/dark theme toggle.

## 4. AWS Architecture (`infra/template.yaml` — `sam validate` Passing)

```mermaid
flowchart LR
  User["Browser (Desktop / Mobile)"] --> CF["Amazon CloudFront (HTTPS CDN)"]
  CF -->|"/"| S3[("Private Amazon S3 (OAC)")]
  CF -->|"/api/*"| APIGW["Amazon API Gateway (HTTP API v2)"]
  APIGW --> ApiFn["AWS Lambda: api (least-privilege)"]
  EB["Amazon EventBridge (5 min)"] --> MonFn["AWS Lambda: monitor (least-privilege)"]
  ApiFn --> OM["Open-Meteo Live Weather"]
  ApiFn --> DDBSub[("DynamoDB: AlertSubscriptions + GSI")]
  MonFn --> DDBSub
  MonFn --> DDBStatus[("DynamoDB: JourneyStatus (TTL)")]
  MonFn --> DDBEvents[("DynamoDB: AlertEvents (dedupe + TTL)")]
  MonFn -.->|"AlertSenderMode=sns"| SNS["Amazon SNS Topic"]
  ApiFn --> CW["CloudWatch Logs (7d) & Alarms"]
  MonFn --> CW
```

### Honest Deployment & Data Transparency
- **Live today:** Frontend + full `/api/v1/*` backend locally (`npm run dev`), standalone offline `FogRoute.html`, **live Open-Meteo fog/visibility**, GitHub Actions CI + release gate (`npm run verify`), and `sam validate`-verified 7-service AWS SAM stack.
- **Fictional / demo data:** Train numbers, stations, schedules, platforms, and fog delays use `DemoTrainDataProvider` (zero fabricated "live rail tracking").
- **AWS Free Plan onboarding note:** *(Update this line if deployed before submission!)* Both team members' newly created AWS Free Plan projects currently show `accountPlanStatus: "NOT_STARTED"` despite UPI payment and \$100 credits being configured, blocking service provisioning until AWS Support clears the hold. Once active, a single command deploys everything live:
  - Windows: `./scripts/deploy-aws.ps1 -AlertSenderMode mock` (or `sns`)
  - macOS/Linux: `./scripts/deploy-aws.sh`
  - Teardown: `sam delete --stack-name fogroute-dev --region ap-south-1 --profile fogroute`

## 5. 90-Second Demo Video Script

1. **0:00–0:15 — Problem & Dashboard:** Open FogRoute in **Dense fog** (`F101 → F202`). Point out live **Open-Meteo weather strip** vs. clearly labelled **Demo data** badge, and **`High risk (-4 min buffer)`**.
2. **0:15–0:30 — Alternatives, Compare & Switch:** Scroll to **Alternative trains** (`F404` Low risk `26 min` buffer ranked first over `F505` for earlier arrival). Click **Compare** (`+25 min later`), then **Switch** → watch risk drop to **Low**.
3. **0:30–0:45 — Honesty & Edge Cases:** Select **Stale report** (confident buffer withdrawn, alternatives marked unverified), then **Insufficient data** (all missing timings show `—`). Click **Edit**, switch **Origin** to `New Delhi`, toggle **unknown transfer buffer (15 min default)**, and show **Share** deep link.
4. **0:45–1:05 — Alerts End-to-End:** Open **Alerts**, enter an email, choose threshold, click **Subscribe to alerts** (`201 Created`, masked email + duplicate suppression), then click **Unsubscribe** (`200 OK`).
5. **1:05–1:30 — Data Status, Dark Mode & AWS SAM:** Toggle **Dark mode**, open **Data status** (`Connected · v1.0.0`, live vs. simulated vs. unsupported matrix), and briefly show `infra/template.yaml` + passing GitHub Actions CI + `npm run verify` (`21/21` tests, `41 KB` split Lambdas).

## 6. Verification Checklist (All Passing)

- `npm run typecheck` — 0 TypeScript errors
- `npm test` — 21/21 tests passing
- `npm run build` — Web (`dist/`), split Lambda bundles (`41 KB` each), offline `FogRoute.html`
- `npm run verify` — Artifact budgets, relative URLs, frontend secret/leak scan, and compiled CJS Lambda end-to-end smoke test
- `sam validate --template infra/template.yaml --region ap-south-1` — valid SAM template
- GitHub Actions CI (`.github/workflows/ci.yml`) — green
