import { useState, type FormEvent } from "react";
import {
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  Info,
  Mail,
  Trash2,
  X,
} from "lucide-react";
import { inbound, outgoing, type Trip } from "../rail.ts";

export type LocalSubscriptionRef = {
  subscriptionId: string;
  journeyKey: string;
  maskedEmail: string;
  threshold: "HIGH" | "MEDIUM";
  createdAt: string;
  unsubscribeToken: string;
  deliveryMode: string;
};

const API_BASE =
  (typeof import.meta !== "undefined" &&
    (
      import.meta as { env?: Record<string, string | undefined> }
    ).env?.VITE_API_BASE_URL?.replace(/\/+$/, "")) ||
  "";

type AlertsViewProps = {
  alertStatus: Record<string, string>;
  trip: Trip;
  history: string[];
  muted: boolean;
  subscriptions: LocalSubscriptionRef[];
  onAddSubscription: (sub: LocalSubscriptionRef) => void;
  onRemoveSubscription: (subscriptionId: string) => void;
  onToggleBrowserAlerts: () => Promise<void>;
  onClearHistory: () => void;
};

export function AlertsView({
  alertStatus,
  trip,
  history,
  muted,
  subscriptions,
  onAddSubscription,
  onRemoveSubscription,
  onToggleBrowserAlerts,
  onClearHistory,
}: AlertsViewProps) {
  const [email, setEmail] = useState("");
  const [threshold, setThreshold] = useState<"HIGH" | "MEDIUM">("HIGH");
  const [submitting, setSubmitting] = useState(false);
  const [unsubscribingId, setUnsubscribingId] = useState("");
  const [formMessage, setFormMessage] = useState("");
  const [formError, setFormError] = useState("");

  const isFileMode = typeof location !== "undefined" && location.protocol === "file:";
  const first = inbound.find((x) => x.id === trip.first);
  const next = outgoing.find((x) => x.id === trip.next);
  const notificationsSupported =
    typeof window !== "undefined" && "Notification" in window;
  const permission = notificationsSupported
    ? window.Notification.permission
    : "unsupported";
  const browserEnabled = !muted && permission === "granted";

  async function handleSubscribe(e: FormEvent) {
    e.preventDefault();
    setFormMessage("");
    setFormError("");
    if (isFileMode) {
      setFormError(
        "Email alert subscriptions require the backend API. Run the app via npm run dev or deploy the API.",
      );
      return;
    }
    if (subscriptions.length >= 20) {
      setFormError("Remove a subscription before adding another.");
      return;
    }
    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setFormError("Enter a valid email address to subscribe.");
      return;
    }
    if (
      subscriptions.some(
        (s) =>
          s.journeyKey === [trip.first, trip.next, trip.date].join("-") &&
          s.threshold === threshold,
      )
    ) {
      setFormError(
        "This journey already has that threshold on this device. Unsubscribe before replacing it.",
      );
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/api/v1/alerts/subscriptions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: cleanEmail,
          journey: trip,
          threshold,
        }),
      });
      const payload = (await res.json()) as {
        error?: string;
        subscriptionId?: string;
        journeyKey?: string;
        maskedEmail?: string;
        threshold?: "HIGH" | "MEDIUM";
        createdAt?: string;
        unsubscribeToken?: string;
        deliveryMode?: string;
        note?: string;
      };
      if (!res.ok || !payload.subscriptionId || !payload.unsubscribeToken) {
        setFormError(payload.error || `Unable to subscribe (HTTP ${res.status}).`);
        return;
      }
      onAddSubscription({
        subscriptionId: payload.subscriptionId,
        journeyKey: payload.journeyKey || `${trip.first}-${trip.next}-${trip.date}`,
        maskedEmail: payload.maskedEmail || "***",
        threshold: payload.threshold || threshold,
        createdAt: payload.createdAt || new Date().toISOString(),
        unsubscribeToken: payload.unsubscribeToken,
        deliveryMode: payload.deliveryMode || "mock",
      });
      setEmail("");
      setFormMessage(
        payload.note || "Alert subscription saved with duplicate suppression.",
      );
    } catch {
      setFormError(
        "Could not reach the backend API. Confirm the server is running and retry.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUnsubscribe(sub: LocalSubscriptionRef) {
    setFormMessage("");
    setFormError("");
    setUnsubscribingId(sub.subscriptionId);
    try {
      const res = await fetch(
        `${API_BASE}/api/v1/alerts/subscriptions/${encodeURIComponent(sub.subscriptionId)}`,
        {
          method: "DELETE",
          signal: AbortSignal.timeout(8000),
          headers: { Authorization: "Bearer " + sub.unsubscribeToken },
        },
      );
      if (res.ok || res.status === 404) {
        onRemoveSubscription(sub.subscriptionId);
        setFormMessage(
          res.status === 404
            ? "Subscription was already cleared or expired on the server."
            : `Unsubscribed from ${sub.journeyKey}.`,
        );
        return;
      }
      setFormError(`Could not unsubscribe (HTTP ${res.status}).`);
    } catch {
      setFormError("Network error while unsubscribing. Please try again.");
    } finally {
      setUnsubscribingId("");
    }
  }

  return (
    <div className="view-stack">
      <section className="page-intro">
        <div>
          <span className="pill pill--demo">
            <Bell aria-hidden="true" />
            {isFileMode
              ? "Offline · Browser alerts only"
              : "Demo alerts · No passenger email delivery"}
          </span>
          <h1>Alerts &amp; notification history</h1>
          <p>
            Subscribe to risk-threshold alerts for the selected journey, manage active
            subscriptions with one-click unsubscribe, or enable browser notifications
            while this tab stays open.
          </p>
        </div>
      </section>

      <div className="dashboard-grid">
        <article className="card">
          <div className="card-head">
            <h2>Email alert subscription</h2>
            <span className="pill pill--info">
              <Info aria-hidden="true" />
              Duplicate suppression on
            </span>
          </div>
          <p className="card-lead">
            Selected journey:{" "}
            <strong>
              {first?.from ?? trip.first} → {next?.to ?? trip.next} ({trip.first} →{" "}
              {trip.next}, {trip.date})
            </strong>
            . For this simulation, use a test address such as passenger@example.test.
            Local alerts are checked when the selected trip changes while this tab is
            open. No email is sent.
          </p>
          <form
            className="form-stack"
            onSubmit={(e) => void handleSubscribe(e)}
            noValidate
          >
            <label className="field-label" htmlFor="alert-email-input">
              Email address
              <input
                id="alert-email-input"
                className="field-input"
                type="email"
                placeholder="passenger@example.test"
                disabled={submitting || isFileMode}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setFormError("");
                  setFormMessage("");
                }}
              />
            </label>
            <label className="field-label" htmlFor="alert-threshold-select">
              Alert threshold
              <select
                id="alert-threshold-select"
                className="field-select"
                disabled={submitting || isFileMode}
                value={threshold}
                onChange={(e) =>
                  setThreshold(e.target.value === "MEDIUM" ? "MEDIUM" : "HIGH")
                }
              >
                <option value="HIGH">High risk only (buffer ≤ 0 min)</option>
                <option value="MEDIUM">Medium or High risk (buffer &lt; 20 min)</option>
              </select>
            </label>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting || isFileMode}
            >
              <Mail aria-hidden="true" />
              {submitting ? "Subscribing…" : "Subscribe to alerts"}
            </button>
            {formError && (
              <p className="alert-banner" role="alert">
                <span>{formError}</span>
              </p>
            )}
            {formMessage && (
              <p className="inline-note" role="status">
                {formMessage}
              </p>
            )}
          </form>

          {subscriptions.length > 0 && (
            <>
              <hr className="divider" />
              <div className="card-head">
                <h2>Active subscriptions</h2>
                <span className="meta-label">Unsubscribe anytime</span>
              </div>
              <ul className="saved-list" style={{ marginTop: 10 }}>
                {subscriptions.map((sub) => (
                  <li className="saved-item" key={sub.subscriptionId}>
                    <div className="saved-load">
                      <strong>
                        <CheckCircle2
                          aria-hidden="true"
                          style={{
                            width: 14,
                            height: 14,
                            verticalAlign: "-2px",
                            marginRight: 6,
                            color: "var(--risk-green-ink)",
                          }}
                        />
                        {sub.journeyKey} · {sub.threshold} threshold
                      </strong>
                      <small>
                        {sub.maskedEmail} · {sub.deliveryMode}
                        <span role="status" style={{ display: "block" }}>
                          {alertStatus[sub.subscriptionId]}
                        </span>
                      </small>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={unsubscribingId === sub.subscriptionId}
                      aria-label={`Unsubscribe ${sub.journeyKey}`}
                      onClick={() => void handleUnsubscribe(sub)}
                    >
                      <X aria-hidden="true" />
                      {unsubscribingId === sub.subscriptionId
                        ? "Removing…"
                        : "Unsubscribe"}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}

          <hr className="divider" />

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
            Browser notifications fire locally when risk level changes while FogRoute
            stays open. Permission: <strong>{permission}</strong>.
          </p>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void onToggleBrowserAlerts()}
          >
            {browserEnabled ? "Mute browser alerts" : "Enable browser alerts"}
          </button>
        </article>

        <article className="card">
          <div className="card-head">
            <h2>Risk-change history</h2>
            {history.length > 0 && (
              <button type="button" className="btn btn-ghost" onClick={onClearHistory}>
                <Trash2 aria-hidden="true" />
                Clear
              </button>
            )}
          </div>
          <p className="card-lead">
            Saved locally on this device (latest 30 changes). Cloud-synced user history
            is not implemented in this version.
          </p>
          {!history.length ? (
            <div className="empty-state">
              <Bell aria-hidden="true" />
              <p>
                No risk changes recorded yet. Switch scenarios or run a replay on the
                Dashboard to generate updates.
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
