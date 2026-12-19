import { scenario, stages, type Trip } from "./rail.ts";

const OFFLINE_KEY = "fogroute-offline";

export type OfflineReplayResult = {
  trip: Trip;
  at: number;
  done: boolean;
  token: string;
};

type StoredOffline = {
  body: Trip;
  start: number;
};

function readStored(): StoredOffline | null {
  try {
    const raw = localStorage.getItem(OFFLINE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredOffline> | null;
    if (
      !parsed ||
      typeof parsed.start !== "number" ||
      !Number.isFinite(parsed.start) ||
      !parsed.body ||
      typeof parsed.body !== "object"
    ) {
      return null;
    }
    return { body: parsed.body, start: parsed.start };
  } catch {
    return null;
  }
}

// File builds have no server. Advance the same demo sequence on the local clock.
export function offlineReplay(
  method: string,
  body?: Trip,
): OfflineReplayResult | { done: true } {
  if (method === "DELETE") {
    try {
      localStorage.removeItem(OFFLINE_KEY);
    } catch {
      // Ignore storage errors in restricted contexts.
    }
    return { done: true };
  }

  if (method === "POST" && body) {
    const next: StoredOffline = { body, start: Date.now() };
    try {
      localStorage.setItem(OFFLINE_KEY, JSON.stringify(next));
    } catch {
      // Still return the initial stage even if storage quota is blocked.
      return {
        trip: scenario(body, stages[0]),
        at: next.start,
        done: stages.length === 1,
        token: "offline",
      };
    }
  }

  const stored = readStored();
  if (!stored) {
    throw new Error("Offline replay session not found");
  }

  const step = Math.max(
    0,
    Math.min(
      stages.length - 1,
      Math.floor((Date.now() - stored.start) / 60000),
    ),
  );

  return {
    trip: scenario(stored.body, stages[step]),
    at: stored.start + step * 60000,
    done: step === stages.length - 1,
    token: "offline",
  };
}
