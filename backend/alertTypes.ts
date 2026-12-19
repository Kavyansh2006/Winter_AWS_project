import { createHash, timingSafeEqual } from "node:crypto";
import type { Trip } from "../rail.ts";
import type { DataQuality, RiskLevel } from "../shared/types.ts";

export type AlertThreshold = "HIGH" | "MEDIUM";

export type AlertDeliveryStatus = "PENDING" | "SENT" | "FAILED";

/** PRD §9 JourneyStatus record. */
export type JourneyStatusRecord = {
  journeyKey: string;
  trainId: string;
  station: string;
  scheduledArrival: number | null;
  estimatedArrival: number | null;
  status: string;
  source: string;
  updatedAt: string;
  expiryTime: number;
};

/** PRD §9 AlertSubscriptions record. */
export type AlertSubscriptionRecord = {
  subscriptionId: string;
  email: string;
  journeyKey: string;
  trip: Trip;
  threshold: AlertThreshold;
  active: boolean;
  /** Sparse GSI partition key: present only while active === true. */
  activeCheck?: "1";
  unsubscribeTokenHash: string;
  createdAt: string;
  unsubscribedAt?: string;
  lastAlertKey: string | null;
  lastCheckedAt: string | null;
};

/** PRD §9 AlertEvents record for duplicate suppression. */
export type AlertEventRecord = {
  eventKey: string;
  subscriptionId: string;
  eventType: string;
  sentAt: string;
  deliveryStatus: AlertDeliveryStatus;
  expiryTime: number;
};

export type AlertMonitorSummary = {
  checked: number;
  snapshotsSaved: number;
  triggered: number;
  suppressed: number;
  failed: number;
};

export type AlertNotificationPayload = {
  eventKey: string;
  subscriptionId: string;
  email: string;
  journeyKey: string;
  risk: Exclude<RiskLevel, "INSUFFICIENT_DATA">;
  bufferMinutes: number | null;
  explanation: string;
  source: string;
  updatedAt: string;
  isDemo: boolean;
};

export interface AlertNotifier {
  readonly mode: "mock" | "sns" | "ses";
  send(payload: AlertNotificationPayload): Promise<{ status: "SENT" }>;
}

export interface AlertStore {
  putJourneyStatus(record: JourneyStatusRecord): Promise<void>;
  getJourneyStatus(journeyKey: string): Promise<JourneyStatusRecord | null>;
  createSubscription(record: AlertSubscriptionRecord): Promise<void>;
  getSubscription(subscriptionId: string): Promise<AlertSubscriptionRecord | null>;
  listActiveSubscriptions(): Promise<AlertSubscriptionRecord[]>;
  updateSubscriptionCheck(
    subscriptionId: string,
    updates: { lastCheckedAt: string; lastAlertKey: string | null },
  ): Promise<void>;
  deactivateSubscription(
    subscriptionId: string,
    unsubscribedAt: string,
  ): Promise<boolean>;
  /**
   * Atomically inserts an AlertEvent if eventKey does not already exist.
   * Returns true if inserted (caller should send notification), false if duplicate.
   */
  recordAlertEventIfNew(event: AlertEventRecord): Promise<boolean>;
  updateAlertEventStatus(
    eventKey: string,
    status: AlertDeliveryStatus,
  ): Promise<void>;
  getAlertEvent(eventKey: string): Promise<AlertEventRecord | null>;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.length < 5 || trimmed.length > 254) return null;
  if (!EMAIL_RE.test(trimmed)) return null;
  return trimmed;
}

export function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at <= 0) return "***";
  const local = email.slice(0, at);
  const domain = email.slice(at);
  return `${local[0]}***${domain}`;
}

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

export function verifySecretHash(candidate: string, expectedHash: string): boolean {
  if (!candidate || !expectedHash) return false;
  const actual = Buffer.from(hashSecret(candidate), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export function shouldTriggerAlert(
  threshold: AlertThreshold,
  risk: RiskLevel,
  dataQuality: DataQuality,
): boolean {
  if (dataQuality === "stale" || dataQuality === "missing") return false;
  if (risk === "INSUFFICIENT_DATA") return false;
  if (threshold === "HIGH") return risk === "HIGH";
  return risk === "HIGH" || risk === "MEDIUM";
}

export function buildAlertEventKey(
  subscriptionId: string,
  journeyKey: string,
  risk: Exclude<RiskLevel, "INSUFFICIENT_DATA">,
): string {
  return `${subscriptionId}#${journeyKey}#${risk}`;
}
