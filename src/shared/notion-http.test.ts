import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_CONCURRENT, MAX_RETRIES, NotionApiError, notionRequest, timing } from "./notion-http";

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

/** fetch answers with these responses in order (a function throws, to simulate a network error). */
function mockFetch(...responses: Array<Response | (() => never)>) {
  const fn = vi.fn(async () => {
    const next = responses.shift();
    if (!next) throw new Error("unexpected extra request");
    return typeof next === "function" ? next() : next;
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

const read = { apiKey: "k", idempotent: true } as const;
const create = { apiKey: "k", body: { parent: {} }, idempotent: false } as const;

let delays: number[];
beforeEach(() => {
  delays = [];
  vi.spyOn(timing, "sleep").mockImplementation(async (ms) => {
    delays.push(ms);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("notionRequest", () => {
  it("sends GET without a body and POST with one", async () => {
    const fetchMock = mockFetch(json({ a: 1 }), json({ b: 2 }));
    expect(await notionRequest("/databases/x", read)).toEqual({ a: 1 });
    expect(await notionRequest("/pages", create)).toEqual({ b: 2 });

    const [getUrl, get] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const [, post] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(getUrl).toBe("https://api.notion.com/v1/databases/x");
    expect(get.method).toBe("GET");
    expect(get).not.toHaveProperty("body");
    expect(post.method).toBe("POST");
    expect(JSON.parse(String(post.body))).toEqual({ parent: {} });
    expect((post.headers as Record<string, string>).Authorization).toBe("Bearer k");
  });

  it("retries a 429 after Retry-After, then succeeds", async () => {
    const fetchMock = mockFetch(
      json({ message: "Rate limited" }, 429, { "Retry-After": "2" }),
      json({ ok: true })
    );
    expect(await notionRequest("/pages", create)).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(delays).toEqual([2000]);
  });

  it("backs off exponentially without Retry-After", async () => {
    mockFetch(json({}, 429), json({}, 429), json({ ok: true }));
    await notionRequest("/databases/x/query", read);
    expect(delays).toEqual([1000, 2000]);
  });

  it("gives up after MAX_RETRIES and reports the status", async () => {
    const replies = Array.from({ length: MAX_RETRIES + 1 }, () =>
      json({ message: "Rate limited" }, 429)
    );
    const fetchMock = mockFetch(...replies);
    const err = await notionRequest("/pages", create).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NotionApiError);
    expect((err as NotionApiError).status).toBe(429);
    expect((err as Error).message).toBe("Notion API error 429: Rate limited");
    expect(fetchMock).toHaveBeenCalledTimes(MAX_RETRIES + 1);
  });

  it("retries server errors for reads", async () => {
    mockFetch(json({}, 503), json({ results: [] }));
    expect(await notionRequest("/databases/x/query", read)).toEqual({ results: [] });
  });

  it("doesn't retry a server error on a page create, which may have created the page", async () => {
    const fetchMock = mockFetch(new Response("<html>Bad Gateway</html>", { status: 502 }));
    await expect(notionRequest("/pages", create)).rejects.toThrow(
      "Notion API error 502: <html>Bad Gateway</html>"
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reads a non-JSON error body without hiding the status", async () => {
    mockFetch(new Response("", { status: 400, statusText: "Bad Request" }));
    await expect(notionRequest("/pages", create)).rejects.toThrow(
      "Notion API error 400: Bad Request"
    );
  });

  it("doesn't retry client errors", async () => {
    const fetchMock = mockFetch(json({ message: "Could not find database" }, 404));
    await expect(notionRequest("/databases/x/query", read)).rejects.toThrow(
      "Notion API error 404: Could not find database"
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries network failures for reads only", async () => {
    const offline = () => {
      throw new TypeError("Failed to fetch");
    };
    mockFetch(offline, json({ ok: true }));
    expect(await notionRequest("/databases/x/query", read)).toEqual({ ok: true });

    mockFetch(offline);
    await expect(notionRequest("/pages", create)).rejects.toThrow("Failed to fetch");
  });

  it(`runs at most ${MAX_CONCURRENT} requests at once`, async () => {
    let active = 0;
    let peak = 0;
    const release: Array<() => void> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        active++;
        peak = Math.max(peak, active);
        await new Promise<void>((resolve) => release.push(resolve));
        active--;
        return json({ ok: true });
      })
    );

    const all = Promise.all(Array.from({ length: 8 }, () => notionRequest("/x", read)));
    // Let each waiting request start as a slot frees up.
    while (release.length > 0 || active > 0) {
      await new Promise((r) => setTimeout(r, 0));
      release.shift()?.();
    }
    expect(await all).toHaveLength(8);
    expect(peak).toBe(MAX_CONCURRENT);
  });
});
