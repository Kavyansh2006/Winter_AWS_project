# FogRoute handoff for Kavya

Use the **qa/passenger-journeys** branch for the tested release. The single-upload option serves React and the API on one AWS HTTPS origin. No separate Amplify, domain, database setup, AWS CLI or access keys are needed for this console workflow.

## Give this prompt to your assistant

> Help me deploy FogRoute using my own activated AWS account in Sydney (ap-southeast-2). Use https://github.com/Kavyansh2006/Winter_AWS_project on branch qa/passenger-journeys and follow DEPLOY.md. Work from a clean folder. Run npm ci, npm run verify, then node console-build.mjs. Stop on test or build errors and diagnose them. Check my target account, region, budget alerts and permissions. Use the generated FogRoute-Sydney.yaml with CloudFormation, stack fogroute-byteforge, default demo and mock settings. Review IAM and costs with me. Do not upgrade the account, request credentials in chat, overwrite another stack or enable real messaging. Once deployed, run the smoke test, open the site signed out, and check a mock subscription through the scheduled monitor and unsubscribe. Return the public URL, test evidence, any errors and cleanup steps. If you cannot operate my terminal or browser, walk me through each step.

## 1. Run from a new folder

Install Git, Node.js 24 LTS with npm, and Google Chrome for the browser tests. Node 22.18 or newer is required. Run these commands in a terminal from an existing parent folder. Use another unused directory name if FogRoute-release already exists.

~~~sh
git clone --branch qa/passenger-journeys --single-branch https://github.com/Kavyansh2006/Winter_AWS_project.git FogRoute-release
cd FogRoute-release
git rev-parse --short HEAD
npm ci
npm run dev
~~~

Open the Vite URL, normally http://localhost:5173. The local server starts the web app and API together. Use the Dense fog example and look for a four-minute shortfall. Stop the dev server with Ctrl+C before the next step. The local app uses memory and browser storage. Server restart clears subscriptions. Bookmarks from a different device are not transferred.

## 2. Verify and package

Use a clean shell with no VITE_API_BASE_URL, TABLE, TOPIC, DynamoDB table variables or custom notification settings. No .env file is needed. Run each command only after the previous one succeeds.

~~~sh
npm run verify
node console-build.mjs
~~~

Expect 18 Node tests and 12 Playwright tests. The second command uses the build from verify, checks embedded assets and health, and writes **FogRoute-Sydney.yaml** in the repository root. To rebuild the package separately use npm run build:console. Generated files are intentionally excluded from Git. The console file contains the app. The source infra/template.yaml alone references local artifacts and cannot be uploaded as-is.

- If PowerShell blocks npm.ps1, use npm.cmd. If the browser is missing, install Google Chrome or run npx playwright install chromium and set PW_BROWSER=chromium before verifying. PowerShell uses `$env:PW_BROWSER="chromium"` and macOS/Linux use `export PW_BROWSER=chromium`.
- Keep port 5187 free for Playwright. If npm ci fails, confirm Node version and network access to npm. Avoid copying another computer's node_modules folder.
- Optional with AWS SAM CLI installed, run `sam validate --lint --region ap-southeast-2 --template-file FogRoute-Sydney.yaml`.

## 3. Deploy from the console

1. Use your own active AWS account. AWS Builder Center student verification and AWS Cloud account activation are separate. Confirm CloudFormation is accessible, check credit and plan limits, and set a budget notification. Notifications do not cap spending.
2. Select [CloudFormation in Sydney](https://ap-southeast-2.console.aws.amazon.com/cloudformation/home?region=ap-southeast-2#/stacks). Select **Create stack** with new resources, choose an existing template, then **Upload a template file**. Select **FogRoute-Sydney.yaml** and continue. The console stages this file in S3. See the [AWS console guide](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/cfn-console-create-stack.html).
3. Use stack name **fogroute-byteforge**. If it exists, check ownership and use the update workflow only for your own FogRoute stack. Keep StageName dev, AllowedOrigin blank, DataProvider demo, AlertSenderMode mock, transfer 15 minutes, stale threshold 600 seconds and monitor rate(5 minutes).
4. Review the IAM roles, S3 staging, HTTP API, two Lambda functions, three DynamoDB tables, EventBridge schedule, logs and alarms. The API is public. These services can incur charges. Acknowledge IAM creation and the SAM transform if prompted and authorized. Submit and wait for CREATE_COMPLETE. If it fails, inspect the first failing resource in Events. Resolve the reported access, activation or quota issue before retrying.
5. Under **Outputs** copy **ApiEndpoint**. That is both the public dashboard URL and the API base. Open it in a signed-out browser. Do not share the AWS console URL or account credentials.

## 4. Check the deployed release

Replace the example URL with the exact ApiEndpoint, without adding a stage path.

~~~sh
node smoke.mjs https://YOUR-API-ID.execute-api.ap-southeast-2.amazonaws.com
~~~

The script checks web assets, API health, dense fog, F404, stale data and the midnight transfer. A visible dashboard alone is insufficient because it can fall back to local calculations. Confirm the page says API synced.

For a separate persistence check, select Dense fog, open Alerts and subscribe with passenger@example.test at High risk. Wait for the next scheduled check. Verify a JourneyStatus record and one AlertEvents entry in DynamoDB. A second unchanged check should suppress duplicates. Check the monitor Lambda logs in CloudWatch for a successful invocation. Unsubscribe through the same browser. Never publish unsubscribe tokens. The mock notifier does not deliver email. Delete test records only within your own test stack when appropriate.

The hosted monitor evaluates the stored sample journey. Browser replay simulates changes locally. Live railway tracking, cross-device accounts and passenger email delivery are outside the demo. Use synthetic data only. After judging, delete the demo stack from CloudFormation when authorized, then check retained resources, uploaded S3 objects and billing.
