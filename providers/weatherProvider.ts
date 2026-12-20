export type StationCoords = {
  station: string;
  latitude: number;
  longitude: number;
};

export const DEMO_STATIONS: StationCoords[] = [
  { station: "Kanpur Central", latitude: 26.454, longitude: 80.351 },
  { station: "Lucknow", latitude: 26.832, longitude: 80.919 },
  { station: "New Delhi", latitude: 28.642, longitude: 77.22 },
  { station: "Agra Cantt", latitude: 27.158, longitude: 77.99 },
  { station: "Prayagraj", latitude: 25.445, longitude: 81.83 },
];

export type FogSeverity = "Clear" | "Light mist" | "Fog" | "Dense fog" | "Unknown";

export type StationWeatherSnapshot = {
  station: string;
  available: boolean;
  temperatureC: number | null;
  humidityPercent: number | null;
  visibilityMeters: number | null;
  weatherCode: number | null;
  fogSeverity: FogSeverity;
  conditionLabel: string;
  source: string;
  observedAt: string;
  isLive: boolean;
};

type CachedEntry = {
  expiresAt: number;
  snapshot: StationWeatherSnapshot;
};

const CACHE_TTL_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 6000;

export function classifyFogSeverity(
  visibilityMeters: number | null,
  weatherCode: number | null,
): FogSeverity {
  if (visibilityMeters !== null && Number.isFinite(visibilityMeters)) {
    if (visibilityMeters < 200) return "Dense fog";
    if (visibilityMeters < 1000) return "Fog";
    if (visibilityMeters < 4000) return "Light mist";
    if (weatherCode === 45 || weatherCode === 48) return "Fog";
    return "Clear";
  }
  if (weatherCode === 48) return "Dense fog";
  if (weatherCode === 45) return "Fog";
  return "Unknown";
}

export function describeWeatherCode(code: number | null): string {
  if (code === null) return "Unavailable";
  if (code === 0) return "Clear sky";
  if (code >= 1 && code <= 3) return "Partly cloudy";
  if (code === 45) return "Fog";
  if (code === 48) return "Freezing fog";
  if (code >= 51 && code <= 57) return "Drizzle";
  if (code >= 61 && code <= 67) return "Rain";
  if (code >= 71 && code <= 77) return "Snow";
  if (code >= 80 && code <= 82) return "Rain showers";
  if (code >= 95) return "Thunderstorm";
  return "Observed conditions";
}

export function findStationCoords(stationName: string): StationCoords | null {
  const target = stationName.trim().toLowerCase();
  return (
    DEMO_STATIONS.find((s) => s.station.toLowerCase() === target) ?? null
  );
}

export type WeatherServiceOptions = {
  fetchImpl?: typeof fetch;
  nowMs?: () => number;
  cacheTtlMs?: number;
};

export function createWeatherService(options: WeatherServiceOptions = {}) {
  const fetchFn = options.fetchImpl ?? fetch;
  const nowFn = options.nowMs ?? Date.now;
  const cacheTtlMs = options.cacheTtlMs ?? CACHE_TTL_MS;
  const cache = new Map<string, CachedEntry>();

  return {
    async getStationWeather(stationName: string): Promise<StationWeatherSnapshot | null> {
      const coords = findStationCoords(stationName);
      if (!coords) return null;

      const key = coords.station.toLowerCase();
      const now = nowFn();
      const cached = cache.get(key);
      if (cached && cached.expiresAt > now) {
        return cached.snapshot;
      }

      const url =
        `https://api.open-meteo.com/v1/forecast` +
        `?latitude=${coords.latitude}&longitude=${coords.longitude}` +
        `&current=temperature_2m,relative_humidity_2m,weather_code,visibility` +
        `&timezone=Asia%2FKolkata`;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

      try {
        const res = await fetchFn(url, { signal: controller.signal });
        if (!res.ok) {
          throw new Error(`Open-Meteo HTTP ${res.status}`);
        }
        const raw = (await res.json()) as {
          current?: {
            time?: unknown;
            temperature_2m?: unknown;
            relative_humidity_2m?: unknown;
            weather_code?: unknown;
            visibility?: unknown;
          };
        };
        const current = raw?.current;
        if (!current || typeof current !== "object") {
          throw new Error("Malformed Open-Meteo payload");
        }

        const temperatureC =
          typeof current.temperature_2m === "number" &&
          Number.isFinite(current.temperature_2m)
            ? current.temperature_2m
            : null;
        const humidityPercent =
          typeof current.relative_humidity_2m === "number" &&
          Number.isFinite(current.relative_humidity_2m)
            ? current.relative_humidity_2m
            : null;
        const visibilityMeters =
          typeof current.visibility === "number" &&
          Number.isFinite(current.visibility)
            ? Math.round(current.visibility)
            : null;
        const weatherCode =
          typeof current.weather_code === "number" &&
          Number.isFinite(current.weather_code)
            ? current.weather_code
            : null;

        const snapshot: StationWeatherSnapshot = {
          station: coords.station,
          available: true,
          temperatureC,
          humidityPercent,
          visibilityMeters,
          weatherCode,
          fogSeverity: classifyFogSeverity(visibilityMeters, weatherCode),
          conditionLabel: describeWeatherCode(weatherCode),
          source: "open-meteo",
          observedAt:
            typeof current.time === "string" && current.time
              ? current.time
              : new Date(now).toISOString(),
          isLive: true,
        };
        cache.set(key, { expiresAt: now + cacheTtlMs, snapshot });
        return snapshot;
      } catch {
        // Honest unavailable response — never fabricate live visibility.
        return {
          station: coords.station,
          available: false,
          temperatureC: null,
          humidityPercent: null,
          visibilityMeters: null,
          weatherCode: null,
          fogSeverity: "Unknown",
          conditionLabel: "Weather unavailable",
          source: "open-meteo-unavailable",
          observedAt: new Date(now).toISOString(),
          isLive: false,
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
