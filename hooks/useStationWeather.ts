import { useEffect, useState } from "react";
import type { StationWeatherSnapshot } from "../providers/weatherProvider.ts";

const API_BASE =
  (typeof import.meta !== "undefined" &&
    (import.meta as { env?: Record<string, string | undefined> }).env
      ?.VITE_API_BASE_URL?.replace(/\/+$/, "")) ||
  "";

export function useStationWeather(station: string) {
  const isFileMode =
    typeof location !== "undefined" && location.protocol === "file:";
  const [weather, setWeather] = useState<StationWeatherSnapshot | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isFileMode || !station) {
      setWeather(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);

    async function load() {
      try {
        const res = await fetch(
          `${API_BASE}/api/v1/stations/${encodeURIComponent(station)}/weather`,
          { signal: controller.signal },
        );
        if (!res.ok) {
          setWeather(null);
          return;
        }
        const data = (await res.json()) as StationWeatherSnapshot;
        setWeather(data);
      } catch {
        if (!controller.signal.aborted) {
          setWeather(null);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => controller.abort();
  }, [isFileMode, station]);

  return { weather, loading };
}
