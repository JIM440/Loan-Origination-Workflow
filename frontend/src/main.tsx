import { createRoot } from "react-dom/client";
import { initializeAuth } from "./auth";
import App from "./App";
import ErrorBoundary from "./ErrorBoundary";
import "@fontsource-variable/dm-sans";
import "./styles.css";
import "./brand.css";

const root = createRoot(document.getElementById("root")!);
root.render(
  <div className="startup" role="status">
    <span className="spinner" />
    Opening your lending workspace…
  </div>,
);
void initializeAuth()
  .then(() =>
    root.render(
      <ErrorBoundary>
        <App />
      </ErrorBoundary>,
    ),
  )
  .catch((error: unknown) => {
    root.render(
      <main className="startup">
        <div className="signin-card">
          <h1>Workspace unavailable</h1>
          <p role="alert">
            {error instanceof Error
              ? error.message
              : "Authentication could not be initialized."}
          </p>
          <button
            className="btn primary"
            onClick={() => window.location.reload()}
          >
            Try again
          </button>
        </div>
      </main>,
    );
  });
