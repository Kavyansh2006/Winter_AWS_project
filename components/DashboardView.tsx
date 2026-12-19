import {
  ArrowRight,
  ArrowRightLeft,
  Bell,
  Bookmark,
  CalendarDays,
  Check,
  ChevronRight,
  CloudFog,
  Database,
  Footprints,
  Link2,
  Pencil,
  Play,
  RotateCcw,
  ShieldCheck,
  Square,
  TrainFront,
  TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import {
  assess,
  scenarios,
  time,
  type Trip,
} from "../rail.ts";
import { formatMinutesDelta } from "../shared/routes.ts";
import { buildShareableTripUrl } from "../shared/tripUrl.ts";
import { Scene } from "../scene.tsx";
import {
  formatDisplayDate,
  formatIstTime,
  riskTone,
} from "./types.ts";
import type { ApiConnectionMode } from "../hooks/useJourneyApi.ts";
import type { StationWeatherSnapshot } from "../providers/weatherProvider.ts";

type DashboardViewProps = {
  trip: Trip;
  result: ReturnType<typeof assess>;
  observed: number;
  watchActive: boolean;
  busy: boolean;
  polling: boolean;
  apiMode: ApiConnectionMode;
  apiSyncing: boolean;
  apiError: string;
  weather: StationWeatherSnapshot | null;
  weatherLoading: boolean;
  error: string;
  isSaved: boolean;
  onSelectScenario: (mode: string) => void;
  onRefresh: () => void;
  onToggleReplay: () => void;
  onEdit: () => void;
  onToggleSave: () => void;
  onReviewAlternative: (altId: string) => void;
  onSwitchAlternative: (altId: string) => void;
  onOpenAlerts: () => void;
  onOpenDataStatus: () => void;
};

export function DashboardView({
  trip,
  result,
  observed,
  watchActive,
  busy,
  polling,
  apiMode,
  apiSyncing,
  apiError,
  weather,
  weatherLoading,
  error,
  isSaved,
  onSelectScenario,
  onRefresh,
  onToggleReplay,
  onEdit,
  onToggleSave,
  onReviewAlternative,
  onSwitchAlternative,
  onOpenAlerts,
  onOpenDataStatus,
}: DashboardViewProps) {
  const [comparingId, setComparingId] = useState("");
  const [copiedLink, setCopiedLink] = useState(false);

  async function handleCopyLink() {
    const shareUrl = buildShareableTripUrl(trip);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      window.prompt("Copy this shareable journey link:", shareUrl);
    }
  }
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
    missing,
    need,
    gap,
    stale,
    assessment,
  } = result;

  const unknown = stale || cancel || missing;
  const level = riskTone(state);
  const title = unknown ? state : `${state} risk`;
  const sourceLabel = stale
    ? "Cached demo · stale"
    : missing
      ? "Demo · missing timing"
      : scheduled
        ? "Demo timetable"
        : "Demo data";

  const isNight = first.start >= 1260 || next.start >= 1440;
  const isFoggy = trip.mode.toLowerCase().includes("fog") || trip.mode === "Severe delay";

  const reason = assessment.explanation;
  const basisLabel =
    assessment.arrivalBasis === "schedule_based"
      ? "Schedule-based"
      : assessment.arrivalBasis === "provider_estimate"
        ? "Live estimate"
        : assessment.dataQuality === "stale"
          ? "Stale"
          : assessment.dataQuality === "missing"
            ? "Missing data"
            : assessment.dataQuality === "cancelled"
              ? "Cancelled"
              : "Demo estimate";

  return (
    <div className="view-stack">
      <section className="hero">
        <Scene foggy={isFoggy} night={isNight} />
        <div className="hero-fade" />
        <div className="hero-content">
          <div className="hero-eyebrow">
            <CloudFog aria-hidden="true" />
            <span>Winter rail assistant</span>
          </div>
          <h1>
            {first.from} <ArrowRight aria-hidden="true" /> {next.to}
          </h1>
          <div className="hero-meta">
            <CalendarDays aria-hidden="true" />
            <span>{formatDisplayDate(trip.date)}</span>
            <span className="dot" aria-hidden="true" />
            <span>via {first.to}</span>
          </div>
        </div>
      </section>

      <div className="controls-bar" role="region" aria-label="Simulation controls">
        <button
          type="button"
          className="pill pill--demo pill--btn"
          onClick={onOpenDataStatus}
        >
          <Database aria-hidden="true" />
          Demo data
        </button>

        <select
          className="control-select"
          aria-label="Scenario"
          disabled={watchActive}
          value={trip.mode}
          onChange={(e) => onSelectScenario(e.target.value)}
        >
          {scenarios.map((mode) => (
            <option key={mode} value={mode}>
              {mode}
            </option>
          ))}
          {trip.mode === "Custom" && <option value="Custom">Custom</option>}
        </select>

        <button
          type="button"
          className="btn btn-control"
          disabled={watchActive}
          title="Refresh sample report"
          onClick={onRefresh}
        >
          <RotateCcw aria-hidden="true" />
          Refresh
        </button>

        <button
          type="button"
          className="btn btn-control"
          onClick={onToggleReplay}
          disabled={busy}
        >
          {watchActive ? (
            <Square aria-hidden="true" />
          ) : (
            <Play aria-hidden="true" />
          )}
          {busy ? "Updating…" : watchActive ? "Stop replay" : "Run replay"}
        </button>

        <span className="controls-meta" aria-live="polite">
          {(polling || apiSyncing) && <span className="pulse-dot" aria-hidden="true" />}
          {watchActive
            ? "Auto replay · ~1 step/min"
            : apiSyncing
              ? "Syncing /api/v1…"
              : stale && trip.mode === "Stale report"
                ? `Updated >10 min ago · last checked ${formatIstTime(observed)} IST`
                : `${
                    apiMode === "connected"
                      ? "API synced"
                      : apiMode === "fallback"
                        ? "Local fallback"
                        : apiMode === "offline"
                          ? "Offline local"
                          : "Demo"
                  } · ${formatIstTime(observed)} IST`}
        </span>
      </div>

      {error && (
        <div className="alert-banner" role="alert">
          <TriangleAlert aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {!error && apiError && (
        <div className="stale-banner" role="status">
          <TriangleAlert aria-hidden="true" />
          <span>{apiError}</span>
        </div>
      )}

      {(weatherLoading || weather) && (
        <div className="weather-strip" role="status" aria-live="polite">
          <span
            className={`pill ${
              weather?.isLive ? "pill--live" : "pill--info"
            }`}
          >
            <CloudFog aria-hidden="true" />
            {weather?.isLive
              ? "Live weather · Open-Meteo"
              : weatherLoading
                ? "Checking weather…"
                : "Weather unavailable"}
          </span>
          <span className="weather-strip-text">
            {weatherLoading && !weather ? (
              `Fetching current visibility for ${first.to}…`
            ) : weather?.available ? (
              <>
                <strong>{weather.station}:</strong> {weather.conditionLabel} (
                <strong>{weather.fogSeverity}</strong>)
                {weather.visibilityMeters !== null
                  ? ` · visibility ${
                      weather.visibilityMeters >= 1000
                        ? `${(weather.visibilityMeters / 1000).toFixed(1)} km`
                        : `${weather.visibilityMeters} m`
                    }`
                  : ""}
                {weather.temperatureC !== null
                  ? ` · ${weather.temperatureC}°C`
                  : ""}
                {weather.humidityPercent !== null
                  ? ` · ${weather.humidityPercent}% RH`
                  : ""}
                .{" "}
                <span className="weather-note">
                  Weather context only — train delays remain demo data.
                </span>
              </>
            ) : (
              `Live visibility context for ${first.to} is temporarily unavailable. Train delays remain demo data.`
            )}
          </span>
        </div>
      )}

      {stale && (
        <div className="stale-banner" role="status">
          <TriangleAlert aria-hidden="true" />
          <span>
            This sample report is stale (&gt;10 minutes old). Risk assessment
            and alternatives below should be verified with station
            announcements.
          </span>
        </div>
      )}

      <div className="dashboard-grid">
        <article className="card journey-card">
          <div className="card-head card-head--bordered">
            <h2>Journey details</h2>
            <div className="head-actions">
              <button
                type="button"
                className="btn btn-ghost"
                aria-label="Copy shareable journey link"
                onClick={() => void handleCopyLink()}
              >
                {copiedLink ? (
                  <Check aria-hidden="true" />
                ) : (
                  <Link2 aria-hidden="true" />
                )}
                <span>{copiedLink ? "Copied" : "Share"}</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={watchActive}
                onClick={onEdit}
              >
                <Pencil aria-hidden="true" />
                Edit
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                aria-label={isSaved ? "Remove saved journey" : "Save journey"}
                aria-pressed={isSaved}
                onClick={onToggleSave}
              >
                <Bookmark
                  aria-hidden="true"
                  fill={isSaved ? "currentColor" : "none"}
                />
                <span>{isSaved ? "Saved" : "Save"}</span>
              </button>
            </div>
          </div>

          {[first, next].map((leg, i) => {
            const delayMins = i ? trip.hold : trip.delay;
            const isCancelled = Boolean(cancel && i === 1);
            return (
              <div key={leg.id}>
                {i === 1 && (
                  <div className="walk-bar">
                    <Footprints aria-hidden="true" />
                    <span>Change at {first.to}</span>
                    <strong>{need} min</strong>
                  </div>
                )}
                <div className="leg-block">
                  <div className="leg-top">
                    <span className="leg-icon" aria-hidden="true">
                      <TrainFront />
                    </span>
                    <div className="leg-title">
                      <strong>{leg.name}</strong>
                      <small>
                        {leg.id} · {sourceLabel}
                      </small>
                    </div>
                    <span
                      className={`status-tag ${
                        delayMins > 0 || isCancelled
                          ? "status-tag--late"
                          : "status-tag--ok"
                      }`}
                    >
                      {isCancelled
                        ? "Cancelled"
                        : missing
                          ? "Missing data"
                          : scheduled
                            ? "Scheduled"
                            : delayMins > 0
                              ? `+${delayMins} min`
                              : "On time"}
                    </span>
                  </div>

                  <div className="leg-times">
                    <div>
                      <span className="station-name">{leg.from}</span>
                      <div className="time-value">
                        {isCancelled || missing
                          ? "—"
                          : time(i ? departure : leg.start)}
                      </div>
                      {i === 1 && trip.hold > 0 && !scheduled && !missing && (
                        <s className="time-strike">{time(leg.start)}</s>
                      )}
                    </div>
                    <div className="track-line" aria-hidden="true">
                      <span>
                        {i ? "Dep." : "Arr."} PF {leg.platform}
                      </span>
                    </div>
                    <div className="leg-end">
                      <span className="station-name">{leg.to}</span>
                      <div className="time-value">
                        {isCancelled || missing
                          ? "—"
                          : time(i ? leg.end + (scheduled ? 0 : trip.hold) : arrival)}
                      </div>
                      {delayMins > 0 && !scheduled && !missing && (
                        <s className="time-strike">{time(leg.end)}</s>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </article>

        <article
          className={`card risk-card tone-${level}`}
          aria-live="polite"
        >
          <div className="card-head">
            <h2>Connection risk</h2>
            <span className="meta-label">{basisLabel}</span>
          </div>

          <div className={`risk-notice tone-${level}`}>
            <strong className="risk-heading">
              {state === "Low" ? (
                <ShieldCheck aria-hidden="true" />
              ) : (
                <TriangleAlert aria-hidden="true" />
              )}
              {title}
            </strong>
            <p>{reason}</p>
            {scheduled && (
              <p className="risk-subnote">
                Schedule only · No running report available.
              </p>
            )}
          </div>

          <div className="metric-list">
            <div className="metric-row">
              <span>Time between trains</span>
              <strong>{unknown ? "—" : `${gap} min`}</strong>
            </div>
            {assessment.transferBufferSource === "default_unknown_station" ? (
              <div className="metric-row">
                <span>Default transfer buffer</span>
                <strong>− {assessment.requiredTransferMinutes} min</strong>
              </div>
            ) : (
              <>
                <div className="metric-row">
                  <span>Platform walk</span>
                  <strong>− {trip.walk} min</strong>
                </div>
                <div className="metric-row">
                  <span>Boarding allowance</span>
                  <strong>− 3 min</strong>
                </div>
              </>
            )}
            <div className="metric-row metric-row--total">
              <span>Remaining buffer</span>
              <strong>{unknown ? "—" : `${margin} min`}</strong>
            </div>
          </div>

          <div className="risk-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() =>
                document
                  .getElementById("alternatives-panel")
                  ?.scrollIntoView({ behavior: "smooth" })
              }
            >
              View alternatives <ArrowRight aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onOpenAlerts}
            >
              <Bell aria-hidden="true" />
              Alerts
            </button>
          </div>
        </article>
      </div>

      <article id="alternatives-panel" className="card">
        <div className="card-head">
          <h2>Alternative trains</h2>
          <span className="meta-label">
            {next.from} → {next.to}
          </span>
        </div>
        <p className="card-lead">
          {missing
            ? "Essential timing data is missing, so reachable alternatives cannot be computed reliably."
            : stale
              ? "Unverified timetable leads only (based on scheduled arrival) — current report is stale."
              : "Later direct services within 6 hours (at least 5 spare min), ranked by transfer safety then earliest arrival."}
        </p>

        {!alternatives.length ? (
          <div className="empty-state">
            <TriangleAlert aria-hidden="true" />
            <p>
              {missing
                ? "No alternatives shown while essential timing data is unavailable. Check station announcements."
                : "No reachable later train within the six-hour demo window. Check with the station enquiry desk."}
            </p>
          </div>
        ) : (
          <div className="alt-list">
            {alternatives.map((alt) => {
              const altTone = !alt.verified ? "grey" : riskTone(alt.riskLabel);
              const isComparing = comparingId === alt.id;
              const currentArr = next.end + (scheduled ? 0 : trip.hold);
              const arrivalDelta = alt.end - currentArr;
              return (
                <div className="alt-entry" key={alt.id}>
                  <div className="alt-row">
                    <div className="alt-name">
                      <strong>{alt.name}</strong>
                      <small>
                        {alt.id} · Direct · {alt.end - alt.start} min · Demo
                      </small>
                      <small className="alt-reason">{alt.rankingReason}</small>
                    </div>
                    <div className="alt-time">
                      <strong>
                        {time(alt.start)} → {time(alt.end)}
                      </strong>
                      <small>
                        {!alt.verified
                          ? "Timetable only"
                          : `${alt.wait} min wait · ${alt.spare} min spare`}
                      </small>
                    </div>
                    <span className={`risk-chip risk-chip--${altTone}`}>
                      {alt.verified && alt.riskLabel === "Low" ? (
                        <ShieldCheck aria-hidden="true" />
                      ) : (
                        <TriangleAlert aria-hidden="true" />
                      )}
                      {!alt.verified ? "Unverified" : `${alt.riskLabel} risk`}
                    </span>
                    <div className="alt-actions">
                      <button
                        type="button"
                        className="btn btn-ghost"
                        aria-expanded={isComparing}
                        onClick={() =>
                          setComparingId(isComparing ? "" : alt.id)
                        }
                      >
                        <ArrowRightLeft aria-hidden="true" />
                        {isComparing ? "Hide" : "Compare"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={watchActive}
                        onClick={() => onSwitchAlternative(alt.id)}
                      >
                        Switch
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        disabled={watchActive}
                        onClick={() => onReviewAlternative(alt.id)}
                      >
                        Review
                        <ChevronRight aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  {isComparing && (
                    <div className="compare-panel" role="region" aria-label={`Compare ${next.id} and ${alt.id}`}>
                      <table className="compare-table">
                        <thead>
                          <tr>
                            <th>Metric</th>
                            <th>Current ({next.id})</th>
                            <th>{alt.name} ({alt.id})</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td>Departure</td>
                            <td>{cancel ? "Cancelled" : time(departure)}</td>
                            <td>{time(alt.start)} (PF {alt.platform})</td>
                          </tr>
                          <tr>
                            <td>Arrival</td>
                            <td>{cancel ? "Cancelled" : time(currentArr)}</td>
                            <td>
                              {time(alt.end)} ({formatMinutesDelta(arrivalDelta)})
                            </td>
                          </tr>
                          <tr>
                            <td>Transfer buffer</td>
                            <td>
                              {unknown ? "—" : `${margin} min (${state})`}
                            </td>
                            <td>
                              {!alt.verified
                                ? "Unverified (stale report)"
                                : `${alt.spare} min (${alt.riskLabel})`}
                            </td>
                          </tr>
                          <tr>
                            <td>Platform</td>
                            <td>PF {next.platform}</td>
                            <td>PF {alt.platform}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </article>
    </div>
  );
}
