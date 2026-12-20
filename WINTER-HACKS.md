# FogRoute by ByteForge

A passenger has 35 minutes to change trains at Kanpur Central. Winter fog delays the first train by 24 minutes. With a 12-minute walk and three minutes for boarding, the passenger is four minutes short. FogRoute flags that risk and suggests F404 at 19:05 with 26 minutes to spare.

[Try the Mumbai demo](https://2yfd2smob5.execute-api.ap-south-1.amazonaws.com/) by choosing Dense fog. Try Stale report next. When the update expires, FogRoute withdraws its estimate and marks alternatives as unverified. Train schedules and delays are fictional. Weather comes from [Open-Meteo](https://open-meteo.com/) when available. Passengers should confirm changes with the railway.

We built the interface in React and TypeScript. In AWS Mumbai, API Gateway routes both the web app and journey requests to Lambda. DynamoDB stores subscriptions and alert state. EventBridge schedules a second Lambda every five minutes. Alert delivery is simulated. The public [health endpoint](https://2yfd2smob5.execute-api.ap-south-1.amazonaws.com/api/v1/health) identifies the demo provider. The video combines a local walkthrough with results from the deployed API.

We used OpenAI Codex for planning, implementation, testing, deployment and demo preparation. Our tools include Vite, Lucide, esbuild, AWS SDK for JavaScript, AWS SAM, Playwright, axe-core and FFmpeg. Narration uses Windows text-to-speech.

[Public source and deployment instructions](https://github.com/Kavyansh2006/Winter_AWS_project/tree/release/aws-mumbai)
