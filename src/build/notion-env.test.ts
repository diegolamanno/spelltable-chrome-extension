import { describe, expect, it } from "vitest";
import { assertNotionEnv, REQUIRED_NOTION_ENV } from "./notion-env";

const complete = Object.fromEntries(REQUIRED_NOTION_ENV.map((name) => [name, "value"]));

describe("assertNotionEnv", () => {
  it("accepts a complete environment", () => {
    expect(() => assertNotionEnv(complete)).not.toThrow();
  });

  it.each(REQUIRED_NOTION_ENV)("names %s when it is missing or blank", (name) => {
    expect(() => assertNotionEnv({ ...complete, [name]: undefined })).toThrow(name);
    expect(() => assertNotionEnv({ ...complete, [name]: "  " })).toThrow(name);
  });

  it("rejects a 1Password reference that was not resolved", () => {
    const env = { ...complete, VITE_NOTION_API_KEY: "op://vault/item/field" };
    expect(() => assertNotionEnv(env)).toThrow("VITE_NOTION_API_KEY");
  });

  it("does not put values in the message", () => {
    const env = { ...complete, VITE_NOTION_API_KEY: "top-secret", VITE_NOTION_GAMES_DB_ID: "" };
    expect(() => assertNotionEnv(env)).toThrow(/^(?!.*top-secret).*VITE_NOTION_GAMES_DB_ID/);
  });
});
