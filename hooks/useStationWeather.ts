import { useEffect, useState } from "react";
import {
  createWeatherService,
  type StationWeatherSnapshot,
} from "../providers/weatherProvider.ts";

const API_BASE =
  (typeof import.meta !== "undefined" &&
    (import.meta as { env?: Record<string, string | undefined> }).env
      ?.VITE_API_BASE_URL?.replace(/\/+$/, "")) ||
  "";

const directWeatherService = createWeatherService();

export function useStationWeather(station: string) {
  const isFileMode =
    typeof location !== "undefined" && location.protocol === "file:";
  const [weather, setWeather] = useState<StationWeatherSnapshot | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!station) {
      setWeather(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);

    async function load() {
      try {
        if (!isFileMode) {
          const res = await fetch(
            `${API_BASE}/api/v1/stations/${encodeURIComponent(station)}/weather`,
            { signal: controller.signal },
          );
          if (res.ok) {
            const data = (await res.json()) as StationWeatherSnapshot;
            if (!controller.signal.aborted) setWeather(data);
            return;
          }
        }
        // Public CORS-enabled fallback when backend is absent (e.g. file:// or static preview).
        const direct = await directWeatherService.getStationWeather(station);
        if (!controller.signal.aborted) setWeather(direct);
      } catch {
        if (controller.signal.aborted) return;
        try {
          const direct = await directWeatherService.getStationWeather(station);
          if (!controller.signal.aborted) setWeather(direct);
        } catch {
          if (!controller.signal.aborted) setWeather(null);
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
