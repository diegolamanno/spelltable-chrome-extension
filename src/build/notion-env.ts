/** Build-time values a prod build can't submit games without. */
export const REQUIRED_NOTION_ENV = [
  "VITE_NOTION_API_KEY",
  "VITE_NOTION_PLAYERS_DB_ID",
  "VITE_NOTION_DECKS_DB_ID",
  "VITE_NOTION_GAMES_DB_ID",
  "VITE_NOTION_GAME_SEATS_DB_ID",
];

/**
 * Throws when a required value is empty, or is still a 1Password reference that `op run`
 * didn't resolve. Names the variables only, never their values.
 */
export function assertNotionEnv(env: Record<string, string | undefined>): void {
  const missing = REQUIRED_NOTION_ENV.filter((name) => {
    const value = env[name]?.trim();
    return !value || value.startsWith("op://");
  });
  if (missing.length === 0) return;
  throw new Error(
    `Prod build stopped, missing: ${missing.join(", ")}. ` +
      "Use `npm run build:prod` (reads the token from 1Password) and check .env.prod. " +
      "To build without them, use `npm run build:check`, which writes to .output/check/."
  );
}
