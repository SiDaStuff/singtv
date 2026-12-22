import { Component, type ErrorInfo, type ReactNode } from "react";
import { platform } from "../lib/platform";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** Catches render/lifecycle crashes and offers a Reload escape hatch. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Sing TV crashed:", error, info.componentStack);
    // The app's D-pad handler may be gone with the crashed tree; keep a
    // minimal remote escape hatch alive until the user reloads.
    window.addEventListener("keydown", this.onKey);
  }

  componentWillUnmount(): void {
    window.removeEventListener("keydown", this.onKey);
  }

  private onKey = (event: KeyboardEvent): void => {
    if (
      event.key === "Enter" ||
      event.key === " " ||
      event.key === "Escape" ||
      event.keyCode === 27
    ) {
      event.preventDefault();
      platform.reload();
    }
  };

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div className="crash-screen" role="alert">
        <div className="status-block glass">
          <h1 className="display-lg">Something went wrong</h1>
          <p className="body-lg muted">
            The app hit an unexpected error. Reload to recover — your settings and progress are kept.
          </p>
          <p className="body-sm muted crash-detail">{this.state.error.message}</p>
          <button
            className="btn btn-primary focusable is-focused"
            autoFocus
            onClick={() => platform.reload()}
          >
            Reload app
          </button>
        </div>
      </div>
    );
  }
}
