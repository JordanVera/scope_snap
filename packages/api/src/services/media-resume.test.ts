import { describe, expect, it } from "vitest";
import { processingResumeAfterMs, shouldResumeProcessing } from "./media";

describe("shouldResumeProcessing", () => {
  const now = 1_000_000;

  it("requeues pending jobs that no worker has touched", () => {
    expect(
      shouldResumeProcessing({
        statuses: ["PENDING", "PENDING"],
        touchedAt: now - processingResumeAfterMs,
        now,
      }),
    ).toBe(true);
  });

  it("leaves a job alone while a worker is still within the stale window", () => {
    expect(
      shouldResumeProcessing({
        statuses: ["PENDING", "SUCCEEDED"],
        touchedAt: now - 10_000,
        now,
      }),
    ).toBe(false);
  });

  it("does not requeue succeeded or failed checkpoints", () => {
    expect(
      shouldResumeProcessing({
        statuses: ["SUCCEEDED", "SUCCEEDED"],
        touchedAt: 0,
        now,
      }),
    ).toBe(false);
    expect(
      shouldResumeProcessing({
        statuses: ["FAILED", "PENDING"],
        touchedAt: 0,
        now,
      }),
    ).toBe(false);
  });
});
