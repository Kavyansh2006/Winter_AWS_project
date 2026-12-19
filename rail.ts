import {
  BOARDING_ALLOWANCE_MINUTES,
  DEFAULT_TRANSFER_BUFFER_MINUTES,
  MIN_ALTERNATIVE_BUFFER_MINUTES,
  PRD_RISK_THRESHOLDS,
  classifyRiskLevel,
  evaluateConnectionRisk,
  formatClock,
  rankAlternativeTrains,
  riskLevelToLabel,
} from "./shared/risk.ts";
import type {
  ArrivalBasis,
  DataQuality,
  RankedAlternative,
  RiskAssessment,
  RiskDisplayState,
  RiskLevel,
  RiskThresholds,
  TrainRecord,
  TransferBufferSource,
} from "./shared/types.ts";

export {
  BOARDING_ALLOWANCE_MINUTES,
  DEFAULT_TRANSFER_BUFFER_MINUTES,
  MIN_ALTERNATIVE_BUFFER_MINUTES,
  PRD_RISK_THRESHOLDS,
  classifyRiskLevel,
  evaluateConnectionRisk,
  rankAlternativeTrains,
  riskLevelToLabel,
};
export type {
  ArrivalBasis,
  DataQuality,
  RankedAlternative,
  RiskAssessment,
  RiskDisplayState,
  RiskLevel,
  RiskThresholds,
  TrainRecord,
  TransferBufferSource,
};

export type Train = TrainRecord;

function train(
  id: string,
  name: string,
  from: string,
  to: string,
  start: number,
  end: number,
  platform: number,
): Train {
  return { id, name, from, to, start, end, platform };
}

const k = "Kanpur Central",
  l = "Lucknow",
  d = "New Delhi",
  a = "Agra Cantt",
  p = "Prayagraj";

export const inbound: Train[] = [
  train("F101", "Sangam Express", p, k, 940, 1080, 2),
  train("F102", "Yamuna Mail", d, k, 740, 1060, 5),
  train("F103", "Taj Intercity", d, a, 830, 975, 1),
  train("F104", "Midnight Express", p, k, 1305, 1435, 4),
];

export const outgoing: Train[] = [
  train("F202", "Awadh Express", k, l, 1115, 1195, 7),
  train("F303", "Gomti Local", k, l, 1120, 1230, 4),
  train("F404", "Lucknow Intercity", k, l, 1145, 1220, 6),
  train("F505", "Ganga Mail", k, l, 1170, 1265, 8),
  train("F606", "Braj Express", a, k, 1010, 1180, 3),
  train("F707", "Doab Mail", a, k, 1065, 1260, 5),
  train("F808", "Night Link", k, l, 1460, 1565, 5),
  train("F909", "Dawn Passenger", k, l, 1525, 1640, 1),
];

export const scenarios = [
  "On time",
  "Light fog",
  "Dense fog",
  "Both delayed",
  "Stale report",
  "Schedule only",
  "Cancelled",
  "Severe delay",
  "Insufficient data",
];

export type Trip = {
  first: string;
  next: string;
  date: string;
  walk: number;
  delay: number;
  hold: number;
  mode: string;
  useDefaultTransfer?: boolean;
};

export function today() {
  return new Date(Date.now() + 19800000).toISOString().slice(0, 10);
}

export const example: Trip = {
  first: "F101",
  next: "F202",
  date: today(),
  walk: 12,
  delay: 24,
  hold: 0,
  mode: "Dense fog",
};

const SCENARIO_DELAYS = [0, 8, 24, 24, 24, 0, 12, 150, 0] as const;

export function scenario(t: Trip, mode: string): Trip {
  const i = scenarios.indexOf(mode);
  if (i === -1) {
    throw new Error(`Unknown scenario: ${mode}`);
  }
  return {
    ...t,
    mode,
    delay: SCENARIO_DELAYS[i],
    hold: i === 3 ? 30 : 0,
  };
}

export function time(n: number) {
  return formatClock(n);
}

/**
 * PRD §5 thresholds:
 * - buffer <= 0 min -> "High"
 * - 0 < buffer < 20 min -> "Medium"
 * - buffer >= 20 min -> "Low"
 */
export function risk(
  n: number,
  limits: { high: number; low: number } = { high: 0, low: 20 },
): "High" | "Medium" | "Low" {
  return n <= limits.high ? "High" : n < limits.low ? "Medium" : "Low";
}

export type AssessOptions = {
  updatedAt?: string;
  defaultTransferMinutes?: number;
  thresholds?: RiskThresholds;
  source?: string;
};

export function assess(t: Trip, options: AssessOptions = {}) {
  const first = inbound.find((x) => x.id === t.first),
    next = outgoing.find((x) => x.id === t.next);
  if (
    !first ||
    !next ||
    first.to !== next.from ||
    next.start <= first.end ||
    next.start - first.end > 360
  )
    throw Error("Select a matching connection within six hours.");
  if (
    !/^\d{4}-\d\d-\d\d$/.test(t.date) ||
    !Number.isFinite(Date.parse(t.date)) ||
    new Date(t.date).toISOString().slice(0, 10) !== t.date
  )
    throw Error("Choose a valid travel date.");
  if (
    ![t.walk, t.delay, t.hold].every(
      (x) => Number.isInteger(x) && x >= 0 && x <= 240,
    ) ||
    t.walk < 1 ||
    t.walk > 60 ||
    ![...scenarios, "Custom"].includes(t.mode)
  )
    throw Error("Allow 1–60 minutes to walk and 0–240 minutes of delay.");

  const stale = t.mode === "Stale report",
    cancel = t.mode === "Cancelled",
    scheduled = t.mode === "Schedule only",
    missing = t.mode === "Insufficient data";

  const useDefaultTransfer = Boolean(t.useDefaultTransfer);
  const defaultTransferMinutes =
    options.defaultTransferMinutes ?? DEFAULT_TRANSFER_BUFFER_MINUTES;
  const thresholds = options.thresholds ?? PRD_RISK_THRESHOLDS;
  const updatedAt = options.updatedAt ?? new Date().toISOString();
  const source =
    options.source ??
    (stale
      ? "demo-timetable-stale"
      : scheduled
        ? "demo-timetable-schedule-only"
        : missing
          ? "demo-provider-missing-data"
          : "demo-timetable");

  const need = useDefaultTransfer
    ? defaultTransferMinutes
    : t.walk + BOARDING_ALLOWANCE_MINUTES;
  const arrival = first.end + (scheduled ? 0 : t.delay);
  const departure = next.start + (scheduled ? 0 : t.hold);
  const gap = departure - arrival;
  const margin = gap - need;

  const dataQuality: DataQuality = cancel
    ? "cancelled"
    : stale
      ? "stale"
      : missing
        ? "missing"
        : scheduled
          ? "schedule_only"
          : "demo";

  const assessment = evaluateConnectionRisk({
    scheduledArrival: missing ? null : first.end,
    estimatedArrival: scheduled || missing ? null : arrival,
    connectingDeparture: missing ? null : departure,
    requiredTransferMinutes: useDefaultTransfer ? null : need,
    transferBufferSource: useDefaultTransfer
      ? "default_unknown_station"
      : "user_walk_plus_boarding",
    defaultTransferMinutes,
    dataQuality,
    source,
    updatedAt,
    thresholds,
  });

  const state: RiskDisplayState = cancel
    ? "Cancelled"
    : stale
      ? "Uncertain"
      : missing
        ? "Insufficient data"
        : riskLevelToLabel(assessment.risk as Exclude<RiskLevel, "INSUFFICIENT_DATA">);

  const alternatives = rankAlternativeTrains({
    candidates: outgoing,
    currentNext: next,
    scheduledFirstEnd: first.end,
    effectiveArrival: missing ? null : stale ? first.end : arrival,
    requiredTransferMinutes: assessment.requiredTransferMinutes,
    source,
    updatedAt,
    verified: !stale,
    thresholds,
  });

  return {
    first,
    next,
    arrival,
    departure,
    need: assessment.requiredTransferMinutes,
    gap,
    margin,
    state,
    stale,
    cancel,
    scheduled,
    missing,
    alternatives,
    assessment,
  };
}

export const stages = [
  "On time",
  "Light fog",
  "Dense fog",
  "Stale report",
  "Both delayed",
  "On time",
  "On time",
];
