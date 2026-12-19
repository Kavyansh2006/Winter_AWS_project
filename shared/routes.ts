import { inbound, outgoing, type Train } from "../rail.ts";

export type ConnectingPair = {
  first: Train;
  next: Train;
};

export function findMatchingOnward(firstTrain: Train): Train[] {
  return outgoing.filter(
    (x) =>
      x.from === firstTrain.to &&
      x.start > firstTrain.end &&
      x.start - firstTrain.end <= 360,
  );
}

export function getAvailableOrigins(): string[] {
  const seen = new Set<string>();
  for (const leg1 of inbound) {
    if (findMatchingOnward(leg1).length > 0) {
      seen.add(leg1.from);
    }
  }
  return [...seen];
}

export function getDestinationsForOrigin(origin: string): string[] {
  const seen = new Set<string>();
  for (const leg1 of inbound) {
    if (leg1.from !== origin) continue;
    for (const leg2 of findMatchingOnward(leg1)) {
      seen.add(leg2.to);
    }
  }
  return [...seen];
}

export function findConnectingPairs(
  origin?: string,
  destination?: string,
): ConnectingPair[] {
  const pairs: ConnectingPair[] = [];
  for (const first of inbound) {
    if (origin && first.from !== origin) continue;
    for (const next of findMatchingOnward(first)) {
      if (destination && next.to !== destination) continue;
      pairs.push({ first, next });
    }
  }
  return pairs;
}

export function formatMinutesDelta(minutes: number): string {
  if (minutes === 0) return "Same time";
  const abs = Math.abs(minutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  const formatted = h > 0 ? (m > 0 ? `${h}h ${m}m` : `${h}h`) : `${m} min`;
  return minutes > 0 ? `+${formatted} later` : `${formatted} earlier`;
}
