import { useEffect, useState } from "react";
import type { Trip } from "../rail.ts";
import type { LocalSubscriptionRef } from "../components/AlertsView.tsx";

// The local server has no EventBridge timer. Drive the real monitor with
// updates for this browser's own demo journeys. Never publish to SNS.
export function useDemoAlerts(trip: Trip, subscriptions: LocalSubscriptionRef[]) {
  const [status, set] = useState<Record<string, string>>({});
  const key = JSON.stringify(trip);
  useEffect(() => {
    if (
      location.protocol === "file:" ||
      !import.meta.env.DEV ||
      import.meta.env.VITE_API_BASE_URL
    )
      return;
    let active = true;
    for (const sub of subscriptions) {
      if (
        sub.deliveryMode !== "mock" ||
        sub.journeyKey !== [trip.first, trip.next, trip.date].join("-")
      )
        continue;
      const message = (s: string) => {
        if (active) set((old) => ({ ...old, [sub.subscriptionId]: s }));
      };
      async function run() {
        try {
          const res = await fetch(
            "/api/v1/alerts/subscriptions/" +
              encodeURIComponent(sub.subscriptionId) +
              "/demo-check",
            {
              method: "POST",
              headers: {
                Authorization: "Bearer " + sub.unsubscribeToken,
                "Content-Type": "application/json",
              },
              body: key,
              signal: AbortSignal.timeout(8000),
            },
          );
          if (res.status === 404) {
            message("Session expired. Remove this entry and subscribe again.");
            return;
          }
          if (!res.ok) throw Error();
          const data = await res.json();
          message(
            data.triggered
              ? "Simulated alert sent · " + data.risk
              : data.suppressed
                ? "Duplicate alert suppressed · " + data.risk
                : data.unknown
                  ? "Waiting for a fresh report"
                  : "Below your alert threshold",
          );
        } catch {
          message("Alert check unavailable. Change the scenario to retry.");
        }
      }
      void run();
    }
    return () => {
      active = false;
    };
  }, [key, subscriptions]);
  return status;
}
