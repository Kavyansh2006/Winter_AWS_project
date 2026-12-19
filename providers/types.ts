import type {
  DataQuality,
  RankedAlternative,
  RiskAssessment,
  TrainRecord,
  TransferBufferSource,
} from "../shared/types.ts";
import type { Trip } from "../rail.ts";

export type ProviderFault =
  | "unavailable"
  | "rate_limited"
  | "malformed"
  | "timeout";

export type ProviderErrorCode =
  | "NOT_FOUND"
  | "INVALID_INPUT"
  | "UNAVAILABLE"
  | "RATE_LIMITED"
  | "MALFORMED_RESPONSE"
  | "TIMEOUT"
  | "MISCONFIGURED";

export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly statusCode: number;
  readonly retryable: boolean;
  readonly provider: string;
  readonly retryAfterSeconds: number | undefined;

  constructor(options: {
    code: ProviderErrorCode;
    message: string;
    statusCode: number;
    provider: string;
    retryable?: boolean;
    retryAfterSeconds?: number;
  }) {
    super(options.message);
    this.name = "ProviderError";
    this.code = options.code;
    this.statusCode = options.statusCode;
    this.provider = options.provider;
    this.retryable = Boolean(options.retryable);
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export type TrainOperationalStatus =
  | "on_time"
  | "delayed"
  | "cancelled"
  | "schedule_only"
  | "stale"
  | "missing";

export type TrainStatusSnapshot = {
  trainId: string;
  name: string;
  from: string;
  to: string;
  platform: number;
  scheduledStart: number;
  scheduledEnd: number;
  estimatedStart: number | null;
  estimatedEnd: number | null;
  delayMinutes: number | null;
  status: TrainOperationalStatus;
  source: string;
  updatedAt: string;
  dataQuality: DataQuality;
  isDemo: boolean;
};

export type JourneyLookup = {
  journeyId: string;
  trip: Trip;
  first: TrainRecord;
  next: TrainRecord;
  date: string;
  walkMinutes: number;
  requiredTransferMinutes: number;
  transferBufferSource: TransferBufferSource;
  arrival: number;
  departure: number;
  gap: number;
  margin: number;
  state: string;
  stale: boolean;
  cancel: boolean;
  scheduled: boolean;
  missing: boolean;
  assessment: RiskAssessment;
  alternatives: RankedAlternative[];
  source: string;
  updatedAt: string;
  isDemo: boolean;
};

export type AlternativesLookup = {
  journeyId: string;
  corridor: string;
  options: RankedAlternative[];
  source: string;
  updatedAt: string;
  verified: boolean;
  dataQuality: DataQuality;
  isDemo: boolean;
};

export type JourneyQuery = {
  trip: Trip;
  updatedAt?: string;
  nowMs?: number;
  fault?: ProviderFault;
  defaultTransferMinutes?: number;
};

export type StatusQuery = {
  mode?: string;
  delayMinutes?: number;
  updatedAt?: string;
  nowMs?: number;
  fault?: ProviderFault;
};

export type AlternativesQuery = {
  mode?: string;
  delayMinutes?: number;
  holdMinutes?: number;
  walkMinutes?: number;
  useDefaultTransfer?: boolean;
  updatedAt?: string;
  nowMs?: number;
  fault?: ProviderFault;
  defaultTransferMinutes?: number;
};

export type TrainCatalogue = {
  inbound: TrainRecord[];
  outgoing: TrainRecord[];
  source: string;
  isDemo: boolean;
};

/**
 * PRD §7 provider contract. Real adapters must only be added once a permitted
 * API is verified, and must never silently replace failed live responses with
 * fabricated values.
 */
export interface TrainDataProvider {
  readonly id: string;
  readonly label: string;
  readonly isDemo: boolean;
  getCatalogue(): Promise<TrainCatalogue>;
  getJourney(query: JourneyQuery): Promise<JourneyLookup>;
  getTrainStatus(
    trainId: string,
    query?: StatusQuery,
  ): Promise<TrainStatusSnapshot>;
  getAlternatives(
    journeyId: string,
    query?: AlternativesQuery,
  ): Promise<AlternativesLookup>;
}

const VALID_DATA_QUALITIES = new Set<string>([
  "live",
  "demo",
  "schedule_only",
  "stale",
  "missing",
  "cancelled",
]);

const VALID_STATUSES = new Set<string>([
  "on_time",
  "delayed",
  "cancelled",
  "schedule_only",
  "stale",
  "missing",
]);

function isFiniteOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value));
}

export function validateTrainStatusPayload(
  raw: unknown,
  providerId: string,
): TrainStatusSnapshot {
  if (!raw || typeof raw !== "object") {
    throw new ProviderError({
      code: "MALFORMED_RESPONSE",
      message: "Provider returned an invalid train status payload.",
      statusCode: 502,
      provider: providerId,
      retryable: false,
    });
  }
  const obj = raw as Record<string, unknown>;
  const validStrings =
    typeof obj.trainId === "string" &&
    obj.trainId.length > 0 &&
    typeof obj.name === "string" &&
    typeof obj.from === "string" &&
    typeof obj.to === "string" &&
    typeof obj.source === "string" &&
    typeof obj.updatedAt === "string" &&
    Number.isFinite(Date.parse(obj.updatedAt));

  const validNumbers =
    typeof obj.platform === "number" &&
    Number.isInteger(obj.platform) &&
    obj.platform >= 1 &&
    typeof obj.scheduledStart === "number" &&
    Number.isFinite(obj.scheduledStart) &&
    typeof obj.scheduledEnd === "number" &&
    Number.isFinite(obj.scheduledEnd) &&
    isFiniteOrNull(obj.estimatedStart) &&
    isFiniteOrNull(obj.estimatedEnd) &&
    isFiniteOrNull(obj.delayMinutes);

  const validEnums =
    typeof obj.status === "string" &&
    VALID_STATUSES.has(obj.status) &&
    typeof obj.dataQuality === "string" &&
    VALID_DATA_QUALITIES.has(obj.dataQuality) &&
    typeof obj.isDemo === "boolean";

  if (!validStrings || !validNumbers || !validEnums) {
    throw new ProviderError({
      code: "MALFORMED_RESPONSE",
      message: "Provider response failed train status schema validation.",
      statusCode: 502,
      provider: providerId,
      retryable: false,
    });
  }

  return obj as TrainStatusSnapshot;
}

export function makeJourneyId(first: string, next: string, date: string): string {
  return `${first}-${next}-${date}`;
}

export function parseJourneyId(
  journeyId: string,
): { first: string; next: string; date: string } | null {
  const match = /^([A-Za-z0-9]+)-([A-Za-z0-9]+)-(\d{4}-\d{2}-\d{2})$/.exec(
    journeyId.trim(),
  );
  if (!match) return null;
  const [, first, next, date] = match;
  if (
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  ) {
    return null;
  }
  return { first, next, date };
}
