import { offlineReplay } from "./portable.ts";
import { createRoot } from "react-dom/client";
import { useState, useEffect, useRef } from "react";
import {
  TrainFront,
  Bell,
  Bookmark,
  CircleHelp,
  Plus,
  CalendarDays,
  ArrowRight,
  X,
  Pencil,
  Footprints,
  TriangleAlert,
  ShieldCheck,
  CloudFog,
  ChevronRight,
  Play,
  Square,
  Clock3,
  RotateCcw,
} from "lucide-react";
import {
  assess,
  example,
  scenario,
  scenarios,
  inbound,
  outgoing,
  time,
  risk,
  type Trip,
  type Train,
} from "./rail.ts";
import { Scene } from "./scene";
import "./style.css";

const storage = (key: string, def: any) =>
  JSON.parse(localStorage.getItem(key) || "null") ?? def;
const stamp = (n: number) =>
  new Date(n).toLocaleTimeString("en-GB", {
    timeZone: "Asia/Kolkata",
    hour12: false,
  });
function TrainField({
  label,
  list,
  id,
  onSelect,
}: {
  label: string;
  list: Train[];
  id: string;
  onSelect: (s: string) => void;
}) {
  const [q, set] = useState("");
  const results = list.filter((x) =>
    [x.id, x.name, x.from, x.to]
      .join(" ")
      .toLowerCase()
      .includes(q.toLowerCase()),
  );
  return (
    <>
      <label>
        {label}
        <input
          placeholder="Search train number, name or station"
          value={q}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <div className="choices">
        {results.map((x) => (
          <button
            type="button"
            className={x.id === id ? "selected" : ""}
            key={x.id}
            onClick={() => {
              onSelect(x.id);
              set("");
            }}
          >
            {x.id} · {x.name}
            <small>
              {x.from} {time(x.start)} → {x.to} {time(x.end)}
            </small>
          </button>
        ))}
        {!results.length && (
          <p>
            No matching demo train. Clear the search to see available services.
          </p>
        )}
      </div>
    </>
  );
}
function App() {
  const [trip, update] = useState<Trip>(() => storage("trip", example)),
    [draft, edit] = useState(trip);
  const [modal, show] = useState(""),
    dialog = useRef<HTMLDialogElement>(null);
  const [saved, save] = useState<Trip[]>(() => storage("saved", [])),
    [history, log] = useState<string[]>(() => storage("history", []));
  const [muted, mute] = useState(() => storage("mute", true)),
    [watch, track] = useState(() => storage("watch", "") as string);
  const [error, fail] = useState(""),
    [busy, load] = useState(false),
    [observed, mark] = useState(
      () => storage("observed", Date.now()) as number,
    );
  const [now, tick] = useState(Date.now());
  const stale = now - observed > 600000;
  const result = assess(
    stale && trip.mode !== "Cancelled"
      ? { ...trip, mode: "Stale report" }
      : trip,
  );
  const {
    first,
    next,
    arrival,
    departure,
    margin,
    state,
    alternatives,
    cancel,
    scheduled,
    need,
    gap,
  } = result;
  const unknown = result.stale || cancel;
  const source = result.stale
    ? "Cached demo · stale"
    : scheduled
      ? "Demo timetable"
      : "Demo data";
  const level =
    state === "Low"
      ? "green"
      : state === "Medium"
        ? "amber"
        : unknown
          ? "grey"
          : "red";
  const title = unknown ? state : state + " risk";
  const savedIndex = saved.findIndex(
    (x) =>
      x.first === trip.first && x.next === trip.next && x.date === trip.date,
  );
  const routes = (id: string) =>
    outgoing.filter((x) => {
      const a = inbound.find((z) => z.id === id)!;
      return x.from === a.to && x.start > a.end && x.start - a.end <= 360;
    });
  useEffect(() => {
    for (const [key, v] of Object.entries({
      trip,
      saved,
      history,
      mute: muted,
      watch,
      observed,
    }))
      localStorage.setItem(key, JSON.stringify(v));
  }, [trip, saved, history, muted, watch, observed]);
  useEffect(() => {
    if (modal) dialog.current?.showModal();
    else dialog.current?.close();
  }, [modal]);
  useEffect(() => {
    const interval = setInterval(() => tick(Date.now()), 5000);
    return () => clearInterval(interval);
  }, []);
  function apply(t: Trip, at = Date.now()) {
    const r = assess(t);
    if (
      r.state !== state ||
      t.first !== trip.first ||
      t.next !== trip.next ||
      t.date !== trip.date
    ) {
      const msg =
        t.next +
        " · " +
        r.state +
        (r.cancel || r.stale ? "" : " risk, " + r.margin + " min margin");
      log((h) =>
        [stamp(at) + " IST · " + t.date + " · " + msg, ...h].slice(0, 30),
      );
      if (!muted && window.Notification?.permission === "granted") {
        try {
          new Notification("FogRoute · Simulation", { body: msg });
        } catch {
          mute(true);
        }
      }
    }
    update(t);
    mark(at);
    tick(Date.now());
    fail("");
  }
  async function api(path: string, method = "GET", body?: Trip, token = "") {
    if (location.protocol === "file:") return offlineReplay(method, body);
    const res = await fetch("/api/" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: body && JSON.stringify(body),
    });
    if (!res.ok) throw Error("Request failed");
    return res.json();
  }
  useEffect(() => {
    if (!watch) return;
    let active = true;
    async function refresh() {
      try {
        const data = await api("watch", "GET", undefined, watch);
        if (!active) return;
        if (data.at > observed) apply(data.trip, data.at);
        if (data.done) track("");
      } catch {
        if (active)
          fail(
            "Cannot refresh. Showing the last demo report. Stop replay to retry.",
          );
      }
    }
    refresh();
    const id = setInterval(refresh, 7000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [watch, observed, muted]);
  async function toggle() {
    load(true);
    fail("");
    try {
      if (watch) {
        await api("watch", "DELETE", undefined, watch);
        track("");
      } else {
        const data = await api("watch", "POST", trip);
        apply(data.trip, data.at);
        track(data.token);
      }
    } catch {
      if (watch) track("");
      fail(
        watch
          ? "Disconnected. Server replay expires automatically."
          : "Replay unavailable. Use the scenario selector instead.",
      );
    } finally {
      load(false);
    }
  }
  function open(t: Trip) {
    edit(t);
    show("Plan journey");
  }
  const date = new Date(trip.date + "T00:00Z").toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const reason = cancel
    ? "The onward train is cancelled. Check the alternatives below."
    : result.stale
      ? "Updates are over 10 minutes old. Check station announcements before changing plans."
      : margin < 0
        ? "You need " +
          need +
          " minutes to change trains, but " +
          (gap < 0
            ? "departure is " + -gap + " minutes before you arrive."
            : "only have " + gap + " minutes.")
        : "You have " +
          margin +
          " minutes to spare after walking and boarding.";
  return (
    <>
      <header>
        <nav>
          <strong>
            <i>
              <TrainFront />
            </i>
            Fog<span>Route</span>
          </strong>
          <button className="active" onClick={() => window.scrollTo(0, 0)}>
            Dashboard
          </button>
          <button onClick={() => show("Saved journeys")}>
            <Bookmark />
            Saved<span> journeys</span>
          </button>
          <div className="grow" />
          <button aria-label="Help" onClick={() => show("How it works")}>
            <CircleHelp />
          </button>
          <button aria-label="Alerts" onClick={() => show("Alerts")}>
            <Bell />
            {history.length > 0 && <b>{history.length}</b>}
          </button>
          <button
            className="primary"
            disabled={!!watch}
            onClick={() => open(example)}
          >
            <Plus />
            <span>New journey</span>
          </button>
        </nav>
      </header>
      <main>
        <section className="hero">
          <Scene />
          <div className="fade" />
          <div className="heroText">
            <div className="tag">
              <CloudFog /> WINTER RAIL ASSISTANT
            </div>
            <h1>
              {first.from} <ArrowRight /> {next.to}
            </h1>
            <div className="meta">
              <CalendarDays />
              {date} <span /> via {first.to}
            </div>
          </div>
        </section>
        <div className="controls">
          <strong>
            <i />
            Demo data
          </strong>
          <select
            aria-label="Scenario"
            disabled={!!watch}
            value={trip.mode}
            onChange={(e) => apply(scenario(trip, e.target.value))}
          >
            {scenarios.map((x) => (
              <option key={x}>{x}</option>
            ))}
            {trip.mode === "Custom" && <option>Custom</option>}
          </select>
          <button
            disabled={!!watch}
            title="Refresh sample report"
            onClick={() => apply(trip)}
          >
            <RotateCcw />
            Refresh
          </button>
          <button onClick={toggle} disabled={busy}>
            {watch ? <Square /> : <Play />}
            {busy ? "Updating…" : watch ? "Stop replay" : "Run replay"}
          </button>
          <small>
            {watch
              ? "Auto replay · about 1 step/min"
              : "Updated " +
                stamp(observed - (trip.mode === "Stale report" ? 720000 : 0)) +
                " IST"}
          </small>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="grid">
          <article className="journey">
            <div className="row">
              <h2>Journey details</h2>
              <button disabled={!!watch} onClick={() => open(trip)}>
                <Pencil />
                Edit
              </button>
              <button
                aria-label="Save journey"
                onClick={() =>
                  save(
                    savedIndex < 0
                      ? [trip, ...saved]
                      : saved.filter((_, i) => i !== savedIndex),
                  )
                }
              >
                <Bookmark fill={savedIndex >= 0 ? "currentColor" : "none"} />
                {savedIndex >= 0 ? "Saved" : ""}
              </button>
            </div>
            {[first, next].map((x, i) => (
              <div key={x.id}>
                {i === 1 && (
                  <div className="walk">
                    <Footprints />
                    Change at {first.to} <strong>{need} min</strong>
                  </div>
                )}
                <div className="leg">
                  <div className="row">
                    <i>
                      <TrainFront />
                    </i>
                    <div>
                      <strong>{x.name}</strong>
                      <small>
                        {x.id} · {source}
                      </small>
                    </div>
                    <em
                      className={
                        (i ? trip.hold : trip.delay) || (cancel && i)
                          ? "late"
                          : ""
                      }
                    >
                      {i && cancel
                        ? "Cancelled"
                        : scheduled
                          ? "Scheduled"
                          : (i ? trip.hold : trip.delay)
                            ? "+" + (i ? trip.hold : trip.delay) + " min"
                            : "On time"}
                    </em>
                  </div>
                  <div className="times">
                    <div>
                      {x.from}
                      <h3>
                        {i && cancel ? "—" : time(i ? departure : x.start)}
                      </h3>
                      {i === 1 && trip.hold > 0 && <s>{time(x.start)}</s>}
                    </div>
                    <div className="line">
                      <span>
                        {i ? "Dep." : "Arr."} PF {x.platform}
                      </span>
                    </div>
                    <div>
                      {x.to}
                      <h3>
                        {i && cancel
                          ? "—"
                          : time(i ? x.end + trip.hold : arrival)}
                      </h3>
                      {(i ? trip.hold : trip.delay) > 0 && <s>{time(x.end)}</s>}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </article>
          <article className={"analysis " + level} aria-live="polite">
            <h2>Connection risk</h2>
            <div className="notice">
              <strong>
                {state === "Low" ? <ShieldCheck /> : <TriangleAlert />}
                {title}
              </strong>
              <p>{reason}</p>
              {scheduled && <strong>Schedule only · No running report</strong>}
            </div>
            {[
              "Time between trains",
              "Platform walk",
              "Boarding allowance",
              "Remaining margin",
            ].map((x, i) => (
              <div className="metric" key={x}>
                {x}
                <strong>
                  {unknown && (i === 0 || i === 3)
                    ? "—"
                    : [gap, "− " + trip.walk, "− 3", margin][i] + " min"}
                </strong>
              </div>
            ))}
            <button
              className="primary"
              onClick={() =>
                document
                  .getElementById("other")
                  ?.scrollIntoView({ behavior: "smooth" })
              }
            >
              View alternatives <ArrowRight />
            </button>
          </article>
        </div>
        <article id="other">
          <h2>Alternative trains</h2>
          <p>
            {next.from} → {next.to} ·{" "}
            {result.stale
              ? "Unverified timetable leads only."
              : "Ranked by transfer safety, then arrival time."}
          </p>
          {!alternatives.length && (
            <p>
              No reachable later train within the six-hour demo window. Check
              with the station enquiry desk.
            </p>
          )}
          {alternatives.map((x) => (
            <div className="option" key={x.id}>
              <div>
                <strong>{x.name}</strong>
                <small>
                  {x.id} · Direct · {x.end - x.start} min
                </small>
              </div>
              <div>
                {time(x.start)} → {time(x.end)}
                <small>
                  {result.stale
                    ? "Timetable only"
                    : x.wait + " min wait · " + x.spare + " min spare"}
                </small>
              </div>
              <span>
                {result.stale ? "Unverified" : risk(x.spare) + " risk"}
              </span>
              <button
                disabled={!!watch}
                onClick={() =>
                  open({ ...trip, next: x.id, hold: 0, mode: "Custom" })
                }
              >
                Review
                <ChevronRight />
              </button>
            </div>
          ))}
        </article>
        <footer>
          Simulated services · All times IST · +1 means next day. Verify
          schedules, tickets and availability with{" "}
          <a href="https://enquiry.indianrail.gov.in/">Indian Railways</a>.
        </footer>
      </main>
      <dialog ref={dialog} onCancel={() => show("")}>
        <div className="row">
          <h2>{modal}</h2>
          <button aria-label="Close" onClick={() => show("")}>
            <X />
          </button>
        </div>
        {modal === "Plan journey" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              apply(draft);
              show("");
            }}
          >
            <label>
              Travel date (IST)
              <input
                type="date"
                required
                value={draft.date}
                onChange={(e) => edit({ ...draft, date: e.target.value })}
              />
            </label>
            <TrainField
              label="First train"
              list={inbound}
              id={draft.first}
              onSelect={(first) =>
                edit({ ...draft, first, next: routes(first)[0].id })
              }
            />
            <TrainField
              label={
                "Connecting train at " +
                inbound.find((x) => x.id === draft.first)?.to
              }
              list={routes(draft.first)}
              id={draft.next}
              onSelect={(next) => edit({ ...draft, next })}
            />
            <div className="fields">
              {(["walk", "delay", "hold"] as const).map((key, i) => (
                <label key={key}>
                  {["Walk", "First delay", "Next delay"][i]} (min)
                  <input
                    type="number"
                    required
                    min={i ? 0 : 1}
                    max={i ? 240 : 60}
                    defaultValue={draft[key]}
                    placeholder="0"
                    onChange={(e) =>
                      edit({
                        ...draft,
                        [key]: +e.target.value,
                        mode: i ? "Custom" : draft.mode,
                      })
                    }
                  />
                </label>
              ))}
            </div>
            <p>Demo times only. We add 3 minutes for boarding.</p>
            <button className="primary">
              Check connection <ArrowRight />
            </button>
          </form>
        )}
        {modal === "Saved journeys" && (
          <>
            <p>
              Saved on this device. Select a trip to refresh its demo report.
            </p>
            {!saved.length &&
              "Use the bookmark in Journey details to save a trip."}
            {saved.map((x, i) => (
              <div className="row" key={i}>
                <button
                  disabled={!!watch}
                  onClick={() => {
                    apply(x);
                    show("");
                  }}
                >
                  {x.first} → {x.next} · {x.date}
                </button>
                <button
                  aria-label="Remove"
                  onClick={() => save(saved.filter((_, n) => n !== i))}
                >
                  <X />
                </button>
              </div>
            ))}
          </>
        )}
        {modal === "Alerts" && (
          <>
            <p>
              Risk changes appear here. Browser alerts work while the dashboard
              is open.
            </p>
            <button
              className="primary"
              onClick={async () => {
                if (!window.Notification) {
                  fail("Browser alerts unavailable");
                  show("");
                  return;
                }
                if (muted || Notification.permission !== "granted") {
                  const granted = await Notification.requestPermission();
                  mute(granted !== "granted");
                  if (granted !== "granted") {
                    fail(
                      "Browser notifications blocked. In-app history remains on.",
                    );
                    show("");
                  }
                } else mute(true);
              }}
            >
              {muted || window.Notification?.permission !== "granted"
                ? "Enable browser alerts"
                : "Mute browser alerts"}
            </button>
            {history.map((x, i) => (
              <p key={i}>{x}</p>
            ))}
            {!history.length && (
              <p>No changes yet. Start a replay to simulate fog.</p>
            )}
          </>
        )}
        {modal === "How it works" && (
          <>
            <p>
              Choose Edit to select trains or adjust walking time. Run replay
              cycles through delays, a reporting gap and recovery over six
              minutes. Stop replay to edit.
            </p>
            <p>
              We deduct walking time and 3 minutes for boarding. Under 10
              minutes remaining is high risk, 10–29 medium, and 30 or more low.
              These are demo assumptions.
            </p>
            <p>
              Reports expire after 10 minutes. All trains, platform numbers and
              delays are fictional. This app cannot book or change tickets.
            </p>
          </>
        )}
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
