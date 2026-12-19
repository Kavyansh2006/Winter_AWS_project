import { useEffect, useState } from "react";
import type { Trip } from "../rail.ts";
import type { RankedAlternative, RiskAssessment } from "../shared/types.ts";

export type ApiConnectionMode = "offline" | "connecting" | "connected" | "fallback";

export type HealthResponse = {
  status: string;
  version: string;
  provider: string;
  providerLabel: string;
  isDemo: boolean;
  defaultTransferMinutes: number;
  staleAfterSeconds: number;
  timestamp: string;
};

export type PreviewResponse = {
  summary: { state: import("../rail.ts").RiskDisplayState };
  risk: RiskAssessment["risk"];
  bufferMinutes: number | null;
  arrivalBasis: RiskAssessment["arrivalBasis"];
  requiredTransferMinutes: number;
  transferBufferSource: RiskAssessment["transferBufferSource"];
  source: string;
  updatedAt: string;
  explanation: string;
  dataQuality: RiskAssessment["dataQuality"];
  journeyId: string;
  isDemo: boolean;
  assessment: RiskAssessment;
  alternatives: RankedAlternative[];
};

const API_BASE =
  (typeof import.meta !== "undefined" &&
    (
      import.meta as { env?: Record<string, string | undefined> }
    ).env?.VITE_API_BASE_URL?.replace(/\/+$/, "")) ||
  "";

export function useJourneyApi(trip: Trip, refreshKey: number) {
  const isFileMode = typeof location !== "undefined" && location.protocol === "file:";

  const [apiMode, setApiMode] = useState<ApiConnectionMode>(
    isFileMode ? "offline" : "connecting",
  );
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [previewState, setPreviewState] = useState<{
    key: string;
    data: PreviewResponse;
  } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [apiError, setApiError] = useState("");
  const tripKey = JSON.stringify([
    trip.first,
    trip.next,
    trip.date,
    trip.walk,
    trip.delay,
    trip.hold,
    trip.mode,
    Boolean(trip.useDefaultTransfer),
    refreshKey,
  ]);

  useEffect(() => {
    if (isFileMode) return;
    const controller = new AbortController();

    async function loadHealth() {
      try {
        const res = await fetch(`${API_BASE}/api/v1/health`, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        });
        if (!res.ok) return;
        const data = (await res.json()) as HealthResponse;
        if (
          !controller.signal.aborted &&
          Number.isInteger(data.defaultTransferMinutes) &&
          data.defaultTransferMinutes >= 1 &&
          data.defaultTransferMinutes <= 60
        )
          setHealth(data);
      } catch {
        // Preview request will surface connection fallback state.
      }
    }

    void loadHealth();
    return () => controller.abort();
  }, [isFileMode, refreshKey]);

  useEffect(() => {
    if (isFileMode) {
      setApiMode("offline");
      setPreviewState(null);
      setApiError("");
      setSyncing(false);
      return;
    }

    const controller = new AbortController();
    setSyncing(true);

    async function fetchPreview() {
      try {
        const res = await fetch(`${API_BASE}/api/v1/journeys/preview`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(trip),
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        });
        if (!res.ok) {
          let message = `API returned ${res.status}. Showing local demo calculation.`;
          try {
            const payload = (await res.json()) as { error?: string };
            if (payload?.error) {
              message = `${payload.error} Showing local demo calculation.`;
            }
          } catch {
            // Keep default HTTP status message.
          }
          if (controller.signal.aborted) return;
          setApiMode("fallback");
          setPreviewState(null);
          setApiError(message);
          return;
        }
        const data = (await res.json()) as PreviewResponse;
        if (controller.signal.aborted) return;
        if (
          !data?.assessment ||
          typeof data.assessment.explanation !== "string" ||
          ![
            "Low",
            "Medium",
            "High",
            "Uncertain",
            "Cancelled",
            "Insufficient data",
          ].includes(data.summary?.state) ||
          !Number.isInteger(data.requiredTransferMinutes) ||
          (data.bufferMinutes !== null && !Number.isInteger(data.bufferMinutes)) ||
          !Array.isArray(data.alternatives) ||
          data.alternatives.some(
            (a) =>
              !a ||
              typeof a.id !== "string" ||
              !Number.isFinite(a.start) ||
              !Number.isFinite(a.end),
          )
        )
          throw Error("Invalid preview");
        setPreviewState({ key: tripKey, data });
        setApiMode("connected");
        setApiError("");
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        setApiMode("fallback");
        setPreviewState(null);
        setApiError(
          "Backend API unreachable. Showing clearly labelled local demo calculation.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setSyncing(false);
        }
      }
    }

    void fetchPreview();
    return () => controller.abort();
  }, [isFileMode, tripKey]);

  const preview = previewState?.key === tripKey ? previewState.data : null;
  return { apiMode, health, preview, syncing, apiError };
}
