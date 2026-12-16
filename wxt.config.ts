import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "wxt";

const DEV_MODES = new Set(["dev", "development"]);

export default defineConfig({
  manifest: ({ mode }) => ({
    name: DEV_MODES.has(mode) ? "EDH Score Recorder (Dev)" : "EDH Score Recorder",
    version: "0.1",
    description: "Allows you to easily record your games into a friend playground database",
    permissions: ["scripting", "storage", "activeTab"],
    host_permissions: [
      "https://spelltable.wizards.com/game/*",
      "https://convoke.games/en/play/*",
      "https://api.notion.com/*",
    ],
    // Pink cube on dev builds, so both can be loaded in Chrome and told apart at a glance.
    icons: { "128": DEV_MODES.has(mode) ? "/logo-dev.png" : "/logo.png" },
  }),
  vite: () => ({
    plugins: [react(), tailwindcss()],
  }),
});
