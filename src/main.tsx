import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./ui/App";
import { loadFonts } from "./ui/fonts";
import { registerServiceWorker } from "./platform/offline";
import "./ui/styles.css";

loadFonts();
registerServiceWorker();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
