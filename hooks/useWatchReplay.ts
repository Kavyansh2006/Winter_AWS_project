import { useCallback, useEffect, useRef, useState } from "react";
import { offlineReplay } from "../portable.ts";
import type { Trip } from "../rail.ts";
import { ApiRequestError, type WatchResponse } from "../components/types.ts";

const useBrowserClock =
  location.protocol === "file:" ||
  import.meta.env.PROD ||
  Boolean(import.meta.env.VITE_API_BASE_URL);

async function callWatchApi(
  method: "GET" | "POST" | "DELETE",
  body?: Trip,
  token = "",
): Promise<WatchResponse | { done: true }> {
  if (useBrowserClock) {
    return offlineReplay(method, body);
  }
  const res = await fetch("/api/watch", {
    method,
    signal: AbortSignal.timeout(8000),
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    throw new ApiRequestError("Request failed", res.status);
  }
  return res.json();
}

type UseWatchReplayOptions = {
  watchToken: string;
  observed: number;
  onTokenChange: (token: string) => void;
  onUpdate: (trip: Trip, at: number) => void;
  onError: (message: string) => void;
};

export function useWatchReplay({
  watchToken,
  observed,
  onTokenChange,
  onUpdate,
  onError,
}: UseWatchReplayOptions) {
  const [busy, setBusy] = useState(false);
  const [polling, setPolling] = useState(false);
  const observedRef = useRef(observed);
  const onUpdateRef = useRef(onUpdate);
  const onTokenRef = useRef(onTokenChange);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    observedRef.current = observed;
  }, [observed]);
  useEffect(() => {
    onUpdateRef.current = onUpdate;
  }, [onUpdate]);
  useEffect(() => {
    onTokenRef.current = onTokenChange;
  }, [onTokenChange]);
  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    if (!watchToken) {
      setPolling(false);
      return;
    }
    let active = true;

    async function refresh() {
      setPolling(true);
      try {
        const data = (await callWatchApi(
          "GET",
          undefined,
          watchToken,
        )) as WatchResponse;
        if (!active) return;
        if (typeof data.at === "number" && data.trip && data.at > observedRef.current) {
          onUpdateRef.current(data.trip, data.at);
        }
        if (data.done) {
          onTokenRef.current("");
        }
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiRequestError && err.status === 404) {
          onTokenRef.current("");
          onErrorRef.current(
            "Replay session expired or server restarted. Start a new replay when ready.",
          );
          return;
        }
        if (useBrowserClock) {
          onTokenRef.current("");
          onErrorRef.current(
            "Offline replay session was cleared. Click Run replay to start again.",
          );
          return;
        }
        onErrorRef.current(
          "Cannot refresh replay right now. Showing the last demo report.",
        );
      } finally {
        if (active) setPolling(false);
      }
    }

    void refresh();
    const id = setInterval(() => void refresh(), 7000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [watchToken]);

  const toggleReplay = useCallback(
    async (trip: Trip) => {
      setBusy(true);
      onErrorRef.current("");
      try {
        if (watchToken) {
          await callWatchApi("DELETE", undefined, watchToken);
          onTokenRef.current("");
        } else {
          const data = (await callWatchApi("POST", trip)) as WatchResponse;
          if (data.trip && typeof data.at === "number") {
            onUpdateRef.current(data.trip, data.at);
          }
          onTokenRef.current(data.token || "");
        }
      } catch {
        if (watchToken) {
          onTokenRef.current("");
        }
        onErrorRef.current(
          watchToken
            ? "Disconnected. Any server replay expires automatically."
            : "Replay unavailable. Use the scenario selector instead.",
        );
      } finally {
        setBusy(false);
      }
    },
    [watchToken],
  );

  return { busy, polling, toggleReplay };
}
