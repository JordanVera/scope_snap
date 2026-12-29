/** Trigger retries media three times. A checkpoint stays pending until the last attempt. */
export const mediaProcessAttempts = 3;

export function mediaCheckpointAfterFailure(input: {
  attempt: number;
  maxAttempts: number;
}): "PENDING" | "FAILED" {
  return input.attempt >= input.maxAttempts ? "FAILED" : "PENDING";
}
