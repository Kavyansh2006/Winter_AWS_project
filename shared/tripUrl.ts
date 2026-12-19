import { assess, type Trip } from "../rail.ts";

export function encodeTripToSearch(trip: Trip): string {
  const params = new URLSearchParams({
    first: trip.first,
    next: trip.next,
    date: trip.date,
    walk: String(trip.walk),
    delay: String(trip.delay),
    hold: String(trip.hold),
    mode: trip.mode,
  });
  if (trip.useDefaultTransfer) {
    params.set("default", "1");
  }
  return `?${params.toString()}`;
}

export function decodeTripFromSearch(search: string): Trip | null {
  if (!search || search === "?") return null;
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  );
  const first = params.get("first");
  const next = params.get("next");
  const date = params.get("date");
  const walkRaw = params.get("walk");
  const delayRaw = params.get("delay");
  const holdRaw = params.get("hold");
  const mode = params.get("mode");
  if (
    !first ||
    !next ||
    !date ||
    walkRaw === null ||
    delayRaw === null ||
    holdRaw === null ||
    !mode
  ) {
    return null;
  }

  if (
    !/^\d+$/.test(walkRaw) ||
    !/^\d+$/.test(delayRaw) ||
    !/^\d+$/.test(holdRaw)
  ) {
    return null;
  }

  const candidate: Trip = {
    first,
    next,
    date,
    walk: Number(walkRaw),
    delay: Number(delayRaw),
    hold: Number(holdRaw),
    mode,
    ...(params.get("default") === "1" ? { useDefaultTransfer: true } : {}),
  };

  try {
    assess(candidate);
    return candidate;
  } catch {
    return null;
  }
}

export function buildShareableTripUrl(trip: Trip): string {
  if (typeof window === "undefined") {
    return encodeTripToSearch(trip);
  }
  const url = new URL(window.location.href);
  url.search = encodeTripToSearch(trip);
  return url.toString();
}
