import { evaluateAlertSubscriptions } from "./alertMonitor.ts";
import { DynamoAlertStore, MemoryAlertStore } from "./alertStore.ts";
import { createLogger } from "./logger.ts";
import { resolveNotifier } from "./notifier.ts";
import { resolveProvider } from "../providers/index.ts";
import { DEFAULT_TRANSFER_BUFFER_MINUTES } from "../rail.ts";
import { handler as apiLambdaHandler } from "../server.ts";

/**
 * Dedicated API Gateway handler (HTTP API v2 and REST API v1).
 * Static frontend assets are hosted via AWS Amplify Hosting or S3+CloudFront
 * instead of being embedded inside Lambda Code.ZipFile.
 */
export async function apiHandler(event: Record<string, any>) {
  return apiLambdaHandler(event);
}

/**
 * Dedicated EventBridge scheduled monitor handler. Uses least-privilege IAM
 * scoped to JourneyStatus, AlertSubscriptions (+ ActiveAlertsIndex GSI),
 * AlertEvents, and optional SNS topic.
 */
export async function monitorHandler() {
  const logger = createLogger();
  const subTable = process.env.ALERT_SUBSCRIPTIONS_TABLE;
  const statusTable = process.env.JOURNEY_STATUS_TABLE;
  const eventsTable = process.env.ALERT_EVENTS_TABLE;

  const store =
    subTable && statusTable && eventsTable
      ? new DynamoAlertStore({
          subscriptionsTable: subTable,
          journeyStatusTable: statusTable,
          alertEventsTable: eventsTable,
        })
      : new MemoryAlertStore();

  const defaultTransferRaw = Number(process.env.DEFAULT_TRANSFER_MINUTES);
  const defaultTransferMinutes =
    Number.isInteger(defaultTransferRaw) &&
    defaultTransferRaw >= 1 &&
    defaultTransferRaw <= 60
      ? defaultTransferRaw
      : DEFAULT_TRANSFER_BUFFER_MINUTES;

  const staleRaw = Number(process.env.STALE_AFTER_SECONDS);
  const staleAfterMs =
    Number.isFinite(staleRaw) && staleRaw >= 10
      ? Math.round(staleRaw * 1000)
      : 600_000;

  return evaluateAlertSubscriptions({
    store,
    provider: resolveProvider(process.env.DATA_PROVIDER || "demo", {
      defaultTransferMinutes,
      staleAfterMs,
    }),
    notifier: resolveNotifier(process.env.ALERT_SENDER_MODE || "mock", logger),
    logger,
    defaultTransferMinutes,
  });
}
