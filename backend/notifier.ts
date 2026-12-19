import { PublishCommand, SNSClient } from "@aws-sdk/client-sns";
import { maskEmail, type AlertNotificationPayload, type AlertNotifier } from "./alertTypes.ts";
import { createLogger, type Logger } from "./logger.ts";

/**
 * Local/demo notifier that records alerts in memory without contacting any
 * external email provider. Zero cost, zero PII sent off-device.
 */
export class MockAlertNotifier implements AlertNotifier {
  readonly mode = "mock" as const;
  readonly sent: AlertNotificationPayload[] = [];
  private readonly logger: Logger;

  constructor(logger: Logger = createLogger()) {
    this.logger = logger;
  }

  async send(payload: AlertNotificationPayload): Promise<{ status: "SENT" }> {
    this.sent.push({ ...payload });
    this.logger.info("alert.mock_sent", {
      subscriptionId: payload.subscriptionId,
      journeyKey: payload.journeyKey,
      risk: payload.risk,
      recipient: maskEmail(payload.email),
      isDemo: payload.isDemo,
    });
    return { status: "SENT" };
  }
}

/**
 * Optional SNS notifier using the already-installed AWS SDK client. Publishes
 * an anonymous risk signal to a configured operator/topic ARN (never includes
 * passenger email addresses in the SNS message body).
 */
export class SnsAlertNotifier implements AlertNotifier {
  readonly mode = "sns" as const;
  private readonly topicArn: string;
  private readonly logger: Logger;
  private client: SNSClient | null = null;

  constructor(topicArn: string, logger: Logger = createLogger()) {
    if (!topicArn.trim()) {
      throw new Error("SNS_TOPIC_ARN is required when ALERT_SENDER_MODE=sns.");
    }
    this.topicArn = topicArn.trim();
    this.logger = logger;
  }

  private getClient(): SNSClient {
    if (!this.client) {
      this.client = new SNSClient({});
    }
    return this.client;
  }

  async send(payload: AlertNotificationPayload): Promise<{ status: "SENT" }> {
    const label = payload.isDemo ? "FogRoute demo alert" : "FogRoute alert";
    await this.getClient().send(
      new PublishCommand({
        TopicArn: this.topicArn,
        Subject: `${label}: ${payload.risk} risk (${payload.journeyKey})`,
        Message: [
          `${label}: journey ${payload.journeyKey} reached ${payload.risk} connection risk.`,
          payload.explanation,
          `Source: ${payload.source} (updated ${payload.updatedAt}).`,
          "No passenger email or personal details included.",
        ].join("\n"),
      }),
    );
    this.logger.info("alert.sns_published", {
      subscriptionId: payload.subscriptionId,
      journeyKey: payload.journeyKey,
      risk: payload.risk,
      isDemo: payload.isDemo,
    });
    return { status: "SENT" };
  }
}

export function resolveNotifier(
  modeRaw = process.env.ALERT_SENDER_MODE || "mock",
  logger: Logger = createLogger(),
): AlertNotifier {
  const mode = modeRaw.trim().toLowerCase() || "mock";
  if (mode === "mock") {
    return new MockAlertNotifier(logger);
  }
  if (mode === "sns") {
    return new SnsAlertNotifier(
      process.env.SNS_TOPIC_ARN || process.env.TOPIC || "",
      logger,
    );
  }
  if (mode === "ses") {
    throw new Error(
      "SES delivery requires @aws-sdk/client-ses and a verified SES_FROM_EMAIL configured during Phase 6 deployment.",
    );
  }
  throw new Error(`Unsupported ALERT_SENDER_MODE '${modeRaw}'.`);
}
