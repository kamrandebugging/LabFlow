/**
 * Application entry point.
 *
 * Imports i18n configuration before React renders so translations are
 * available synchronously on first render.
 */
import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import App from "./App";
import { queryClient } from "./lib/queryClient";
import { captureEnrollLink } from "./features/enroll/enrollLink";
import { captureResetLink } from "./features/auth/resetLink";
import { inviteLink, operatorResetLink } from "./features/platform/emailLinks";
import { ThemeProvider } from "./theme/ThemeProvider";
import "./theme/tokens.css";
import "./i18n";
import "./index.css";

// Before anything renders: take a setup, reset or invitation token out of the
// address bar.
captureEnrollLink();
captureResetLink();
inviteLink.capture();
operatorResetLink.capture();

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error(
    "Root element #root not found. Ensure index.html contains <div id='root'></div>.",
  );
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </ThemeProvider>
  </React.StrictMode>,
);
