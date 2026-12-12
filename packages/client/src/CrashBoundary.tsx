import { Component, type ReactNode } from "react";
import { reportError } from "./errorReporting";
import { t } from "./i18n";

// Last safety net of the interface: an error React cannot recover from (for instance a page rewritten by a browser
// translation, Sentry ARENA-3) would otherwise unmount the whole app and leave a blank screen. Shows a reload button
// instead, and reports the error (React does not pass caught errors to the global handlers Sentry listens to).
export class CrashBoundary extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  componentDidCatch(error: unknown) {
    reportError(error);
  }

  render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <div className="screen crash-screen" role="alert">
        <div className="home-card crash-card">
          <h2>{t("crash.title")}</h2>
          <p>{t("crash.text")}</p>
          <button type="button" className="primary-button" onClick={() => location.reload()}>
            {t("crash.reload")}
          </button>
        </div>
      </div>
    );
  }
}
