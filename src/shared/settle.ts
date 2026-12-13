/**
 * Runs `fn` once calls have stopped for `wait` ms, and at least every `maxWait` ms
 * while they keep coming.
 *
 * Game pages never stop changing (timers, video tiles), so a plain debounce could wait
 * forever; `maxWait` guarantees the scrape still happens (#17).
 */
export function whenSettled(
  fn: () => void,
  { wait, maxWait }: { wait: number; maxWait: number }
): () => void {
  let waitTimer: ReturnType<typeof setTimeout> | undefined;
  let maxTimer: ReturnType<typeof setTimeout> | undefined;

  function flush() {
    clearTimeout(waitTimer);
    clearTimeout(maxTimer);
    waitTimer = undefined;
    maxTimer = undefined;
    fn();
  }

  return () => {
    clearTimeout(waitTimer);
    waitTimer = setTimeout(flush, wait);
    maxTimer ??= setTimeout(flush, maxWait);
  };
}
