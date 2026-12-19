import {
  AlertTriangle,
  CheckCircle2,
  Database,
  ExternalLink,
  Info,
  ShieldAlert,
} from "lucide-react";
import { formatIstTime } from "./types.ts";

type DataStatusViewProps = {
  observed: number;
  isStale: boolean;
  mode: string;
  watchActive: boolean;
};

export function DataStatusView({
  observed,
  isStale,
  mode,
  watchActive,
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
            connections. It never fabricates live railway feeds, guarantees
            connections, or replaces official announcements.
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
              <dd>Fictional demo timetable (in-repo sample)</dd>
            </div>
            <div>
              <dt>Runtime mode</dt>
              <dd>
                {isOfflineFile
                  ? "Standalone offline HTML (local replay clock)"
                  : "Local/web client with demo replay endpoint"}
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
              <dd>10 minutes (withdraws confident risk claims)</dd>
            </div>
          </dl>
        </article>

        <article className="card">
          <div className="card-head">
            <h2>Risk rules &amp; transparency</h2>
            <span className="pill pill--info">Rule-based (not AI)</span>
          </div>
          <p className="card-lead">
            The current baseline calculates{" "}
            <strong>
              margin = onward departure − incoming arrival − (walk time + 3 min
              boarding)
            </strong>
            .
          </p>
          <ul className="plain-list">
            <li>
              <strong>High risk:</strong> remaining margin under 10 minutes
            </li>
            <li>
              <strong>Medium risk:</strong> 10–29 minutes remaining
            </li>
            <li>
              <strong>Low risk:</strong> 30 or more minutes remaining
            </li>
            <li>
              <strong>Uncertain / Cancelled:</strong> stale reports (&gt;10 min)
              or cancelled onward trains suspend confident recommendations
            </li>
            <li>
              <strong>Alternatives window:</strong> later direct trains within 6
              hours with at least 5 spare minutes, ranked by safety band then
              arrival time
            </li>
          </ul>
          <p className="inline-note">
            These thresholds are MVP demo heuristics, not official railway
            rules. A planned Phase 2 update aligns them with the PRD §5
            configurable transfer-buffer specification.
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
              <li>Email alert subscriptions &amp; deduplication (Phase 5)</li>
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
