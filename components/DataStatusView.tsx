import {
  AlertTriangle,
  CheckCircle2,
  Database,
  ExternalLink,
  Info,
  ShieldAlert,
} from "lucide-react";
import { formatIstTime } from "./types.ts";
import type { ApiConnectionMode, HealthResponse } from "../hooks/useJourneyApi.ts";

type DataStatusViewProps = {
  observed: number;
  isStale: boolean;
  mode: string;
  watchActive: boolean;
  apiMode: ApiConnectionMode;
  health: HealthResponse | null;
};

export function DataStatusView({
  observed,
  isStale,
  mode,
  watchActive,
  apiMode,
  health,
}: DataStatusViewProps) {
  const isOfflineFile = location.protocol === "file:";

  return (
    <div className="view-stack">
      <section className="page-intro">
        <div>
          <span className="pill pill--demo">
            <Database aria-hidden="true" />
            Demo provider active
          </span>
          <h1>Data status &amp; about FogRoute</h1>
          <p>
            FogRoute is a decision-support assistant for two-leg winter rail
            connections. It never fabricates live railway feeds, guarantees connections,
            or replaces official announcements.
          </p>
        </div>
      </section>

      <div className="dashboard-grid">
        <article className="card">
          <div className="card-head">
            <h2>Current source status</h2>
            <span
              className={`risk-chip ${
                isStale ? "risk-chip--grey" : "risk-chip--amber"
              }`}
            >
              {isStale ? (
                <AlertTriangle aria-hidden="true" />
              ) : (
                <Info aria-hidden="true" />
              )}
              {isStale ? "Stale sample" : "Demo data"}
            </span>
          </div>
          <dl className="status-dl">
            <div>
              <dt>Active provider</dt>
              <dd>
                {health?.providerLabel ?? "Fictional demo timetable (in-repo sample)"}
              </dd>
            </div>
            <div>
              <dt>Backend API</dt>
              <dd>
                {apiMode === "connected" && health
                  ? `Connected · v${health.version} (/api/v1/*)`
                  : apiMode === "fallback"
                    ? "Unavailable — using local fallback"
                    : apiMode === "offline"
                      ? "Offline standalone build (file://)"
                      : "Connecting…"}
              </dd>
            </div>
            <div>
              <dt>Runtime mode</dt>
              <dd>
                {isOfflineFile
                  ? "Standalone offline HTML (local replay clock)"
                  : "Web app wired to /api/v1/* demo provider adapter"}
              </dd>
            </div>
            <div>
              <dt>Selected scenario</dt>
              <dd>{mode}</dd>
            </div>
            <div>
              <dt>Last report update</dt>
              <dd>{formatIstTime(observed)} IST</dd>
            </div>
            <div>
              <dt>Replay status</dt>
              <dd>{watchActive ? "Running (auto-advancing)" : "Stopped"}</dd>
            </div>
            <div>
              <dt>Staleness cutoff</dt>
              <dd>
                {(health?.staleAfterSeconds ?? 600) / 60} minutes (withdraws confident
                risk claims)
              </dd>
            </div>
          </dl>
        </article>

        <article className="card">
          <div className="card-head">
            <h2>Risk rules &amp; transparency</h2>
            <span className="pill pill--info">Rule-based (not AI)</span>
          </div>
          <p className="card-lead">
            The PRD §5 rule-based baseline calculates{" "}
            <strong>
              buffer = onward departure − estimated arrival − required transfer buffer
            </strong>
            . If station transfer time is unknown, a disclosed default of{" "}
            <strong>15 minutes</strong> is used.
          </p>
          <ul className="plain-list">
            <li>
              <strong>High risk:</strong> buffer &le; 0 minutes (or incoming train
              arrives after connecting departure)
            </li>
            <li>
              <strong>Medium risk:</strong> buffer greater than 0 and under 20 minutes
              (1–19 min)
            </li>
            <li>
              <strong>Low risk:</strong> buffer of 20 minutes or more
            </li>
            <li>
              <strong>Insufficient data / Uncertain / Cancelled:</strong> missing
              essential timing, stale reports, or cancelled onward trains withdraw
              confident recommendations
            </li>
            <li>
              <strong>Alternatives window:</strong> later direct trains within 6 hours
              with at least 5 spare minutes, ranked by safety band then earliest arrival
            </li>
          </ul>
          <p className="inline-note">
            These thresholds are MVP rule-based heuristics (not official railway rules
            and not AI prediction). Always check the actual buffer and inputs.
          </p>
        </article>
      </div>

      <article className="card">
        <div className="card-head">
          <h2>What is live, simulated, or unsupported</h2>
        </div>
        <div className="capability-grid">
          <div className="capability-item">
            <h3>
              <CheckCircle2 aria-hidden="true" />
              Working locally
            </h3>
            <ul>
              <li>Two-leg connection validation &amp; risk breakdown</li>
              <li>Ranked alternative suggestions &amp; honest empty state</li>
              <li>Scenario switching, replay watch &amp; staleness checks</li>
              <li>Device-local saved journeys &amp; risk-change history</li>
              <li>
                Alert subscriptions, deduplication &amp; unsubscribe (local
                MockNotifier)
              </li>
            </ul>
          </div>
          <div className="capability-item">
            <h3>
              <Info aria-hidden="true" />
              Simulated / planned
            </h3>
            <ul>
              <li>All trains, stations, platforms &amp; fog delays are fictional</li>
              <li>Live railway API adapter pending verified provider access</li>
              <li>External email delivery (SES/SNS verification required)</li>
              <li>Deployable AWS SAM stack (Phase 6, approval-gated)</li>
            </ul>
          </div>
          <div className="capability-item">
            <h3>
              <ShieldAlert aria-hidden="true" />
              Not supported
            </h3>
            <ul>
              <li>Ticket booking, payments or PNR management</li>
              <li>Guaranteed connections or official platform orders</li>
              <li>Cloud-synced accounts or live real-time train tracking</li>
              <li>Trained AI delay prediction models</li>
            </ul>
          </div>
        </div>
        <p className="card-foot-note">
          Always verify schedules, platforms and ticket rules directly with{" "}
          <a
            href="https://enquiry.indianrail.gov.in/"
            target="_blank"
            rel="noopener noreferrer"
          >
            Indian Railways enquiry <ExternalLink aria-hidden="true" />
          </a>
          .
        </p>
      </article>
    </div>
  );
}
