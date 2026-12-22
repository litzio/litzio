import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { TooltipProvider } from "./components/ui/tooltip.tsx";
import { themeReady } from "./theme.ts";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "katex/dist/katex.min.css";
import "./index.css";
import "./styles.css";
import "./plugin-settings.css";
import { connectHost } from "./host-capabilities.ts";
import { hostConnection } from "./host-client.ts";
import { connectDesktop, desktopConnection } from "./desktop-connection.ts";
const root = document.getElementById("root");
if (!root) {
  throw new Error("missing #root");
}

void connectDesktop();
if (!window.litzioDesktop) void connectHost();
window.litzioDesktop?.onReopen?.(() => {
  const { phase } = desktopConnection.get();
  if (phase === "disconnected" || (phase === "connected" && hostConnection.get().state === "disconnected")) void connectDesktop("reopen");
});
void themeReady.then(async () => {
  const Surface = import.meta.env.DEV && window.location.pathname === "/ui-gallery"
    ? (await import("./dev/ui-gallery.tsx")).UiGallery
    // Spike #2728 only: synthetic comparison page for the New/Save location drafts.
    : import.meta.env.DEV && window.location.pathname === "/spike-2728" ? (await import("./dev/new-location-spike.tsx")).NewLocationSpike : App;
  createRoot(root).render(
    <StrictMode>
      <TooltipProvider>
        <Surface />
      </TooltipProvider>
    </StrictMode>,
  );
});
