# FogRoute

A mobile-friendly winter rail connection simulator built for two-leg journeys. Test how changing arrival times, walking time and departure delays affect a connection. **All train numbers, schedules, delays and platforms are fictional.** Check official services before travelling.

## Start from a new computer

Install Git and Node.js 24 LTS (includes npm). Open a terminal in your projects folder.

```sh
git clone https://github.com/Kavyansh2006/Winter_AWS_project.git
cd Winter_AWS_project
npm ci
npm run dev
```

Open http://localhost:5173 or the URL printed by Vite. Keep the terminal running. Press Ctrl+C to stop. On Windows, use npm.cmd in place of npm if PowerShell blocks scripts. No AWS login, API keys or .env file is required.

## Start from an existing checkout

Open a terminal inside the folder containing package.json. Save local work before pulling.

```sh
git pull --ff-only origin main
npm ci
npm run dev
```

For daily restarts with unchanged dependencies, just run `npm run dev`. Use a feature branch per teammate, e.g. `git switch -c feature/alert-copy`, then push that branch and open a pull request.

## Try the demo

1. Start with Dense fog. F101 arrives at 18:24, F202 leaves at 18:35. After a 12-minute walk and 3 minutes to board, the shortfall is 4 minutes.
2. Compare alternatives. F303 leaves only one minute of margin and is excluded. F505 ranks above F404 for its larger risk band, although F404 arrives earlier.
3. Select Both delayed, then Stale report. Check that the dashboard withdraws its confident recommendation when reports expire. Refresh a sample with Refresh.
4. Choose Edit. Search F104, set both delays to zero, then check the F808 connection. It leaves at 00:20 the next day with a 10-minute margin. Save it and reload.
5. Run replay advances roughly once per minute. Use the scenario selector instead for a short video. Stop replay before editing or choosing another scenario. The bell opens history and optional browser notifications. Browser alerts require permission and an open page.

## Test and build

```sh
npm test
npm run build
```

The build type-checks the code, produces the Vite site in dist, writes a portable FogRoute.html you can open directly in a browser, and generates stack.json locally. It never deploys anything. The standalone HTML uses a local replay clock. Use the dev server to test HTTP endpoints.

## Architecture

- main.tsx, scene.tsx and style.css implement the dashboard, original rail illustration and responsive layout. Trips and history stay in browser storage.
- rail.ts holds the demo timetable, risk rules and ranking shared by client and server. The walk is configurable. Margin under 10 minutes is high risk, 10–29 medium, 30+ low. The planner supports a scheduled connection up to six hours later. Alternatives require at least five spare minutes. Reports older than ten minutes are stale.
- vite.config.ts runs server.ts locally. GET /api/trains returns the catalogue. POST /api/assess accepts a Trip from rail.ts. POST /api/watch creates a replay. GET and DELETE /api/watch require its bearer token. Local watches advance when polled and reset if the server restarts.
- package.mjs builds a proposed single-stack AWS deployment. HTTP API Gateway routes both web assets and API traffic to Lambda. EventBridge invokes the monitor each minute. DynamoDB stores expiring demo watches. SNS receives anonymous high-risk signals with no default email subscription. CloudWatch stores function logs. This stack has not been deployed or verified in AWS.
- Before public use, add traffic limits, billing alerts and private notification delivery, replace the demo adapter with an authorised feed, and replace demo table scans with indexed due work. There is no ticket booking or live rail integration.

Built with React, TypeScript, Vite, Lucide icons, esbuild and the AWS SDK for JavaScript. AI assistance from OpenAI Codex for planning, implementation and tests.
