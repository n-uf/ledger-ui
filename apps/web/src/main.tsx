import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root");

createRoot(root).render(
  <StrictMode>
    <main>
      <p>@n-uf/ledger-ui — showcase pending Stage 2</p>
    </main>
  </StrictMode>,
);
