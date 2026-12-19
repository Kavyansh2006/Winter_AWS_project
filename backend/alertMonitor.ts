import type { TrainDataProvider } from "../providers/types.ts";
import {
  buildAlertEventKey,
  shouldTriggerAlert,
  type AlertSubscriptionRecord,
  type AlertMonitorSummary,
  type AlertNotifier,
  type AlertStore,
} from "./alertTypes.ts";
import { createLogger, type Logger } from "./logger.ts";

const JOURNEY_STATUS_TTL_SECONDS = 24 * 60 * 60;
const ALERT_EVENT_TTL_SECONDS = 30 * 24 * 60 * 60;

export type EvaluateAlertsOptions = {
  subscription?: AlertSubscriptionRecord;
  store: AlertStore;
  provider: TrainDataProvider;
  notifier: AlertNotifier;
  logger?: Logger;
  nowMs?: number;
  defaultTransferMinutes?: number;
};

/**
 * Evaluates active alert subscriptions via the indexed AlertStore query
 * (no table Scan), persists JourneyStatus snapshots, suppresses duplicate
 * notifications via AlertEvents, and isolates per-subscription errors.
 */
export async function evaluateAlertSubscriptions(
  options: EvaluateAlertsOptions,
): Promise<AlertMonitorSummary> {
  const logger = options.logger ?? createLogger();
  const nowMs = options.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const nowEpoch = Math.floor(nowMs / 1000);

  const subscriptions = options.subscription
    ? [options.subscription]
    : await options.store.listActiveSubscriptions();
  const summary: AlertMonitorSummary = {
    checked: subscriptions.length,
    snapshotsSaved: 0,
    triggered: 0,
    suppressed: 0,
    failed: 0,
  };

  const outcomes = await Promise.allSettled(
    subscriptions.map(async (sub) => {
      const lookup = await options.provider.getJourney({
        trip: sub.trip,
        updatedAt: nowIso,
        nowMs,
        defaultTransferMinutes: options.defaultTransferMinutes,
      });

      await options.store.putJourneyStatus({
        journeyKey: sub.journeyKey,
        trainId: lookup.first.id,
        station: lookup.first.to,
        scheduledArrival: lookup.missing ? null : lookup.first.end,
        estimatedArrival:
          lookup.missing || lookup.scheduled || lookup.stale ? null : lookup.arrival,
        status: lookup.state,
        source: lookup.source,
        updatedAt: lookup.updatedAt,
        expiryTime: nowEpoch + JOURNEY_STATUS_TTL_SECONDS,
      });
      summary.snapshotsSaved += 1;

      const trigger = shouldTriggerAlert(
        sub.threshold,
        lookup.assessment.risk,
        lookup.assessment.dataQuality,
      );

      if (!trigger) {
        // Clear lastAlertKey once risk recovers below threshold while retaining it through missing or stale reports.
        await options.store.updateSubscriptionCheck(sub.subscriptionId, {
          lastCheckedAt: nowIso,
          lastAlertKey:
            lookup.assessment.dataQuality === "stale" ||
            lookup.assessment.dataQuality === "missing"
              ? sub.lastAlertKey
              : null,
        });
        return;
      }

      const concreteRisk = lookup.assessment.risk as "LOW" | "MEDIUM" | "HIGH";
      const baseKey = buildAlertEventKey(
        sub.subscriptionId,
        sub.journeyKey,
        concreteRisk,
      );

      // Keep an episode stable across repeat polls. After a clear report,
      // the next crossing gets its own key even on the same train and date.
      const episode = sub.lastAlertKey
        ? sub.lastAlertKey.split("@")[1]
        : sub.lastCheckedAt;
      const eventKey = episode ? baseKey + "@" + episode : baseKey;
      if (sub.lastAlertKey === eventKey) {
        summary.suppressed += 1;
        await options.store.updateSubscriptionCheck(sub.subscriptionId, {
          lastCheckedAt: nowIso,
          lastAlertKey: sub.lastAlertKey,
        });
        return;
      }

      const inserted = await options.store.recordAlertEventIfNew({
        eventKey,
        subscriptionId: sub.subscriptionId,
        eventType: `RISK_${concreteRisk}`,
        sentAt: nowIso,
        deliveryStatus: "PENDING",
        expiryTime: nowEpoch + ALERT_EVENT_TTL_SECONDS,
      });

      if (!inserted) {
        const previous = await options.store.getAlertEvent(eventKey);
        if (previous?.deliveryStatus !== "SENT") {
          summary.suppressed++;
          return;
        }
        summary.suppressed += 1;
        await options.store.updateSubscriptionCheck(sub.subscriptionId, {
          lastCheckedAt: nowIso,
          lastAlertKey: eventKey,
        });
        return;
      }

      try {
        await options.notifier.send({
          eventKey,
          subscriptionId: sub.subscriptionId,
          email: sub.email,
          journeyKey: sub.journeyKey,
          risk: concreteRisk,
          bufferMinutes: lookup.assessment.bufferMinutes,
          explanation: lookup.assessment.explanation,
          source: lookup.source,
          updatedAt: lookup.updatedAt,
          isDemo: lookup.isDemo,
        });
        await options.store.updateAlertEventStatus(eventKey, "SENT");
        await options.store.updateSubscriptionCheck(sub.subscriptionId, {
          lastCheckedAt: nowIso,
          lastAlertKey: eventKey,
        });
        summary.triggered += 1;
      } catch (sendErr) {
        await options.store.updateAlertEventStatus(eventKey, "FAILED");
        throw sendErr;
      }
    }),
  );

  for (const outcome of outcomes) {
    if (outcome.status === "rejected") {
      summary.failed += 1;
      logger.error("alert.monitor_subscription_failed", {
        reason:
          outcome.reason instanceof Error ? outcome.reason.message : "unknown error",
      });
    }
  }

  logger.info("alert.monitor_complete", { ...summary });
  return summary;
}
