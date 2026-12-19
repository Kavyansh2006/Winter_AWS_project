import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import type {
  AlertDeliveryStatus,
  AlertEventRecord,
  AlertStore,
  AlertSubscriptionRecord,
  JourneyStatusRecord,
} from "./alertTypes.ts";

export class MemoryAlertStore implements AlertStore {
  private readonly journeyStatuses = new Map<string, JourneyStatusRecord>();
  private readonly subscriptions = new Map<string, AlertSubscriptionRecord>();
  private readonly alertEvents = new Map<string, AlertEventRecord>();

  async putJourneyStatus(record: JourneyStatusRecord): Promise<void> {
    this.journeyStatuses.set(record.journeyKey, { ...record });
  }

  async getJourneyStatus(journeyKey: string): Promise<JourneyStatusRecord | null> {
    const item = this.journeyStatuses.get(journeyKey);
    return item ? { ...item } : null;
  }

  async createSubscription(record: AlertSubscriptionRecord): Promise<void> {
    this.subscriptions.set(record.subscriptionId, { ...record });
  }

  async getSubscription(
    subscriptionId: string,
  ): Promise<AlertSubscriptionRecord | null> {
    const item = this.subscriptions.get(subscriptionId);
    return item ? { ...item } : null;
  }

  async listActiveSubscriptions(): Promise<AlertSubscriptionRecord[]> {
    const out: AlertSubscriptionRecord[] = [];
    for (const sub of this.subscriptions.values()) {
      if (sub.active) out.push({ ...sub });
    }
    return out;
  }

  async updateSubscriptionCheck(
    subscriptionId: string,
    updates: { lastCheckedAt: string; lastAlertKey: string | null },
  ): Promise<void> {
    const existing = this.subscriptions.get(subscriptionId);
    if (!existing) return;
    this.subscriptions.set(subscriptionId, {
      ...existing,
      lastCheckedAt: updates.lastCheckedAt,
      lastAlertKey: updates.lastAlertKey,
    });
  }

  async deactivateSubscription(
    subscriptionId: string,
    unsubscribedAt: string,
  ): Promise<boolean> {
    const existing = this.subscriptions.get(subscriptionId);
    if (!existing) return false;
    const next: AlertSubscriptionRecord = {
      ...existing,
      active: false,
      unsubscribedAt,
    };
    delete next.activeCheck;
    this.subscriptions.set(subscriptionId, next);
    return true;
  }

  async recordAlertEventIfNew(event: AlertEventRecord): Promise<boolean> {
    if (
      this.alertEvents.has(event.eventKey) &&
      this.alertEvents.get(event.eventKey)?.deliveryStatus !== "FAILED"
    )
      return false;
    this.alertEvents.set(event.eventKey, { ...event });
    return true;
  }

  async updateAlertEventStatus(
    eventKey: string,
    status: AlertDeliveryStatus,
  ): Promise<void> {
    const existing = this.alertEvents.get(eventKey);
    if (!existing) return;
    this.alertEvents.set(eventKey, { ...existing, deliveryStatus: status });
  }

  async getAlertEvent(eventKey: string): Promise<AlertEventRecord | null> {
    const item = this.alertEvents.get(eventKey);
    return item ? { ...item } : null;
  }
}

export type DynamoSender = {
  send: (command: any) => Promise<any>;
};

export type DynamoAlertStoreConfig = {
  journeyStatusTable: string;
  subscriptionsTable: string;
  alertEventsTable: string;
  activeIndexName?: string;
  client?: DynamoSender;
};

/**
 * Production DynamoDB store using sparse GSI queries on AlertSubscriptions
 * (zero table Scan) and conditional PutCommand on AlertEvents for atomic
 * cross-container duplicate suppression.
 */
export class DynamoAlertStore implements AlertStore {
  private readonly journeyStatusTable: string;
  private readonly subscriptionsTable: string;
  private readonly alertEventsTable: string;
  private readonly activeIndexName: string;
  private client: DynamoSender | null;

  constructor(config: DynamoAlertStoreConfig) {
    this.journeyStatusTable = config.journeyStatusTable;
    this.subscriptionsTable = config.subscriptionsTable;
    this.alertEventsTable = config.alertEventsTable;
    this.activeIndexName = config.activeIndexName ?? "ActiveAlertsIndex";
    this.client = config.client ?? null;
  }

  private getClient(): DynamoSender {
    if (!this.client) {
      this.client = DynamoDBDocumentClient.from(new DynamoDBClient({}));
    }
    return this.client;
  }

  async putJourneyStatus(record: JourneyStatusRecord): Promise<void> {
    await this.getClient().send(
      new PutCommand({
        TableName: this.journeyStatusTable,
        Item: record,
      }),
    );
  }

  async getJourneyStatus(journeyKey: string): Promise<JourneyStatusRecord | null> {
    const res = await this.getClient().send(
      new GetCommand({
        TableName: this.journeyStatusTable,
        Key: { journeyKey },
      }),
    );
    return (res?.Item as JourneyStatusRecord) ?? null;
  }

  async createSubscription(record: AlertSubscriptionRecord): Promise<void> {
    await this.getClient().send(
      new PutCommand({
        TableName: this.subscriptionsTable,
        Item: record,
        ConditionExpression: "attribute_not_exists(subscriptionId)",
      }),
    );
  }

  async getSubscription(
    subscriptionId: string,
  ): Promise<AlertSubscriptionRecord | null> {
    const res = await this.getClient().send(
      new GetCommand({
        TableName: this.subscriptionsTable,
        Key: { subscriptionId },
        ConsistentRead: true,
      }),
    );
    return (res?.Item as AlertSubscriptionRecord) ?? null;
  }

  async listActiveSubscriptions(): Promise<AlertSubscriptionRecord[]> {
    const results: AlertSubscriptionRecord[] = [];
    let exclusiveStartKey: Record<string, unknown> | undefined;

    do {
      const res = await this.getClient().send(
        new QueryCommand({
          TableName: this.subscriptionsTable,
          IndexName: this.activeIndexName,
          KeyConditionExpression: "activeCheck = :one",
          ExpressionAttributeValues: { ":one": "1" },
          ExclusiveStartKey: exclusiveStartKey,
        }),
      );
      if (Array.isArray(res?.Items)) {
        for (const item of res.Items) {
          if ((item as AlertSubscriptionRecord).active) {
            results.push(item as AlertSubscriptionRecord);
          }
        }
      }
      exclusiveStartKey = res?.LastEvaluatedKey as Record<string, unknown> | undefined;
    } while (exclusiveStartKey);

    return results;
  }

  async updateSubscriptionCheck(
    subscriptionId: string,
    updates: { lastCheckedAt: string; lastAlertKey: string | null },
  ): Promise<void> {
    await this.getClient().send(
      new UpdateCommand({
        TableName: this.subscriptionsTable,
        Key: { subscriptionId },
        UpdateExpression: "SET lastCheckedAt = :checked, lastAlertKey = :key",
        ExpressionAttributeValues: {
          ":checked": updates.lastCheckedAt,
          ":key": updates.lastAlertKey,
        },
      }),
    );
  }

  async deactivateSubscription(
    subscriptionId: string,
    unsubscribedAt: string,
  ): Promise<boolean> {
    try {
      await this.getClient().send(
        new UpdateCommand({
          TableName: this.subscriptionsTable,
          Key: { subscriptionId },
          ConditionExpression: "attribute_exists(subscriptionId)",
          UpdateExpression:
            "SET #active = :false, unsubscribedAt = :at REMOVE activeCheck",
          ExpressionAttributeNames: { "#active": "active" },
          ExpressionAttributeValues: {
            ":false": false,
            ":at": unsubscribedAt,
          },
        }),
      );
      return true;
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === "ConditionalCheckFailedException") {
        return false;
      }
      throw err;
    }
  }

  async recordAlertEventIfNew(event: AlertEventRecord): Promise<boolean> {
    try {
      await this.getClient().send(
        new PutCommand({
          TableName: this.alertEventsTable,
          Item: event,
          ConditionExpression:
            "attribute_not_exists(eventKey) OR deliveryStatus = :failed",
          ExpressionAttributeValues: { ":failed": "FAILED" },
        }),
      );
      return true;
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === "ConditionalCheckFailedException") {
        return false;
      }
      throw err;
    }
  }

  async updateAlertEventStatus(
    eventKey: string,
    status: AlertDeliveryStatus,
  ): Promise<void> {
    await this.getClient().send(
      new UpdateCommand({
        TableName: this.alertEventsTable,
        Key: { eventKey },
        UpdateExpression: "SET deliveryStatus = :s",
        ExpressionAttributeValues: { ":s": status },
      }),
    );
  }

  async getAlertEvent(eventKey: string): Promise<AlertEventRecord | null> {
    const res = await this.getClient().send(
      new GetCommand({
        TableName: this.alertEventsTable,
        Key: { eventKey },
      }),
    );
    return (res?.Item as AlertEventRecord) ?? null;
  }
}
