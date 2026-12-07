import { Component } from "react";
import type { ReactNode } from "react";
import { AlertCircle } from "lucide-react";

export default class ErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed)
      return (
        <main className="startup">
          <section className="signin-card">
            <AlertCircle size={26} />
            <h1>Workspace unavailable</h1>
            <p role="alert">
              A workspace response could not be displayed. Reload to try again,
              or contact your support team if the issue continues.
            </p>
            <button
              className="btn primary"
              onClick={() => window.location.reload()}
            >
              Reload workspace
            </button>
          </section>
        </main>
      );
    return this.props.children;
  }
}
