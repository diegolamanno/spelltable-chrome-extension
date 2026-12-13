import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { whenSettled } from "./settle";

describe("whenSettled", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("runs once after calls stop for `wait` ms", () => {
    const fn = vi.fn();
    const run = whenSettled(fn, { wait: 300, maxWait: 2000 });
    run();
    vi.advanceTimersByTime(100);
    run();
    vi.advanceTimersByTime(299);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("still runs every `maxWait` ms when calls never stop", () => {
    const fn = vi.fn();
    const run = whenSettled(fn, { wait: 300, maxWait: 2000 });
    for (let t = 0; t < 5000; t += 50) {
      run();
      vi.advanceTimersByTime(50);
    }
    // Calls at 0..4950 ms, every 50 ms: forced runs at 2000 and 4000.
    expect(fn).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(300);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("does nothing when never called", () => {
    const fn = vi.fn();
    whenSettled(fn, { wait: 300, maxWait: 2000 });
    vi.advanceTimersByTime(10_000);
    expect(fn).not.toHaveBeenCalled();
  });

  it("starts a fresh window after each run", () => {
    const fn = vi.fn();
    const run = whenSettled(fn, { wait: 300, maxWait: 2000 });
    run();
    vi.advanceTimersByTime(300);
    run();
    vi.advanceTimersByTime(300);
    expect(fn).toHaveBeenCalledTimes(2);
  });
});
