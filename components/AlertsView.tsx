import { useState, type FormEvent } from "react";
import {
  Bell,
  BellOff,
  BellRing,
  Info,
  Mail,
  Trash2,
} from "lucide-react";
import { inbound, outgoing, type Trip } from "../rail.ts";

type AlertsViewProps = {
  trip: Trip;
  history: string[];
  muted: boolean;
  onToggleBrowserAlerts: () => Promise<void>;
  onClearHistory: () => void;
};

export function AlertsView({
  trip,
  history,
  muted,
  onToggleBrowserAlerts,
  onClearHistory,
}: AlertsViewProps) {
  const [email, setEmail] = useState("");
  const [threshold, setThreshold] = useState("High");
  const [previewNote, setPreviewNote] = useState("");

  const first = inbound.find((x) => x.id === trip.first);
  const next = outgoing.find((x) => x.id === trip.next);
  const notificationsSupported =
    typeof window !== "undefined" && "Notification" in window;
  const permission = notificationsSupported
    ? window.Notification.permission
    : "unsupported";
  const browserEnabled = !muted && permission === "granted";

  function handlePreviewSubmit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setPreviewNote("Enter a valid email address to validate this preview.");
      return;
    }
    setPreviewNote(
      "Preview only: email subscriptions and deduplicated delivery will be connected in Phase 5. No email was stored or sent.",
    );
  }

  return (
    <div className="view-stack">
      <section className="page-intro">
        <div>
          <span className="pill pill--demo">
            <Bell aria-hidden="true" />
            Device alerts active · Email backend pending
          </span>
          <h1>Alerts &amp; notification history</h1>
          <p>
            Track risk-band transitions during a replay, opt in to browser
            notifications while this tab stays open, and review the upcoming
            email alert flow.
          </p>
        </div>
      </section>

      <div className="dashboard-grid">
        <article className="card">
          <div className="card-head">
            <h2>Browser notifications</h2>
            <span
              className={`risk-chip ${
                browserEnabled ? "risk-chip--green" : "risk-chip--grey"
              }`}
            >
              {browserEnabled ? (
                <BellRing aria-hidden="true" />
              ) : (
                <BellOff aria-hidden="true" />
              )}
              {browserEnabled ? "Enabled" : "Off"}
            </span>
          </div>
          <p className="card-lead">
            Browser notifications fire locally when a journey changes risk
            level while FogRoute is open. Current permission:{" "}
            <strong>{permission}</strong>.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void onToggleBrowserAlerts()}
          >
            {browserEnabled ? "Mute browser alerts" : "Enable browser alerts"}
          </button>

          <hr className="divider" />

          <div className="card-head">
            <h2>Email alerts (Phase 5 preview)</h2>
            <span className="pill pill--info">
              <Info aria-hidden="true" />
              Not yet connected
            </span>
          </div>
          <p className="card-lead">
            Selected journey:{" "}
            <strong>
              {first?.from ?? trip.first} → {next?.to ?? trip.next} ({trip.first}{" "}
              → {trip.next}, {trip.date})
            </strong>
            . Email storage, duplicate suppression, unsubscribe links and
            SES/SNS delivery are scheduled for Phase 5.
          </p>
          <form className="form-stack" onSubmit={handlePreviewSubmit} noValidate>
            <label className="field-label" htmlFor="alert-email-preview">
              Email address
              <input
                id="alert-email-preview"
                className="field-input"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setPreviewNote("");
                }}
              />
            </label>
            <label className="field-label" htmlFor="alert-threshold-preview">
              Alert threshold
              <select
                id="alert-threshold-preview"
                className="field-select"
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
              >
                <option value="High">High risk only</option>
                <option value="Medium">Medium or High risk</option>
              </select>
            </label>
            <button type="submit" className="btn btn-secondary">
              <Mail aria-hidden="true" />
              Validate preview (no email sent)
            </button>
            {previewNote && (
              <p className="inline-note" role="status">
                {previewNote}
              </p>
            )}
          </form>
        </article>

        <article className="card">
          <div className="card-head">
            <h2>Risk-change history</h2>
            {history.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={onClearHistory}
              >
                <Trash2 aria-hidden="true" />
                Clear
              </button>
            )}
          </div>
          <p className="card-lead">
            Saved locally on this device (latest 30 changes). Cloud-synced
            history is not implemented in this version.
          </p>
          {!history.length ? (
            <div className="empty-state">
              <Bell aria-hidden="true" />
              <p>
                No risk changes recorded yet. Switch scenarios or run a replay
                on the Dashboard to generate updates.
              </p>
            </div>
          ) : (
            <ul className="history-list">
              {history.map((entry, idx) => (
                <li key={`${idx}-${entry}`}>{entry}</li>
              ))}
            </ul>
          )}
        </article>
      </div>
    </div>
  );
}
