import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "wxt";
import { assertNotionEnv } from "./src/build/notion-env";

const DEV_MODES = new Set(["dev", "development"]);

// `npm run build:check`: a build for checking only, which may lack the Notion token. It goes to
// its own folder so it never replaces the build loaded in Chrome.
const CHECK_ONLY = process.env.BUILD_CHECK === "1";

export default defineConfig({
  outDir: CHECK_ONLY ? ".output/check" : ".output",
  hooks: {
    // Runs after the .env files are loaded and before the old build is deleted.
    "build:before": (wxt) => {
      if (!CHECK_ONLY && !DEV_MODES.has(wxt.config.mode)) assertNotionEnv(process.env);
    },
  },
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
