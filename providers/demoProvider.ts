import {
  DEFAULT_TRANSFER_BUFFER_MINUTES,
  assess,
  inbound,
  outgoing,
  scenarios,
  type Trip,
} from "../rail.ts";
import type { DataQuality } from "../shared/types.ts";
import {
  ProviderError,
  makeJourneyId,
  parseJourneyId,
  validateTrainStatusPayload,
  type AlternativesLookup,
  type AlternativesQuery,
  type JourneyLookup,
  type JourneyQuery,
  type ProviderFault,
  type StatusQuery,
  type TrainCatalogue,
  type TrainDataProvider,
  type TrainOperationalStatus,
  type TrainStatusSnapshot,
} from "./types.ts";

export type DemoProviderOptions = {
  staleAfterMs?: number;
  defaultTransferMinutes?: number;
  defaultFault?: ProviderFault;
};

export const DEFAULT_STALE_AFTER_MS = 600_000;

export class DemoTrainDataProvider implements TrainDataProvider {
  readonly id = "demo";
  readonly label = "Fictional demo timetable";
  readonly isDemo = true;

  private readonly staleAfterMs: number;
  private readonly defaultTransferMinutes: number;
  private readonly defaultFault: ProviderFault | undefined;

  constructor(options: DemoProviderOptions = {}) {
    this.staleAfterMs = options.staleAfterMs ?? DEFAULT_STALE_AFTER_MS;
    this.defaultTransferMinutes =
      options.defaultTransferMinutes ?? DEFAULT_TRANSFER_BUFFER_MINUTES;
    this.defaultFault = options.defaultFault;
  }

  private maybeInjectFault(overrideFault?: ProviderFault): void {
    const fault = overrideFault ?? this.defaultFault;
    if (!fault) return;
    if (fault === "unavailable") {
      throw new ProviderError({
        code: "UNAVAILABLE",
        message: "Railway data provider is temporarily unavailable.",
        statusCode: 503,
        provider: this.id,
        retryable: true,
      });
    }
    if (fault === "rate_limited") {
      throw new ProviderError({
        code: "RATE_LIMITED",
        message: "Railway data provider rate limit reached. Retry later.",
        statusCode: 429,
        provider: this.id,
        retryable: true,
        retryAfterSeconds: 60,
      });
    }
    if (fault === "timeout") {
      throw new ProviderError({
        code: "TIMEOUT",
        message: "Railway data provider timed out before responding.",
        statusCode: 504,
        provider: this.id,
        retryable: true,
      });
    }
    // "malformed" is intentionally routed through validateTrainStatusPayload()
    // so callers exercise the real schema validator.
  }

  private isTimestampStale(updatedAt: string, nowMs: number): boolean {
    const parsed = Date.parse(updatedAt);
    if (!Number.isFinite(parsed)) return true;
    return nowMs - parsed > this.staleAfterMs;
  }

  async getCatalogue(): Promise<TrainCatalogue> {
    this.maybeInjectFault();
    return {
      inbound: [...inbound],
      outgoing: [...outgoing],
      source: "demo-timetable",
      isDemo: true,
    };
  }

  async getJourney(query: JourneyQuery): Promise<JourneyLookup> {
    const activeFault = query.fault ?? this.defaultFault;
    this.maybeInjectFault(query.fault);
    if (activeFault === "malformed") {
      // Run a deliberately broken payload through the schema validator.
      validateTrainStatusPayload({ trainId: query.trip.first, bad: true }, this.id);
    }

    const nowMs = query.nowMs ?? Date.now();
    const updatedAt = query.updatedAt ?? new Date(nowMs).toISOString();
    const agedStale =
      query.trip.mode !== "Cancelled" &&
      query.trip.mode !== "Insufficient data" &&
      this.isTimestampStale(updatedAt, nowMs);

    const effectiveTrip: Trip = agedStale
      ? { ...query.trip, mode: "Stale report" }
      : query.trip;

    let assessed;
    try {
      assessed = assess(effectiveTrip, {
        updatedAt,
        defaultTransferMinutes:
          query.defaultTransferMinutes ?? this.defaultTransferMinutes,
      });
    } catch (err) {
      throw new ProviderError({
        code: "INVALID_INPUT",
        message:
          err instanceof Error ? err.message : "Invalid journey parameters.",
        statusCode: 422,
        provider: this.id,
        retryable: false,
      });
    }

    return {
      journeyId: makeJourneyId(
        effectiveTrip.first,
        effectiveTrip.next,
        effectiveTrip.date,
      ),
      trip: effectiveTrip,
      first: assessed.first,
      next: assessed.next,
      date: effectiveTrip.date,
      walkMinutes: effectiveTrip.walk,
      requiredTransferMinutes: assessed.assessment.requiredTransferMinutes,
      transferBufferSource: assessed.assessment.transferBufferSource,
      arrival: assessed.arrival,
      departure: assessed.departure,
      gap: assessed.gap,
      margin: assessed.margin,
      state: assessed.state,
      stale: assessed.stale,
      cancel: assessed.cancel,
      scheduled: assessed.scheduled,
      missing: assessed.missing,
      assessment: assessed.assessment,
      alternatives: assessed.alternatives,
      source: assessed.assessment.source,
      updatedAt: assessed.assessment.updatedAt,
      isDemo: true,
    };
  }

  async getTrainStatus(
    trainId: string,
    query: StatusQuery = {},
  ): Promise<TrainStatusSnapshot> {
    const activeFault = query.fault ?? this.defaultFault;
    this.maybeInjectFault(query.fault);
    if (activeFault === "malformed") {
      return validateTrainStatusPayload(
        { trainId, platform: "broken", updatedAt: "not-a-date" },
        this.id,
      );
    }

    const cleanId = trainId.trim().toUpperCase();
    const record = [...inbound, ...outgoing].find((x) => x.id === cleanId);
    if (!record) {
      throw new ProviderError({
        code: "NOT_FOUND",
        message: `Demo train '${cleanId}' was not found.`,
        statusCode: 404,
        provider: this.id,
        retryable: false,
      });
    }

    const nowMs = query.nowMs ?? Date.now();
    const updatedAt = query.updatedAt ?? new Date(nowMs).toISOString();
    const mode = query.mode ?? "On time";
    if (mode !== "Custom" && !scenarios.includes(mode)) {
      throw new ProviderError({
        code: "INVALID_INPUT",
        message: `Unknown demo mode '${mode}'.`,
        statusCode: 422,
        provider: this.id,
        retryable: false,
      });
    }

    const delay =
      typeof query.delayMinutes === "number" &&
      Number.isInteger(query.delayMinutes) &&
      query.delayMinutes >= 0 &&
      query.delayMinutes <= 240
        ? query.delayMinutes
        : mode === "Light fog"
          ? 8
          : mode === "Dense fog" || mode === "Both delayed" || mode === "Stale report"
            ? 24
            : mode === "Severe delay"
              ? 150
              : 0;

    const agedStale =
      mode !== "Cancelled" &&
      mode !== "Insufficient data" &&
      this.isTimestampStale(updatedAt, nowMs);
    const effectiveMode = agedStale ? "Stale report" : mode;

    let status: TrainOperationalStatus;
    let dataQuality: DataQuality;
    let source: string;
    let estimatedStart: number | null;
    let estimatedEnd: number | null;
    let delayMinutes: number | null;

    if (effectiveMode === "Cancelled") {
      status = "cancelled";
      dataQuality = "cancelled";
      source = "demo-timetable";
      estimatedStart = null;
      estimatedEnd = null;
      delayMinutes = null;
    } else if (effectiveMode === "Insufficient data") {
      status = "missing";
      dataQuality = "missing";
      source = "demo-provider-missing-data";
      estimatedStart = null;
      estimatedEnd = null;
      delayMinutes = null;
    } else if (effectiveMode === "Stale report") {
      status = "stale";
      dataQuality = "stale";
      source = "demo-timetable-stale";
      estimatedStart = null;
      estimatedEnd = null;
      delayMinutes = null;
    } else if (effectiveMode === "Schedule only") {
      status = "schedule_only";
      dataQuality = "schedule_only";
      source = "demo-timetable-schedule-only";
      estimatedStart = null;
      estimatedEnd = null;
      delayMinutes = null;
    } else {
      status = delay > 0 ? "delayed" : "on_time";
      dataQuality = "demo";
      source = "demo-timetable";
      estimatedStart = record.start + delay;
      estimatedEnd = record.end + delay;
      delayMinutes = delay;
    }

    const raw: TrainStatusSnapshot = {
      trainId: record.id,
      name: record.name,
      from: record.from,
      to: record.to,
      platform: record.platform,
      scheduledStart: record.start,
      scheduledEnd: record.end,
      estimatedStart,
      estimatedEnd,
      delayMinutes,
      status,
      source,
      updatedAt,
      dataQuality,
      isDemo: true,
    };

    return validateTrainStatusPayload(raw, this.id);
  }

  async getAlternatives(
    journeyId: string,
    query: AlternativesQuery = {},
  ): Promise<AlternativesLookup> {
    const parsed = parseJourneyId(journeyId);
    if (!parsed) {
      throw new ProviderError({
        code: "INVALID_INPUT",
        message: "Journey ID must match FIRST-NEXT-YYYY-MM-DD format.",
        statusCode: 422,
        provider: this.id,
        retryable: false,
      });
    }

    const mode = query.mode ?? "Dense fog";
    const delay =
      typeof query.delayMinutes === "number"
        ? query.delayMinutes
        : mode === "On time" || mode === "Schedule only" || mode === "Insufficient data"
          ? 0
          : mode === "Light fog"
            ? 8
            : mode === "Severe delay"
              ? 150
              : 24;
    const hold =
      typeof query.holdMinutes === "number"
        ? query.holdMinutes
        : mode === "Both delayed"
          ? 30
          : 0;

    const lookup = await this.getJourney({
      trip: {
        first: parsed.first,
        next: parsed.next,
        date: parsed.date,
        walk: query.walkMinutes ?? 12,
        delay,
        hold,
        mode,
        useDefaultTransfer: query.useDefaultTransfer,
      },
      updatedAt: query.updatedAt,
      nowMs: query.nowMs,
      fault: query.fault,
      defaultTransferMinutes: query.defaultTransferMinutes,
    });

    return {
      journeyId: lookup.journeyId,
      corridor: `${lookup.next.from} → ${lookup.next.to}`,
      options: lookup.alternatives,
      source: lookup.source,
      updatedAt: lookup.updatedAt,
      verified: !lookup.stale && !lookup.missing,
      dataQuality: lookup.assessment.dataQuality,
      isDemo: true,
    };
  }
}
