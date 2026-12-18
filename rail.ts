export type Train = {
  id: string;
  name: string;
  from: string;
  to: string;
  start: number;
  end: number;
  platform: number;
};
function train(
  id: string,
  name: string,
  from: string,
  to: string,
  start: number,
  end: number,
  platform: number,
): Train {
  return { id, name, from, to, start, end, platform };
}
const k = "Kanpur Central",
  l = "Lucknow",
  d = "New Delhi",
  a = "Agra Cantt",
  p = "Prayagraj";
export const inbound = [
  train("F101", "Sangam Express", p, k, 940, 1080, 2),
  train("F102", "Yamuna Mail", d, k, 740, 1060, 5),
  train("F103", "Taj Intercity", d, a, 830, 975, 1),
  train("F104", "Midnight Express", p, k, 1305, 1435, 4),
];
export const outgoing = [
  train("F202", "Awadh Express", k, l, 1115, 1195, 7),
  train("F303", "Gomti Local", k, l, 1120, 1230, 4),
  train("F404", "Lucknow Intercity", k, l, 1145, 1220, 6),
  train("F505", "Ganga Mail", k, l, 1170, 1265, 8),
  train("F606", "Braj Express", a, k, 1010, 1180, 3),
  train("F707", "Doab Mail", a, k, 1065, 1260, 5),
  train("F808", "Night Link", k, l, 1460, 1565, 5),
  train("F909", "Dawn Passenger", k, l, 1525, 1640, 1),
];
export const scenarios = [
  "On time",
  "Light fog",
  "Dense fog",
  "Both delayed",
  "Stale report",
  "Schedule only",
  "Cancelled",
  "Severe delay",
];
export type Trip = {
  first: string;
  next: string;
  date: string;
  walk: number;
  delay: number;
  hold: number;
  mode: string;
};
export function today() {
  return new Date(Date.now() + 19800000).toISOString().slice(0, 10);
}
export const example: Trip = {
  first: "F101",
  next: "F202",
  date: today(),
  walk: 12,
  delay: 24,
  hold: 0,
  mode: "Dense fog",
};
export function scenario(t: Trip, mode: string) {
  const i = scenarios.indexOf(mode);
  return {
    ...t,
    mode,
    delay: [0, 8, 24, 24, 24, 0, 12, 150][i],
    hold: i === 3 ? 30 : 0,
  };
}
export function time(n: number) {
  return (
    [Math.floor(n / 60) % 24, n % 60]
      .map((x) => String(x).padStart(2, "0"))
      .join(":") + (n >= 1440 ? " +1" : "")
  );
}
export function risk(n: number, limits = { high: 10, low: 30 }) {
  return n < limits.high ? "High" : n < limits.low ? "Medium" : "Low";
}
export function assess(t: Trip) {
  const first = inbound.find((x) => x.id === t.first),
    next = outgoing.find((x) => x.id === t.next);
  if (
    !first ||
    !next ||
    first.to !== next.from ||
    next.start <= first.end ||
    next.start - first.end > 360
  )
    throw Error("Select a matching connection within six hours.");
  if (
    !/^\d{4}-\d\d-\d\d$/.test(t.date) ||
    !Number.isFinite(Date.parse(t.date)) ||
    new Date(t.date).toISOString().slice(0, 10) !== t.date
  )
    throw Error("Choose a valid travel date.");
  if (
    ![t.walk, t.delay, t.hold].every(
      (x) => Number.isInteger(x) && x >= 0 && x <= 240,
    ) ||
    t.walk < 1 ||
    t.walk > 60 ||
    ![...scenarios, "Custom"].includes(t.mode)
  )
    throw Error("Allow 1–60 minutes to walk and 0–240 minutes of delay.");
  const stale = t.mode === "Stale report",
    cancel = t.mode === "Cancelled",
    scheduled = t.mode === "Schedule only";
  const arrival = first.end + (scheduled ? 0 : t.delay),
    departure = next.start + (scheduled ? 0 : t.hold);
  const need = t.walk + 3,
    gap = departure - arrival,
    margin = gap - need;
  const state = cancel ? "Cancelled" : stale ? "Uncertain" : risk(margin);
  const alternatives = outgoing
    .filter(
      (x) =>
        x.from === next.from &&
        x.to === next.to &&
        x.id !== next.id &&
        x.start > next.start &&
        x.start - first.end <= 360,
    )
    .map((x) => ({
      ...x,
      wait: x.start - arrival,
      spare: x.start - arrival - need,
    }))
    .filter((x) => x.spare >= 5)
    .sort(
      (x, y) =>
        Number(y.spare >= 30) - Number(x.spare >= 30) ||
        Number(y.spare >= 10) - Number(x.spare >= 10) ||
        x.end - y.end ||
        x.wait - y.wait,
    );
  return {
    first,
    next,
    arrival,
    departure,
    need,
    gap,
    margin,
    state,
    stale,
    cancel,
    scheduled,
    alternatives,
  };
}

export const stages = [
  "On time",
  "Light fog",
  "Dense fog",
  "Stale report",
  "Both delayed",
  "On time",
  "On time",
];
