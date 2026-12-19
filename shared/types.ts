export type RiskLevel = "LOW" | "MEDIUM" | "HIGH" | "INSUFFICIENT_DATA";

export type RiskDisplayState =
  | "Low"
  | "Medium"
  | "High"
  | "Uncertain"
  | "Cancelled"
  | "Insufficient data";

export type ArrivalBasis =
  | "provider_estimate"
  | "schedule_based"
  | "demo_estimate"
  | "unavailable";

export type DataQuality =
  | "live"
  | "demo"
  | "schedule_only"
  | "stale"
  | "missing"
  | "cancelled";

export type TransferBufferSource =
  | "user_walk_plus_boarding"
  | "default_unknown_station";

export type RiskThresholds = {
  /** Buffer at or below this value (minutes) is HIGH risk. PRD §5 default: 0. */
  highMax: number;
  /** Buffer above highMax and at or below this value (minutes) is MEDIUM risk. PRD §5 default: 19. */
  mediumMax: number;
};

export type RiskAssessment = {
  risk: RiskLevel;
  bufferMinutes: number | null;
  arrivalBasis: ArrivalBasis;
  requiredTransferMinutes: number;
  transferBufferSource: TransferBufferSource;
  source: string;
  updatedAt: string;
  explanation: string;
  dataQuality: DataQuality;
  thresholds: RiskThresholds;
};

export type TrainRecord = {
  id: string;
  name: string;
  from: string;
  to: string;
  start: number;
  end: number;
  platform: number;
};

export type RankedAlternative = TrainRecord & {
  wait: number;
  spare: number;
  riskLevel: Exclude<RiskLevel, "INSUFFICIENT_DATA">;
  riskLabel: "Low" | "Medium" | "High";
  rankingReason: string;
  source: string;
  updatedAt: string;
  verified: boolean;
};
