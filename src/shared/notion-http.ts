/**
 * Requests to the Notion API: limited concurrency, retries, and readable errors.
 *
 * Notion allows about 3 requests per second per integration. A 4-player submit fires a burst
 * of lookups, so requests are limited to MAX_CONCURRENT at a time and rate-limited replies
 * (429) are retried after Retry-After.
 *
 * Server errors (5xx) are retried only for idempotent requests (reads and database queries).
 * A page creation that gets a 502/504 may still have created the page, so repeating it could
 * log a game twice; submit.ts handles those through its saved progress instead.
 */

const API = "https://api.notion.com/v1";
const NOTION_VERSION = "2022-06-28";

export const MAX_CONCURRENT = 3;
export const MAX_RETRIES = 3;
const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 30_000;

export interface NotionRequest {
  apiKey: string;
  /** Sent as POST when present, GET otherwise. */
  body?: object;
  /** True when repeating the request can't change anything in Notion (reads, queries). */
  idempotent: boolean;
}

export class NotionApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
    this.name = "NotionApiError";
  }
}

/** Replaceable in tests. */
export const timing = {
  sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
};

export async function notionRequest(path: string, req: NotionRequest): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await withSlot(() => send(path, req));
    } catch (err) {
      // Network failure: no reply at all. Only a read is safe to repeat.
      if (!req.idempotent || attempt >= MAX_RETRIES) throw err;
      await timing.sleep(backoff(attempt));
      continue;
    }

    if (res.ok) return res.json();

    const retryable = res.status === 429 || (req.idempotent && res.status >= 500);
    if (!retryable || attempt >= MAX_RETRIES) throw await toError(res);
    await timing.sleep(retryDelay(res, attempt));
  }
}

function send(path: string, { apiKey, body }: NotionRequest): Promise<Response> {
  return fetch(`${API}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Notion-Version": NOTION_VERSION,
      "Content-Type": "application/json",
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}

// ---------------------------------------------------------------------------
// Concurrency: a slot is held only while a request is in flight, never while waiting to retry.
// ---------------------------------------------------------------------------

let inFlight = 0;
const queue: Array<() => void> = [];

async function withSlot<T>(run: () => Promise<T>): Promise<T> {
  if (inFlight < MAX_CONCURRENT) inFlight++;
  else await new Promise<void>((resolve) => queue.push(resolve)); // the slot is handed over
  try {
    return await run();
  } finally {
    const next = queue.shift();
    if (next) next();
    else inFlight--;
  }
}

// ---------------------------------------------------------------------------
// Delays and errors
// ---------------------------------------------------------------------------

function backoff(attempt: number): number {
  return Math.min(BASE_DELAY_MS * 2 ** attempt, MAX_DELAY_MS);
}

/** Retry-After (seconds) when Notion sends it, exponential backoff otherwise. */
function retryDelay(res: Response, attempt: number): number {
  const seconds = Number(res.headers.get("Retry-After"));
  if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds * 1000, MAX_DELAY_MS);
  return backoff(attempt);
}

/** Notion's own message when the body is its JSON error, the start of the body otherwise. */
async function toError(res: Response): Promise<NotionApiError> {
  const text = await res.text().catch(() => "");
  let message: string | undefined;
  try {
    const parsed = JSON.parse(text) as { message?: unknown };
    if (typeof parsed.message === "string") message = parsed.message;
  } catch {
    // Not JSON: a gateway error page, for example.
  }
  const detail = message ?? (text.trim().slice(0, 200) || res.statusText);
  return new NotionApiError(
    detail ? `Notion API error ${res.status}: ${detail}` : `Notion API error ${res.status}`,
    res.status
  );
}
