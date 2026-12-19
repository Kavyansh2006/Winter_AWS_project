import {
  Bell,
  Bookmark,
  CircleHelp,
  Database,
  Home,
  LayoutDashboard,
  Moon,
  Plus,
  Sun,
  TrainFront,
} from "lucide-react";
import type { ViewId } from "./types.ts";

type HeaderProps = {
  view: ViewId;
  alertCount: number;
  savedCount: number;
  watchActive: boolean;
  darkMode: boolean;
  onToggleTheme: () => void;
  onNavigate: (view: ViewId) => void;
  onOpenSaved: () => void;
  onOpenHelp: () => void;
  onNewJourney: () => void;
};

const NAV_ITEMS: { id: ViewId; label: string; icon: typeof Home }[] = [
  { id: "home", label: "Home", icon: Home },
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "alerts", label: "Alerts", icon: Bell },
  { id: "status", label: "Data status", icon: Database },
];

export function Header({
  view,
  alertCount,
  savedCount,
  watchActive,
  darkMode,
  onToggleTheme,
  onNavigate,
  onOpenSaved,
  onOpenHelp,
  onNewJourney,
}: HeaderProps) {
  return (
    <header className="site-header">
      <nav className="site-nav" aria-label="Primary">
        <button
          type="button"
          className="brand"
          onClick={() => onNavigate("home")}
          aria-label="FogRoute home"
        >
          <span className="brand-mark" aria-hidden="true">
            <TrainFront />
          </span>
          <span className="brand-word">
            Fog<span>Route</span>
          </span>
        </button>

        <div className="nav-links">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = view === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? "page" : undefined}
                aria-label={
                  id === "alerts" && alertCount > 0
                    ? `Alerts (${alertCount} updates)`
                    : label
                }
                className={active ? "nav-tab is-active" : "nav-tab"}
                onClick={() => onNavigate(id)}
              >
                <Icon aria-hidden="true" />
                <span className="nav-tab-label">{label}</span>
                {id === "alerts" && alertCount > 0 && (
                  <span className="nav-badge" aria-hidden="true">
                    {alertCount > 99 ? "99+" : alertCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="nav-actions">
          <button
            type="button"
            className="btn btn-ghost nav-icon-btn"
            aria-label={
              savedCount > 0
                ? `Saved journeys (${savedCount})`
                : "Saved journeys"
            }
            onClick={onOpenSaved}
          >
            <Bookmark aria-hidden="true" />
            <span className="nav-action-label">Saved</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost nav-icon-btn"
            aria-label={darkMode ? "Switch to light theme" : "Switch to dark theme"}
            onClick={onToggleTheme}
          >
            {darkMode ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="btn btn-ghost nav-icon-btn"
            aria-label="How it works"
            onClick={onOpenHelp}
          >
            <CircleHelp aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn btn-primary nav-cta"
            disabled={watchActive}
            aria-label="Plan a new journey"
            onClick={onNewJourney}
          >
            <Plus aria-hidden="true" />
            <span className="nav-action-label">Plan journey</span>
          </button>
        </div>
      </nav>
    </header>
  );
}
