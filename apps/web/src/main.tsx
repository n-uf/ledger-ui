import "@n-uf/ledger-ui/styles.css";
import "@n-uf/ledger-ui/chrome.css";
import "@n-uf/ledger-ui/tiling.css";
import "@n-uf/ledger-ui/blocks.css";
import "@n-uf/ledger-ui/patterns.css";
import "./app.css";
import "./explorations.css";
import { applyInitialLook, LookProvider } from "@n-uf/ledger-ui/foundations";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { installLab, LOOK_OPTIONS, lookStore } from "./lab.ts";

// index.html's boot script already set the attributes before the first paint; this keeps them in step with the store.
applyInitialLook({ ...LOOK_OPTIONS, profile: lookStore.getSnapshot().profile });
installLab();

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root");

createRoot(root).render(
  <StrictMode>
    <LookProvider store={lookStore}>
      <App />
    </LookProvider>
  </StrictMode>,
);
