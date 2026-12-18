import { scenario, stages, type Trip } from "./rail.ts";
// File builds have no server. Advance the same demo sequence on the local clock.
export function offlineReplay(method: string, body?: Trip) {
  const key = "fogroute-offline";
  if (method === "DELETE") {
    localStorage.removeItem(key);
    return { done: true };
  }
  if (method === "POST")
    localStorage.setItem(key, JSON.stringify({ body, start: Date.now() }));
  const { body: trip, start } = JSON.parse(localStorage.getItem(key) || "null");
  const step = Math.min(
    stages.length - 1,
    Math.floor((Date.now() - start) / 60000),
  );
  return {
    trip: scenario(trip, stages[step]),
    at: start + step * 60000,
    done: step === stages.length - 1,
    token: "offline",
  };
}
