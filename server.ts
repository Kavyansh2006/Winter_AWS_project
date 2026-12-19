import { createHash, randomUUID } from "node:crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  ScanCommand,
} from "@aws-sdk/lib-dynamodb";
import { PublishCommand, SNSClient } from "@aws-sdk/client-sns";
import { evaluateAlertSubscriptions } from "./backend/alertMonitor.ts";
import { DynamoAlertStore, MemoryAlertStore } from "./backend/alertStore.ts";
import {
  hashSecret,
  maskEmail,
  normalizeEmail,
  verifySecretHash,
  type AlertNotifier,
  type AlertStore,
  type AlertSubscriptionRecord,
  type AlertThreshold,
} from "./backend/alertTypes.ts";
import {
  contentTypeForPath,
  corsHeaders,
  decodeRequestBody,
  extractBearerToken,
  getHeader,
  jsonResponse,
  parseRequestPath,
  SimpleRateLimiter,
  type HttpResponse,
} from "./backend/http.ts";
import { createLogger, type Logger } from "./backend/logger.ts";
import { resolveNotifier } from "./backend/notifier.ts";
import {
  ValidationError,
  parseJsonObject,
  parseOptionalInt,
  parseProviderFault,
  parseTripPayload,
} from "./backend/validation.ts";
import {
  DEFAULT_STALE_AFTER_MS,
  ProviderError,
  makeJourneyId,
  resolveProvider,
  type TrainDataProvider,
} from "./providers/index.ts";
import {
  DEFAULT_TRANSFER_BUFFER_MINUTES,
  assess,
  scenario,
  stages,
  type Trip,
} from "./rail.ts";

const TableName = process.env.TABLE;
const API_VERSION = "1.0.0";
const REPLAY_STEP_MS = 60_000;
const WATCH_TTL_SECONDS = 1800;

let dbClient: DynamoDBDocumentClient | null = null;
let snsClient: SNSClient | null = null;

function getDb(): DynamoDBDocumentClient {
  if (!dbClient) {
    dbClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));
  }
  return dbClient;
}

function getSns(): SNSClient {
  if (!snsClient) {
    snsClient = new SNSClient({});
  }
  return snsClient;
}

const localWatches = new Map<string, Watch>();
let defaultAlertStore: AlertStore | null = null;

function getDefaultAlertStore(): AlertStore {
  if (defaultAlertStore) return defaultAlertStore;
  const subTable = process.env.ALERT_SUBSCRIPTIONS_TABLE;
  const statusTable = process.env.JOURNEY_STATUS_TABLE;
  const eventsTable = process.env.ALERT_EVENTS_TABLE;
  if (subTable && statusTable && eventsTable) {
    defaultAlertStore = new DynamoAlertStore({
      subscriptionsTable: subTable,
      journeyStatusTable: statusTable,
      alertEventsTable: eventsTable,
    });
  } else {
    defaultAlertStore = new MemoryAlertStore();
  }
  return defaultAlertStore;
}

type Watch = {
  id: string;
  trip: Trip;
  at: number;
  step: number;
  expires: number;
  done: boolean;
  notified: boolean;
};

const hash = (s: string) => createHash("sha256").update(s).digest("hex");

function readDefaultTransferMinutes(): number {
  const raw = process.env.DEFAULT_TRANSFER_MINUTES;
  if (!raw) return DEFAULT_TRANSFER_BUFFER_MINUTES;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 60
    ? parsed
    : DEFAULT_TRANSFER_BUFFER_MINUTES;
}

function readStaleAfterMs(): number {
  const raw = process.env.STALE_AFTER_SECONDS;
  if (!raw) return DEFAULT_STALE_AFTER_MS;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 10
    ? Math.round(parsed * 1000)
    : DEFAULT_STALE_AFTER_MS;
}

async function saveWatch(item: Watch, prev?: number) {
  if (!TableName) {
    localWatches.set(item.id, item);
    return;
  }
  await getDb().send(
    new PutCommand({
      TableName,
      Item: item,
      ...(prev === undefined
        ? {}
        : {
            ConditionExpression: "#s = :old",
            ExpressionAttributeNames: { "#s": "step" },
            ExpressionAttributeValues: { ":old": prev },
          }),
    }),
  );
}

async function advanceWatch(w: Watch, logger: Logger): Promise<Watch | undefined> {
  if (w.done || Date.now() - w.at < REPLAY_STEP_MS || w.expires <= Date.now() / 1000) {
    return w;
  }
  const step = w.step + 1;
  const trip = scenario(w.trip, stages[step]);
  const at = Date.now();
  const notify = !w.notified && assess(trip).state === "High";
  const updated: Watch = {
    ...w,
    step,
    trip,
    at,
    done: step === stages.length - 1,
    notified: w.notified || notify,
  };
  try {
    await saveWatch(updated, w.step);
  } catch (e: unknown) {
    if ((e as { name?: string })?.name === "ConditionalCheckFailedException") {
      return undefined;
    }
    throw e;
  }
  if (notify && process.env.TOPIC) {
    // Anonymous simulation signal only — no passenger PII included.
    await getSns().send(
      new PublishCommand({
        TopicArn: process.env.TOPIC,
        Message:
          "FogRoute simulation reached high connection risk. No passenger information included.",
      }),
    );
    logger.info("watch.signal_published", { step });
  }
  return updated;
}

export type MonitorSummary = {
  checked: number;
  advanced: number;
  failed: number;
  alerts?: {
    checked: number;
    snapshotsSaved: number;
    triggered: number;
    suppressed: number;
    failed: number;
  };
};

export async function monitor(
  logger: Logger = createLogger(),
): Promise<MonitorSummary> {
  const alertSummary = process.env.ALERT_SUBSCRIPTIONS_TABLE
    ? await evaluateAlertSubscriptions({
        store: getDefaultAlertStore(),
        provider: resolveProvider(process.env.DATA_PROVIDER || "demo", {
          defaultTransferMinutes: readDefaultTransferMinutes(),
          staleAfterMs: readStaleAfterMs(),
        }),
        notifier: resolveNotifier(process.env.ALERT_SENDER_MODE || "mock", logger),
        logger,
        defaultTransferMinutes: readDefaultTransferMinutes(),
      })
    : undefined;

  if (!TableName) {
    return {
      checked: 0,
      advanced: 0,
      failed: 0,
      ...(alertSummary ? { alerts: alertSummary } : {}),
    };
  }
  let checked = 0;
  let advanced = 0;
  let failed = 0;
  let key: Record<string, unknown> | undefined;

  do {
    const batch = await getDb().send(
      new ScanCommand({
        TableName,
        Limit: 40,
        ExclusiveStartKey: key,
        FilterExpression: "done = :n AND expires > :t",
        ExpressionAttributeValues: {
          ":n": false,
          ":t": Math.floor(Date.now() / 1000),
        },
      }),
    );
    const items = (batch.Items || []) as Watch[];
    checked += items.length;
    const settled = await Promise.allSettled(items.map((w) => advanceWatch(w, logger)));
    for (const outcome of settled) {
      if (outcome.status === "fulfilled") {
        if (outcome.value) advanced += 1;
      } else {
        failed += 1;
        logger.error("watch.monitor_item_failed", {
          reason:
            outcome.reason instanceof Error ? outcome.reason.message : "unknown error",
        });
      }
    }
    key = batch.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (key);

  logger.info("watch.monitor_complete", { checked, advanced, failed });
  return {
    checked,
    advanced,
    failed,
    ...(alertSummary ? { alerts: alertSummary } : {}),
  };
}

export type ApiHandlerOptions = {
  provider?: TrainDataProvider;
  logger?: Logger;
  rateLimiter?: SimpleRateLimiter;
  alertStore?: AlertStore;
  notifier?: AlertNotifier;
  allowedOrigin?: string;
  defaultTransferMinutes?: number;
  staleAfterMs?: number;
};

const TRAIN_STATUS_RE = /^\/api\/v1\/trains\/([^/]+)\/status$/;
const JOURNEY_ALTS_RE = /^\/api\/v1\/journeys\/([^/]+)\/alternatives$/;
const ALERT_SUB_ITEM_RE = /^\/api\/v1\/alerts\/subscriptions\/([^/]+)$/;

export function createApiHandler(options: ApiHandlerOptions = {}) {
  const logger = options.logger ?? createLogger();
  const rateLimiter = options.rateLimiter ?? new SimpleRateLimiter(60, 60_000);
  const defaultTransferMinutes =
    options.defaultTransferMinutes ?? readDefaultTransferMinutes();
  const staleAfterMs = options.staleAfterMs ?? readStaleAfterMs();
  const cors = corsHeaders(options.allowedOrigin ?? process.env.ALLOWED_ORIGIN);

  function getProvider(): TrainDataProvider {
    if (options.provider) return options.provider;
    return resolveProvider(process.env.DATA_PROVIDER || "demo", {
      defaultTransferMinutes,
      staleAfterMs,
    });
  }

  function getAlertStore(): AlertStore {
    return options.alertStore ?? getDefaultAlertStore();
  }

  function getNotifier(): AlertNotifier {
    return (
      options.notifier ??
      resolveNotifier(process.env.ALERT_SENDER_MODE || "mock", logger)
    );
  }

  return async function handleApi(
    rawUrl: string,
    rawMethod: string,
    token: string,
    body: string,
    clientKey = "local",
  ): Promise<HttpResponse> {
    const method = (rawMethod || "GET").toUpperCase();
    const { pathname, searchParams } = parseRequestPath(rawUrl);

    if (method === "OPTIONS" && pathname.startsWith("/api/")) {
      return {
        statusCode: 204,
        headers: {
          ...cors,
          "cache-control": "no-store",
        },
        body: "",
      };
    }

    const limit = rateLimiter.check(clientKey);
    if (!limit.allowed) {
      logger.warn("api.rate_limited", { path: pathname, method });
      return jsonResponse(
        {
          error: "Too many requests. Please slow down and try again.",
          code: "RATE_LIMITED",
        },
        429,
        {
          ...cors,
          "retry-after": String(limit.retryAfterSeconds),
        },
      );
    }

    try {
      const provider = getProvider();

      // GET /api/v1/health
      if (pathname === "/api/v1/health") {
        if (method !== "GET") {
          return jsonResponse(
            { error: "Method not allowed", code: "METHOD_NOT_ALLOWED" },
            405,
            { ...cors, allow: "GET, OPTIONS" },
          );
        }
        return jsonResponse(
          {
            status: "ok",
            version: API_VERSION,
            provider: provider.id,
            providerLabel: provider.label,
            isDemo: provider.isDemo,
            defaultTransferMinutes,
            staleAfterSeconds: Math.round(staleAfterMs / 1000),
            timestamp: new Date().toISOString(),
          },
          200,
          cors,
        );
      }

      // POST /api/v1/journeys/preview
      if (pathname === "/api/v1/journeys/preview") {
        if (method !== "POST") {
          return jsonResponse(
            { error: "Method not allowed", code: "METHOD_NOT_ALLOWED" },
            405,
            { ...cors, allow: "POST, OPTIONS" },
          );
        }
        const obj = parseJsonObject(body);
        const trip = parseTripPayload(obj);
        const fault = parseProviderFault(searchParams.get("fault"), provider.isDemo);
        const updatedAt = searchParams.get("updatedAt") || undefined;
        const lookup = await provider.getJourney({
          trip,
          fault,
          updatedAt,
          defaultTransferMinutes,
        });

        return jsonResponse(
          {
            risk: lookup.assessment.risk,
            bufferMinutes: lookup.assessment.bufferMinutes,
            arrivalBasis: lookup.assessment.arrivalBasis,
            requiredTransferMinutes: lookup.assessment.requiredTransferMinutes,
            transferBufferSource: lookup.assessment.transferBufferSource,
            source: lookup.assessment.source,
            updatedAt: lookup.assessment.updatedAt,
            explanation: lookup.assessment.explanation,
            dataQuality: lookup.assessment.dataQuality,
            journeyId: lookup.journeyId,
            isDemo: lookup.isDemo,
            summary: {
              first: lookup.first,
              next: lookup.next,
              date: lookup.date,
              walkMinutes: lookup.walkMinutes,
              arrival: lookup.arrival,
              departure: lookup.departure,
              gap: lookup.gap,
              margin: lookup.margin,
              state: lookup.state,
              stale: lookup.stale,
              cancel: lookup.cancel,
              scheduled: lookup.scheduled,
              missing: lookup.missing,
            },
            assessment: lookup.assessment,
            alternatives: lookup.alternatives,
          },
          200,
          cors,
        );
      }

      // GET /api/v1/trains/{trainId}/status
      const trainMatch = TRAIN_STATUS_RE.exec(pathname);
      if (trainMatch) {
        if (method !== "GET") {
          return jsonResponse(
            { error: "Method not allowed", code: "METHOD_NOT_ALLOWED" },
            405,
            { ...cors, allow: "GET, OPTIONS" },
          );
        }
        const trainId = decodeURIComponent(trainMatch[1]);
        const fault = parseProviderFault(searchParams.get("fault"), provider.isDemo);
        const delayMinutes = parseOptionalInt(
          searchParams.get("delayMinutes"),
          "delayMinutes",
          0,
          240,
        );
        const snapshot = await provider.getTrainStatus(trainId, {
          mode: searchParams.get("mode") || undefined,
          delayMinutes,
          updatedAt: searchParams.get("updatedAt") || undefined,
          fault,
        });
        return jsonResponse(snapshot, 200, cors);
      }

      // GET /api/v1/journeys/{journeyId}/alternatives
      const altMatch = JOURNEY_ALTS_RE.exec(pathname);
      if (altMatch) {
        if (method !== "GET") {
          return jsonResponse(
            { error: "Method not allowed", code: "METHOD_NOT_ALLOWED" },
            405,
            { ...cors, allow: "GET, OPTIONS" },
          );
        }
        const journeyId = decodeURIComponent(altMatch[1]);
        const fault = parseProviderFault(searchParams.get("fault"), provider.isDemo);
        const delayMinutes = parseOptionalInt(
          searchParams.get("delayMinutes"),
          "delayMinutes",
          0,
          240,
        );
        const holdMinutes = parseOptionalInt(
          searchParams.get("holdMinutes"),
          "holdMinutes",
          0,
          240,
        );
        const walkMinutes = parseOptionalInt(
          searchParams.get("walkMinutes"),
          "walkMinutes",
          1,
          60,
        );
        const useDefaultTransfer =
          searchParams.get("useDefaultTransfer") === "true"
            ? true
            : searchParams.get("useDefaultTransfer") === "false"
              ? false
              : undefined;
        const lookup = await provider.getAlternatives(journeyId, {
          mode: searchParams.get("mode") || undefined,
          delayMinutes,
          holdMinutes,
          walkMinutes,
          useDefaultTransfer,
          updatedAt: searchParams.get("updatedAt") || undefined,
          fault,
          defaultTransferMinutes,
        });
        return jsonResponse(lookup, 200, cors);
      }

      // A capability-scoped local simulation, never a public mail relay.
      const check = /^\/api\/v1\/alerts\/subscriptions\/([^/]+)\/demo-check$/.exec(
        pathname,
      );
      if (check && method === "POST" && provider.isDemo) {
        const store = getAlertStore();
        const notifier = getNotifier();
        if (!(store instanceof MemoryAlertStore) || notifier.mode !== "mock")
          return jsonResponse({ error: "Local simulation only" }, 404, cors);
        const sub = await store.getSubscription(check[1]);
        if (!sub?.active || !verifySecretHash(token, sub.unsubscribeTokenHash))
          return jsonResponse({ error: "Session unavailable" }, 404, cors);
        const trip = parseTripPayload(parseJsonObject(body));
        if (makeJourneyId(trip.first, trip.next, trip.date) !== sub.journeyKey)
          return jsonResponse({ error: "Journey mismatch" }, 422, cors);
        const summary = await evaluateAlertSubscriptions({
          store,
          provider,
          notifier,
          logger,
          defaultTransferMinutes,
          subscription: { ...sub, trip },
        });
        if (summary.failed) return jsonResponse({ error: "Check failed" }, 503, cors);
        const assessment = assess(trip, { defaultTransferMinutes }).assessment;
        return jsonResponse(
          {
            ...summary,
            risk: assessment.risk,
            unknown: assessment.risk === "INSUFFICIENT_DATA",
          },
          200,
          cors,
        );
      }
      // POST /api/v1/alerts/subscriptions
      if (pathname === "/api/v1/alerts/subscriptions") {
        if (method !== "POST") {
          return jsonResponse(
            { error: "Method not allowed", code: "METHOD_NOT_ALLOWED" },
            405,
            { ...cors, allow: "POST, OPTIONS" },
          );
        }
        const obj = parseJsonObject(body);
        const email = normalizeEmail(obj.email);
        if (!email) {
          throw new ValidationError("Please provide a valid email address.", 422);
        }
        const rawThreshold =
          typeof obj.threshold === "string" ? obj.threshold.trim().toUpperCase() : "";
        if (rawThreshold !== "HIGH" && rawThreshold !== "MEDIUM") {
          throw new ValidationError("Alert threshold must be HIGH or MEDIUM.", 422);
        }
        const threshold: AlertThreshold = rawThreshold;
        const tripSource =
          obj.journey && typeof obj.journey === "object" && !Array.isArray(obj.journey)
            ? (obj.journey as Record<string, unknown>)
            : obj;
        const trip = parseTripPayload(tripSource);
        try {
          assess(trip, { defaultTransferMinutes });
        } catch (err) {
          throw new ValidationError(
            err instanceof Error ? err.message : "Invalid journey details.",
            422,
          );
        }

        const subscriptionId = randomUUID();
        const unsubscribeToken = randomUUID();
        const journeyKey = makeJourneyId(trip.first, trip.next, trip.date);
        const createdAt = new Date().toISOString();
        const record: AlertSubscriptionRecord = {
          subscriptionId,
          email,
          journeyKey,
          trip,
          threshold,
          active: true,
          activeCheck: "1",
          unsubscribeTokenHash: hashSecret(unsubscribeToken),
          createdAt,
          lastAlertKey: null,
          lastCheckedAt: null,
        };
        const notifier = getNotifier();
        await getAlertStore().createSubscription(record);
        logger.info("alert.subscription_created", {
          subscriptionId,
          journeyKey,
          threshold,
          deliveryMode: notifier.mode,
          email, // Redacted automatically by logger
        });
        return jsonResponse(
          {
            subscriptionId,
            journeyKey,
            maskedEmail: maskEmail(email),
            threshold,
            active: true,
            createdAt,
            unsubscribeToken,
            unsubscribeUrl: `/api/v1/alerts/subscriptions/${subscriptionId}?token=${unsubscribeToken}`,
            deliveryMode: notifier.mode,
            note:
              notifier.mode === "mock"
                ? "Stored with duplicate suppression. Local demo mode uses MockNotifier (no real emails sent)."
                : "Subscription active. Duplicate notifications are suppressed automatically.",
          },
          201,
          cors,
        );
      }

      // DELETE /api/v1/alerts/subscriptions/{id}
      const subMatch = ALERT_SUB_ITEM_RE.exec(pathname);
      if (subMatch) {
        if (method !== "DELETE") {
          return jsonResponse(
            { error: "Method not allowed", code: "METHOD_NOT_ALLOWED" },
            405,
            { ...cors, allow: "DELETE, OPTIONS" },
          );
        }
        const subscriptionId = decodeURIComponent(subMatch[1]);
        const providedToken = token || searchParams.get("token") || "";
        if (!providedToken) {
          return jsonResponse(
            {
              error: "Unsubscribe token is required.",
              code: "UNAUTHORIZED",
            },
            401,
            cors,
          );
        }
        const store = getAlertStore();
        const existing = await store.getSubscription(subscriptionId);
        if (!existing) {
          return jsonResponse(
            { error: "Subscription not found.", code: "NOT_FOUND" },
            404,
            cors,
          );
        }
        if (!verifySecretHash(providedToken, existing.unsubscribeTokenHash)) {
          return jsonResponse(
            { error: "Invalid unsubscribe token.", code: "FORBIDDEN" },
            403,
            cors,
          );
        }
        const unsubscribedAt = existing.unsubscribedAt ?? new Date().toISOString();
        if (existing.active) {
          await store.deactivateSubscription(subscriptionId, unsubscribedAt);
        }
        logger.info("alert.subscription_deactivated", {
          subscriptionId,
          journeyKey: existing.journeyKey,
        });
        return jsonResponse(
          {
            subscriptionId,
            active: false,
            unsubscribedAt,
          },
          200,
          cors,
        );
      }

      // Legacy: GET /api/trains
      if (pathname === "/api/trains" && method === "GET") {
        const catalogue = await provider.getCatalogue();
        return jsonResponse(
          {
            mode: catalogue.isDemo ? "demo" : "live",
            inbound: catalogue.inbound,
            outgoing: catalogue.outgoing,
            source: catalogue.source,
            isDemo: catalogue.isDemo,
          },
          200,
          cors,
        );
      }

      // Legacy: POST /api/assess & POST /api/watch
      if (
        method === "POST" &&
        (pathname === "/api/watch" || pathname === "/api/assess")
      ) {
        const obj = parseJsonObject(body);
        const t = parseTripPayload(obj);
        if (pathname === "/api/assess") {
          const lookup = await provider.getJourney({
            trip: t,
            defaultTransferMinutes,
          });
          return jsonResponse(
            {
              first: lookup.first,
              next: lookup.next,
              arrival: lookup.arrival,
              departure: lookup.departure,
              need: lookup.requiredTransferMinutes,
              gap: lookup.gap,
              margin: lookup.margin,
              state: lookup.state,
              stale: lookup.stale,
              cancel: lookup.cancel,
              scheduled: lookup.scheduled,
              missing: lookup.missing,
              alternatives: lookup.alternatives,
              assessment: lookup.assessment,
              mode: lookup.isDemo ? "demo" : "live",
            },
            200,
            cors,
          );
        }

        // Validate journey before creating replay watch.
        assess(t, { defaultTransferMinutes });
        const secret = randomUUID();
        const at = Date.now();
        const trip = scenario(t, stages[0]);
        if (!TableName) {
          for (const [k, v] of localWatches) {
            if (v.expires < Date.now() / 1000) localWatches.delete(k);
          }
        }
        await saveWatch({
          id: hash(secret),
          at,
          trip,
          step: 0,
          done: false,
          notified: false,
          expires: Math.floor(at / 1000) + WATCH_TTL_SECONDS,
        });
        return jsonResponse({ token: secret, at, trip }, 201, cors);
      }

      // Legacy: GET / DELETE /api/watch (bearer token required)
      if (pathname === "/api/watch" && token) {
        const id = hash(token);
        if (method === "DELETE") {
          if (TableName) {
            await getDb().send(new DeleteCommand({ TableName, Key: { id } }));
          } else {
            localWatches.delete(id);
          }
          return jsonResponse({ stopped: true }, 200, cors);
        }
        if (method === "GET") {
          const w = TableName
            ? ((
                await getDb().send(
                  new GetCommand({ TableName, Key: { id }, ConsistentRead: true }),
                )
              ).Item as Watch | undefined)
            : localWatches.get(id);
          if (w && w.expires > Date.now() / 1000) {
            const payload = TableName ? w : await advanceWatch(w, logger);
            return jsonResponse(payload ?? w, 200, cors);
          }
        }
      }

      return jsonResponse({ error: "Not found", code: "NOT_FOUND" }, 404, cors);
    } catch (err: unknown) {
      if (err instanceof ValidationError) {
        logger.warn("api.validation_error", {
          path: pathname,
          method,
          code: err.code,
          statusCode: err.statusCode,
        });
        return jsonResponse(
          { error: err.message, code: err.code },
          err.statusCode,
          cors,
        );
      }
      if (err instanceof ProviderError) {
        logger.warn("api.provider_error", {
          path: pathname,
          method,
          provider: err.provider,
          code: err.code,
          statusCode: err.statusCode,
        });
        const extra: Record<string, string> = { ...cors };
        if (err.retryAfterSeconds !== undefined) {
          extra["retry-after"] = String(err.retryAfterSeconds);
        }
        return jsonResponse(
          {
            error: err.message,
            code: err.code,
            provider: err.provider,
            retryable: err.retryable,
          },
          err.statusCode,
          extra,
        );
      }
      logger.error("api.unexpected_error", {
        path: pathname,
        method,
        reason: err instanceof Error ? err.message : "unknown error",
      });
      return jsonResponse(
        { error: "Internal server error", code: "INTERNAL_ERROR" },
        500,
        cors,
      );
    }
  };
}

const defaultApi = createApiHandler();

export async function api(
  path: string,
  method: string,
  token: string,
  body: string,
  clientKey = "local",
): Promise<HttpResponse> {
  return defaultApi(path, method, token, body, clientKey);
}

declare const FILES: Record<string, string> | undefined;

export async function handler(event: Record<string, any>) {
  if (event?.source === "aws.events") {
    return monitor();
  }

  const rawPath: string = event?.rawPath ?? event?.path ?? "/";
  const rawQuery: string = event?.rawQueryString ?? "";
  const querySuffix =
    rawQuery && !rawPath.includes("?")
      ? `?${rawQuery}`
      : event?.queryStringParameters && !rawPath.includes("?")
        ? `?${new URLSearchParams(event.queryStringParameters).toString()}`
        : "";
  const method: string =
    event?.requestContext?.http?.method ?? event?.httpMethod ?? "GET";

  const staticFiles = typeof FILES !== "undefined" ? FILES : undefined;
  const { pathname } = parseRequestPath(rawPath);
  if (method === "GET" && staticFiles && Object.hasOwn(staticFiles, pathname)) {
    return {
      statusCode: 200,
      isBase64Encoded: true,
      body: staticFiles[pathname],
      headers: {
        "content-type": contentTypeForPath(pathname),
        "x-content-type-options": "nosniff",
        "cache-control": pathname === "/" ? "no-store" : "public, max-age=86400",
      },
    };
  }

  const token = extractBearerToken(event?.headers);
  const body = decodeRequestBody(event?.body, Boolean(event?.isBase64Encoded));
  const clientKey =
    event?.requestContext?.http?.sourceIp ||
    event?.requestContext?.identity?.sourceIp ||
    getHeader(event?.headers, "x-forwarded-for").split(",")[0]?.trim() ||
    "unknown";

  return defaultApi(rawPath + querySuffix, method, token, body, clientKey);
}
