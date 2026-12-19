import { Component, type ErrorInfo, type ReactNode } from "react";

type Props = {
  children: ReactNode;
};

type State = {
  hasError: boolean;
  message: string;
};

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || "Unexpected rendering error.",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("FogRoute UI error:", error.message, info.componentStack);
  }

  private handleReset = () => {
    try {
      for (const key of [
        "trip",
        "saved",
        "history",
        "recentChecks",
        "mute",
        "watch",
        "observed",
        "fogroute-offline",
      ]) {
        localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage failures during recovery.
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <main className="page-shell">
        <section className="card error-state" role="alert">
          <h1>Something went wrong</h1>
          <p>
            FogRoute hit an unexpected error ({this.state.message}). Resetting
            local demo storage restores a clean state.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={this.handleReset}
          >
            Reset demo data &amp; reload
          </button>
        </section>
      </main>
    );
  }
}
