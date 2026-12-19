import { ExternalLink } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { AlertsView, type LocalSubscriptionRef } from "./components/AlertsView.tsx";
import { DashboardView } from "./components/DashboardView.tsx";
import { DataStatusView } from "./components/DataStatusView.tsx";
import { ErrorBoundary } from "./components/ErrorBoundary.tsx";
import { Header } from "./components/Header.tsx";
import { HomeView } from "./components/HomeView.tsx";
import { PlanJourneyDialog } from "./components/PlanJourneyDialog.tsx";
import {
  HelpDialog,
  SavedJourneysDialog,
} from "./components/SavedAndHelpDialogs.tsx";
import {
  formatIstTime,
  type RecentCheck,
  type ViewId,
} from "./components/types.ts";
import { useJourneyApi } from "./hooks/useJourneyApi.ts";
import { useLocalState } from "./hooks/useLocalState.ts";
import { useStationWeather } from "./hooks/useStationWeather.ts";
import { useWatchReplay } from "./hooks/useWatchReplay.ts";
import {
  assess,
  example,
  scenario,
  type Trip,
} from "./rail.ts";
import { decodeTripFromSearch } from "./shared/tripUrl.ts";
import "./style.css";

function isValidTrip(value: unknown): value is Trip {
  try {
    assess(value as Trip);
    return true;
  } catch {
    return false;
  }
}

function isTripArray(value: unknown): value is Trip[] {
  return Array.isArray(value) && value.every(isValidTrip);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((x) => typeof x === "string");
}

function isRecentChecks(value: unknown): value is RecentCheck[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        item &&
        typeof item === "object" &&
        isValidTrip((item as RecentCheck).trip) &&
        typeof (item as RecentCheck).checkedAt === "number" &&
        typeof (item as RecentCheck).state === "string",
    )
  );
}

function isSubscriptionArray(value: unknown): value is LocalSubscriptionRef[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        item &&
        typeof item === "object" &&
        typeof (item as LocalSubscriptionRef).subscriptionId === "string" &&
        typeof (item as LocalSubscriptionRef).unsubscribeToken === "string" &&
        typeof (item as LocalSubscriptionRef).journeyKey === "string",
    )
  );
}

function App() {
  const [view, setView] = useState<ViewId>("dashboard");
  const [trip, setTrip] = useLocalState<Trip>("trip", example, isValidTrip);
  const [darkMode, setDarkMode] = useLocalState<boolean>(
    "darkMode",
    typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(prefers-color-scheme: dark)").matches),
    (v): v is boolean => typeof v === "boolean",
  );
  const [draft, setDraft] = useState<Trip>(trip);
  const [saved, setSaved] = useLocalState<Trip[]>("saved", [], isTripArray);
  const [history, setHistory] = useLocalState<string[]>(
    "history",
    [],
    isStringArray,
  );
  const [recentChecks, setRecentChecks] = useLocalState<RecentCheck[]>(
    "recentChecks",
    [],
    isRecentChecks,
  );
  const [subscriptions, setSubscriptions] = useLocalState<LocalSubscriptionRef[]>(
    "alertSubscriptions",
    [],
    isSubscriptionArray,
  );
  const [muted, setMuted] = useLocalState<boolean>(
    "mute",
    true,
    (v): v is boolean => typeof v === "boolean",
  );
  const [watch, setWatch] = useLocalState<string>(
    "watch",
    "",
    (v): v is string => typeof v === "string",
  );
  const [observed, setObserved] = useLocalState<number>(
    "observed",
    Date.now(),
    (v): v is number => typeof v === "number" && Number.isFinite(v),
  );
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [activeDialog, setActiveDialog] = useState<
    "" | "plan" | "saved" | "help"
  >("");

  const planDialogRef = useRef<HTMLDialogElement>(null);
  const savedDialogRef = useRef<HTMLDialogElement>(null);
  const helpDialogRef = useRef<HTMLDialogElement>(null);

  const ageStale = now - observed > 600000;
  const effectiveTrip =
    ageStale && trip.mode !== "Cancelled" && trip.mode !== "Insufficient data"
      ? { ...trip, mode: "Stale report" }
      : trip;
  const localResult = assess(effectiveTrip);
  const { apiMode, health, preview, syncing, apiError } = useJourneyApi(
    effectiveTrip,
    refreshKey,
  );
  const { weather, loading: weatherLoading } = useStationWeather(
    localResult.first.to,
  );
  const result = preview
    ? {
        ...localResult,
        assessment: preview.assessment,
        alternatives: preview.alternatives,
      }
    : localResult;

  const savedIndex = saved.findIndex(
    (x) =>
      x.first === trip.first && x.next === trip.next && x.date === trip.date,
  );

  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? "dark" : "light";
  }, [darkMode]);

  useEffect(() => {
    const shared = decodeTripFromSearch(window.location.search);
    if (shared) {
      setTrip(shared);
      setDraft(shared);
      setObserved(Date.now());
      setView("dashboard");
    }
    // Only apply URL journey params on initial load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const pairs: [string, React.RefObject<HTMLDialogElement | null>][] = [
      ["plan", planDialogRef],
      ["saved", savedDialogRef],
      ["help", helpDialogRef],
    ];
    for (const [name, ref] of pairs) {
      const el = ref.current;
      if (!el) continue;
      if (activeDialog === name && !el.open) el.showModal();
      else if (activeDialog !== name && el.open) el.close();
    }
  }, [activeDialog]);

  const stateRef = useRef(result.state);
  const tripRef = useRef(trip);
  const mutedRef = useRef(muted);
  useEffect(() => {
    stateRef.current = result.state;
    tripRef.current = trip;
    mutedRef.current = muted;
  }, [result.state, trip, muted]);

  const applyTrip = useCallback(
    (nextTrip: Trip, at = Date.now()): string | null => {
      let nextResult: ReturnType<typeof assess>;
      try {
        nextResult = assess(nextTrip);
      } catch (err) {
        return err instanceof Error ? err.message : "Invalid journey details.";
      }

      const prevTrip = tripRef.current;
      const prevState = stateRef.current;
      if (
        nextResult.state !== prevState ||
        nextTrip.first !== prevTrip.first ||
        nextTrip.next !== prevTrip.next ||
        nextTrip.date !== prevTrip.date
      ) {
        const msg =
          nextTrip.next +
          " · " +
          nextResult.state +
          (nextResult.cancel || nextResult.stale || nextResult.missing
            ? ""
            : " risk, " + nextResult.margin + " min buffer");
        setHistory((prev) =>
          [`${formatIstTime(at)} IST · ${nextTrip.date} · ${msg}`, ...prev].slice(
            0,
            30,
          ),
        );
        if (
          !mutedRef.current &&
          typeof window !== "undefined" &&
          window.Notification?.permission === "granted"
        ) {
          try {
            new Notification("FogRoute · Simulation", { body: msg });
          } catch {
            setMuted(true);
          }
        }
      }

      setRecentChecks((prev) => {
        const entry: RecentCheck = {
          trip: nextTrip,
          checkedAt: at,
          state: nextResult.state,
          margin:
            nextResult.cancel || nextResult.stale || nextResult.missing
              ? null
              : nextResult.margin,
        };
        const head = prev[0];
        if (
          head &&
          head.trip.first === nextTrip.first &&
          head.trip.next === nextTrip.next &&
          head.trip.date === nextTrip.date &&
          head.trip.mode === nextTrip.mode &&
          head.state === entry.state
        ) {
          return [entry, ...prev.slice(1)].slice(0, 10);
        }
        return [entry, ...prev].slice(0, 10);
      });

      setTrip(nextTrip);
      setObserved(at);
      setNow(Date.now());
      setError("");
      return null;
    },
    [setHistory, setMuted, setObserved, setRecentChecks, setTrip],
  );

  const { busy, polling, toggleReplay } = useWatchReplay({
    watchToken: watch,
    observed,
    onTokenChange: setWatch,
    onUpdate: (nextTrip, at) => {
      void applyTrip(nextTrip, at);
    },
    onError: setError,
  });

  function openPlan(initial: Trip) {
    setDraft(initial);
    setActiveDialog("plan");
  }

  function handleSelectScenario(mode: string) {
    const err = applyTrip(scenario(trip, mode));
    if (err) setError(err);
    setView("dashboard");
  }

  function handleRefresh() {
    const refreshed =
      trip.mode === "Stale report" ? scenario(trip, "Dense fog") : trip;
    const err = applyTrip(refreshed);
    if (err) setError(err);
    setRefreshKey((k) => k + 1);
  }

  async function handleToggleBrowserAlerts() {
    if (typeof window === "undefined" || !window.Notification) {
      setError("Browser alerts are unavailable in this browser.");
      return;
    }
    if (muted || window.Notification.permission !== "granted") {
      const granted = await window.Notification.requestPermission();
      setMuted(granted !== "granted");
      if (granted !== "granted") {
        setError(
          "Browser notifications blocked. In-app risk history remains active.",
        );
      } else {
        setError("");
      }
    } else {
      setMuted(true);
    }
  }

  function handleNavigate(nextView: ViewId) {
    setView(nextView);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <>
      <Header
        view={view}
        alertCount={history.length}
        savedCount={saved.length}
        watchActive={Boolean(watch)}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((prev) => !prev)}
        onNavigate={handleNavigate}
        onOpenSaved={() => setActiveDialog("saved")}
        onOpenHelp={() => setActiveDialog("help")}
        onNewJourney={() => openPlan(example)}
      />

      <main className="page-shell">
        {view === "home" && (
          <HomeView
            currentTrip={trip}
            recentChecks={recentChecks}
            watchActive={Boolean(watch)}
            onPlanJourney={() => openPlan(example)}
            onOpenDashboard={() => handleNavigate("dashboard")}
            onOpenDataStatus={() => handleNavigate("status")}
            onSelectScenario={handleSelectScenario}
            onLoadRecent={(recentTrip) => {
              void applyTrip(recentTrip);
              handleNavigate("dashboard");
            }}
          />
        )}

        {view === "dashboard" && (
          <DashboardView
            trip={trip}
            result={result}
            observed={observed}
            watchActive={Boolean(watch)}
            busy={busy}
            polling={polling}
            apiMode={apiMode}
            apiSyncing={syncing}
            apiError={apiError}
            weather={weather}
            weatherLoading={weatherLoading}
            error={error}
            isSaved={savedIndex >= 0}
            onSelectScenario={handleSelectScenario}
            onRefresh={handleRefresh}
            onToggleReplay={() => void toggleReplay(trip)}
            onEdit={() => openPlan(trip)}
            onToggleSave={() =>
              setSaved(
                savedIndex < 0
                  ? [trip, ...saved]
                  : saved.filter((_, idx) => idx !== savedIndex),
              )
            }
            onReviewAlternative={(altId) =>
              openPlan({
                ...trip,
                next: altId,
                hold: 0,
                mode: trip.mode === "Cancelled" ? "Custom" : trip.mode,
              })
            }
            onSwitchAlternative={(altId) => {
              const err = applyTrip({
                ...trip,
                next: altId,
                hold: 0,
                mode: trip.mode === "Cancelled" ? "Custom" : trip.mode,
              });
              if (err) setError(err);
            }}
            onOpenAlerts={() => handleNavigate("alerts")}
            onOpenDataStatus={() => handleNavigate("status")}
          />
        )}

        {view === "alerts" && (
          <>
            {error && (
              <div className="alert-banner" role="alert" style={{ marginBottom: 16 }}>
                <span>{error}</span>
              </div>
            )}
            <AlertsView
              trip={trip}
              history={history}
              muted={muted}
              subscriptions={subscriptions}
              onAddSubscription={(sub) =>
                setSubscriptions((prev) => [sub, ...prev].slice(0, 20))
              }
              onRemoveSubscription={(id) =>
                setSubscriptions((prev) =>
                  prev.filter((item) => item.subscriptionId !== id),
                )
              }
              onToggleBrowserAlerts={handleToggleBrowserAlerts}
              onClearHistory={() => setHistory([])}
            />
          </>
        )}

        {view === "status" && (
          <DataStatusView
            observed={observed}
            isStale={result.stale}
            mode={trip.mode}
            watchActive={Boolean(watch)}
            apiMode={apiMode}
            health={health}
          />
        )}
      </main>

      <footer className="site-footer">
        Simulated services · All times IST · +1 means next day. Verify
        schedules, tickets and availability with{" "}
        <a
          href="https://enquiry.indianrail.gov.in/"
          target="_blank"
          rel="noopener noreferrer"
        >
          Indian Railways <ExternalLink aria-hidden="true" />
        </a>
        .
      </footer>

      <PlanJourneyDialog
        dialogRef={planDialogRef}
        draft={draft}
        onDraftChange={setDraft}
        onSubmit={(nextTrip) => {
          const err = applyTrip(nextTrip);
          if (!err) setView("dashboard");
          return err;
        }}
        onClose={() => setActiveDialog("")}
      />

      <SavedJourneysDialog
        dialogRef={savedDialogRef}
        saved={saved}
        watchActive={Boolean(watch)}
        onSelect={(savedTrip) => {
          void applyTrip(savedTrip);
          setView("dashboard");
        }}
        onRemove={(idx) => setSaved(saved.filter((_, i) => i !== idx))}
        onClose={() => setActiveDialog("")}
      />

      <HelpDialog
        dialogRef={helpDialogRef}
        onOpenDataStatus={() => handleNavigate("status")}
        onClose={() => setActiveDialog("")}
      />
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
