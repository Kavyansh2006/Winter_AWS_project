import type {
  ArrivalBasis,
  DataQuality,
  RankedAlternative,
  RiskAssessment,
  RiskLevel,
  RiskThresholds,
  TrainRecord,
  TransferBufferSource,
} from "./types.ts";

/** PRD §5 rule-based thresholds: High <= 0, Medium 1–19, Low >= 20. */
export const PRD_RISK_THRESHOLDS: RiskThresholds = {
  highMax: 0,
  mediumMax: 19,
};

export const DEFAULT_TRANSFER_BUFFER_MINUTES = 15;
export const BOARDING_ALLOWANCE_MINUTES = 3;
export const MIN_ALTERNATIVE_BUFFER_MINUTES = 5;

export function classifyRiskLevel(
  bufferMinutes: number,
  thresholds: RiskThresholds = PRD_RISK_THRESHOLDS,
): Exclude<RiskLevel, "INSUFFICIENT_DATA"> {
  if (!Number.isFinite(bufferMinutes)) {
    throw new Error("Buffer must be a finite number.");
  }
  if (bufferMinutes <= thresholds.highMax) return "HIGH";
  if (bufferMinutes <= thresholds.mediumMax) return "MEDIUM";
  return "LOW";
}

export function riskLevelToLabel(
  level: Exclude<RiskLevel, "INSUFFICIENT_DATA">,
): "Low" | "Medium" | "High" {
  if (level === "LOW") return "Low";
  if (level === "MEDIUM") return "Medium";
  return "High";
}

export function formatClock(minutes: number): string {
  return (
    [Math.floor(minutes / 60) % 24, ((minutes % 60) + 60) % 60]
      .map((x) => String(x).padStart(2, "0"))
      .join(":") + (minutes >= 1440 ? " +1" : "")
  );
}

export type RiskEvaluationInput = {
  scheduledArrival: number | null | undefined;
  estimatedArrival: number | null | undefined;
  connectingDeparture: number | null | undefined;
  requiredTransferMinutes?: number | null;
  transferBufferSource?: TransferBufferSource;
  defaultTransferMinutes?: number;
  dataQuality: DataQuality;
  source: string;
  updatedAt?: string;
  thresholds?: RiskThresholds;
};

export function evaluateConnectionRisk(
  input: RiskEvaluationInput,
): RiskAssessment {
  const thresholds = input.thresholds ?? PRD_RISK_THRESHOLDS;
  const fallbackBuffer =
    typeof input.defaultTransferMinutes === "number" &&
    Number.isFinite(input.defaultTransferMinutes) &&
    input.defaultTransferMinutes >= 1
      ? Math.round(input.defaultTransferMinutes)
      : DEFAULT_TRANSFER_BUFFER_MINUTES;

  const hasCustomBuffer =
    typeof input.requiredTransferMinutes === "number" &&
    Number.isFinite(input.requiredTransferMinutes) &&
    input.requiredTransferMinutes >= 1;

  const requiredTransferMinutes = hasCustomBuffer
    ? Math.round(input.requiredTransferMinutes!)
    : fallbackBuffer;

  const transferBufferSource: TransferBufferSource = hasCustomBuffer
    ? (input.transferBufferSource ?? "user_walk_plus_boarding")
    : "default_unknown_station";

  const updatedAt = input.updatedAt ?? new Date().toISOString();
  const bufferNote =
    transferBufferSource === "default_unknown_station"
      ? ` (using disclosed default ${requiredTransferMinutes} min transfer buffer)`
      : "";

  if (input.dataQuality === "cancelled") {
    return {
      risk: "HIGH",
      bufferMinutes: null,
      arrivalBasis: "unavailable",
      requiredTransferMinutes,
      transferBufferSource,
      source: input.source,
      updatedAt,
      explanation: "The onward train is cancelled. Review reachable alternatives.",
      dataQuality: "cancelled",
      thresholds,
    };
  }

  if (input.dataQuality === "stale") {
    return {
      risk: "INSUFFICIENT_DATA",
      bufferMinutes: null,
      arrivalBasis: "unavailable",
      requiredTransferMinutes,
      transferBufferSource,
      source: input.source,
      updatedAt,
      explanation:
        "Updates are over 10 minutes old. Check station announcements before changing plans.",
      dataQuality: "stale",
      thresholds,
    };
  }

  const hasEstimated =
    typeof input.estimatedArrival === "number" &&
    Number.isFinite(input.estimatedArrival);
  const hasScheduled =
    typeof input.scheduledArrival === "number" &&
    Number.isFinite(input.scheduledArrival);
  const hasDeparture =
    typeof input.connectingDeparture === "number" &&
    Number.isFinite(input.connectingDeparture);

  if (
    input.dataQuality === "missing" ||
    !hasDeparture ||
    (!hasEstimated && !hasScheduled)
  ) {
    return {
      risk: "INSUFFICIENT_DATA",
      bufferMinutes: null,
      arrivalBasis: "unavailable",
      requiredTransferMinutes,
      transferBufferSource,
      source: input.source,
      updatedAt,
      explanation:
        "Essential arrival or departure timing is missing. FogRoute cannot calculate a reliable buffer.",
      dataQuality: "missing",
      thresholds,
    };
  }

  const useSchedule = input.dataQuality === "schedule_only" || !hasEstimated;
  const arrivalMinutes = useSchedule
    ? input.scheduledArrival!
    : input.estimatedArrival!;
  const gap = input.connectingDeparture! - arrivalMinutes;
  const bufferMinutes = gap - requiredTransferMinutes;

  let arrivalBasis: ArrivalBasis;
  let effectiveQuality: DataQuality;
  if (useSchedule) {
    arrivalBasis = "schedule_based";
    effectiveQuality = "schedule_only";
  } else if (input.dataQuality === "live") {
    arrivalBasis = "provider_estimate";
    effectiveQuality = "live";
  } else {
    arrivalBasis = "demo_estimate";
    effectiveQuality = "demo";
  }

  const risk =
    gap < 0 ? "HIGH" : classifyRiskLevel(bufferMinutes, thresholds);

  const prefix =
    arrivalBasis === "schedule_based"
      ? "Schedule-based estimate (no running report): "
      : "";

  const explanation =
    gap < 0
      ? `${prefix}incoming train arrives ${-gap} min after connecting departure; required buffer is ${requiredTransferMinutes} min${bufferNote}.`
      : bufferMinutes <= thresholds.highMax
        ? `${prefix}only ${gap} min between trains leaves ${bufferMinutes} min after the ${requiredTransferMinutes} min transfer buffer${bufferNote}.`
        : `${prefix}${gap} min between trains leaves ${bufferMinutes} min buffer after the ${requiredTransferMinutes} min transfer requirement${bufferNote}.`;

  return {
    risk,
    bufferMinutes,
    arrivalBasis,
    requiredTransferMinutes,
    transferBufferSource,
    source: input.source,
    updatedAt,
    explanation,
    dataQuality: effectiveQuality,
    thresholds,
  };
}

export type RankAlternativesInput = {
  candidates: TrainRecord[];
  currentNext: TrainRecord;
  scheduledFirstEnd: number;
  effectiveArrival: number | null;
  requiredTransferMinutes: number;
  maxWindowMinutes?: number;
  minSpareMinutes?: number;
  source: string;
  updatedAt: string;
  verified: boolean;
  thresholds?: RiskThresholds;
};

export function rankAlternativeTrains(
  input: RankAlternativesInput,
): RankedAlternative[] {
  if (input.effectiveArrival === null || !Number.isFinite(input.effectiveArrival)) {
    return [];
  }
  const thresholds = input.thresholds ?? PRD_RISK_THRESHOLDS;
  const maxWindow = input.maxWindowMinutes ?? 360;
  const minSpare = input.minSpareMinutes ?? MIN_ALTERNATIVE_BUFFER_MINUTES;
  const arrivalForFilter = input.verified
    ? input.effectiveArrival
    : input.scheduledFirstEnd;

  const bandRank = { LOW: 2, MEDIUM: 1, HIGH: 0 } as const;

  const items: RankedAlternative[] = input.candidates
    .filter(
      (x) =>
        x.from === input.currentNext.from &&
        x.to === input.currentNext.to &&
        x.id !== input.currentNext.id &&
        x.start > input.currentNext.start &&
        x.start - input.scheduledFirstEnd <= maxWindow,
    )
    .map((x) => {
      const wait = x.start - arrivalForFilter;
      const spare = wait - input.requiredTransferMinutes;
      const riskLevel = classifyRiskLevel(spare, thresholds);
      const riskLabel = riskLevelToLabel(riskLevel);
      const rankingReason = input.verified
        ? `${riskLabel} risk (${spare} min buffer), arrives ${formatClock(x.end)}.`
        : "Unverified timetable lead only — current report is stale.";
      return {
        ...x,
        wait,
        spare,
        riskLevel,
        riskLabel,
        rankingReason,
        source: input.source,
        updatedAt: input.updatedAt,
        verified: input.verified,
      };
    })
    .filter((x) => x.spare >= minSpare)
    .sort(
      (a, b) =>
        bandRank[b.riskLevel] - bandRank[a.riskLevel] ||
        a.end - b.end ||
        a.wait - b.wait,
    );

  return items;
}
