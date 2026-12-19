import {
  ArrowRight,
  Clock3,
  CloudFog,
  Database,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { inbound, outgoing, scenarios, time, type Trip } from "../rail.ts";
import { Scene } from "../scene.tsx";
import {
  formatIstTime,
  riskTone,
  type RecentCheck,
} from "./types.ts";

type HomeViewProps = {
  currentTrip: Trip;
  recentChecks: RecentCheck[];
  watchActive: boolean;
  onPlanJourney: () => void;
  onOpenDashboard: () => void;
  onOpenDataStatus: () => void;
  onSelectScenario: (mode: string) => void;
  onLoadRecent: (trip: Trip) => void;
};

const QUICK_SCENARIOS = [
  { mode: "On time", summary: "Baseline schedule with clear margin." },
  { mode: "Dense fog", summary: "+24 min delay causing a tight miss." },
  { mode: "Both delayed", summary: "Onward train held +30 min; recovery." },
  { mode: "Stale report", summary: "Expired data withdraws confident advice." },
  { mode: "Cancelled", summary: "Onward service cancelled; check backups." },
  { mode: "Severe delay", summary: "+150 min fog delay; no reachable train." },
];

export function HomeView({
  currentTrip,
  recentChecks,
  watchActive,
  onPlanJourney,
  onOpenDashboard,
  onOpenDataStatus,
  onSelectScenario,
  onLoadRecent,
}: HomeViewProps) {
  const first = inbound.find((x) => x.id === currentTrip.first);
  const next = outgoing.find((x) => x.id === currentTrip.next);
  const isOfflineFile = location.protocol === "file:";

  return (
    <div className="view-stack">
      <section className="hero hero--home">
        <Scene foggy={currentTrip.mode.includes("fog")} />
        <div className="hero-fade" />
        <div className="hero-content">
          <div className="hero-eyebrow">
            <CloudFog aria-hidden="true" />
            <span>Winter rail connection assistant</span>
          </div>
          <h1>Know if your connection still holds.</h1>
          <p className="hero-subtitle">
            Inspect arrival delays, platform walking time, transfer buffer and
            reachable alternatives before winter fog disrupts your journey.
          </p>
          <div className="hero-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={watchActive}
              onClick={onPlanJourney}
            >
              Plan a journey <ArrowRight aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onOpenDashboard}
            >
              Open live demo dashboard
            </button>
          </div>
        </div>
      </section>

      <div className="status-strip" role="status">
        <span className="pill pill--demo">
          <Database aria-hidden="true" />
          Demo data active
        </span>
        <span className="status-strip-text">
          All train numbers, platforms, schedules and delays are fictional
          sample data{isOfflineFile ? " (standalone offline mode)" : ""}. Not
          connected to live railway systems.
        </span>
        <button
          type="button"
          className="btn-link"
          onClick={onOpenDataStatus}
        >
          View data status
        </button>
      </div>

      <section className="home-grid" aria-label="Demo journey shortcuts">
        <article className="card">
          <div className="card-head">
            <h2>Quick sample journeys</h2>
            <span className="meta-label">No setup required</span>
          </div>
          <p className="card-lead">
            Pick a scenario to jump straight into the dashboard for{" "}
            <strong>
              {first?.from ?? currentTrip.first} →{" "}
              {next?.to ?? currentTrip.next}
            </strong>
            .
          </p>
          <div className="scenario-grid">
            {QUICK_SCENARIOS.filter((s) => scenarios.includes(s.mode)).map(
              (item) => (
                <button
                  key={item.mode}
                  type="button"
                  className="scenario-tile"
                  disabled={watchActive}
                  onClick={() => onSelectScenario(item.mode)}
                >
                  <strong>{item.mode}</strong>
                  <span>{item.summary}</span>
                </button>
              ),
            )}
          </div>
        </article>

        <article className="card">
          <div className="card-head">
            <h2>Recent checks</h2>
            <span className="meta-label">Stored on this device</span>
          </div>
          {!recentChecks.length ? (
            <div className="empty-state">
              <Clock3 aria-hidden="true" />
              <p>
                No journeys checked yet. Open the dashboard or pick a sample
                scenario to record a check.
              </p>
            </div>
          ) : (
            <ul className="recent-list">
              {recentChecks.slice(0, 5).map((item, idx) => {
                const leg1 = inbound.find((x) => x.id === item.trip.first);
                const leg2 = outgoing.find((x) => x.id === item.trip.next);
                const tone = riskTone(item.state);
                return (
                  <li key={`${item.trip.first}-${item.trip.next}-${item.checkedAt}-${idx}`}>
                    <button
                      type="button"
                      className="recent-item"
                      disabled={watchActive}
                      onClick={() => onLoadRecent(item.trip)}
                    >
                      <div className="recent-main">
                        <strong>
                          {leg1?.from ?? item.trip.first} →{" "}
                          {leg2?.to ?? item.trip.next}
                        </strong>
                        <span>
                          {item.trip.first} → {item.trip.next} ·{" "}
                          {item.trip.date} · {formatIstTime(item.checkedAt)} IST
                        </span>
                      </div>
                      <span className={`risk-chip risk-chip--${tone}`}>
                        {item.state === "Low" ? (
                          <ShieldCheck aria-hidden="true" />
                        ) : (
                          <TriangleAlert aria-hidden="true" />
                        )}
                        {item.state}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="card-foot-note">
            Sample routes cover Kanpur Central, Lucknow, New Delhi, Agra Cantt
            and Prayagraj (overnight example: F104 → F808 at{" "}
            {time(outgoing.find((x) => x.id === "F808")?.start ?? 1460)}).
          </div>
        </article>
      </section>
    </div>
  );
}
