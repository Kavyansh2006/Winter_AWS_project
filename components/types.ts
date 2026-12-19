import type { Trip } from "../rail.ts";

export type ViewId = "home" | "dashboard" | "alerts" | "status";

export type RecentCheck = {
  trip: Trip;
  checkedAt: number;
  state: string;
  margin: number | null;
};

export type WatchResponse = {
  trip: Trip;
  at: number;
  done?: boolean;
  token?: string;
};

export class ApiRequestError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
  }
}

export function formatIstTime(ms: number) {
  return new Date(ms).toLocaleTimeString("en-GB", {
    timeZone: "Asia/Kolkata",
    hour12: false,
  });
}

export function formatDisplayDate(isoDate: string) {
  return new Date(isoDate + "T00:00Z").toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function riskTone(state: string): "green" | "amber" | "red" | "grey" {
  if (state === "Low") return "green";
  if (state === "Medium") return "amber";
  if (state === "High") return "red";
  return "grey";
}
