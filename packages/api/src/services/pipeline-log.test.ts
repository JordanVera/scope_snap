import { describe, expect, it } from "vitest";
import { pipelineLogPayload, sanitizePipelineLog } from "./pipeline-log";

describe("pipeline logs", () => {
  it("keeps operational fields and drops forbidden ones", () => {
    const clean = sanitizePipelineLog({
      organizationId: "org",
      walkthroughId: "walk",
      stage: "rooms",
      roomNames: ["Kitchen", "Bath"],
      detectedCount: 2,
      transcript: "now entering the kitchen",
      transcriptText: "secret speech",
      email: "owner@example.test",
      address: "1 Main",
      token: "abc",
      objectKey: "org/walk/video.mp4",
      signedUrl: "https://example.test/signed",
      unitPrice: "250.00",
      total: "500.00",
      note: "replace the vanity",
    });
    expect(clean).toEqual({
      organizationId: "org",
      walkthroughId: "walk",
      stage: "rooms",
      roomNames: ["Kitchen", "Bath"],
      detectedCount: 2,
    });
    expect(JSON.stringify(clean)).not.toMatch(
      /entering|example\.test|Main|250|500|vanity/i,
    );
  });

  it("puts the event name on the payload", () => {
    expect(
      pipelineLogPayload("scope.rooms.result", { walkthroughId: "walk", mock: true }),
    ).toEqual({
      event: "scope.rooms.result",
      walkthroughId: "walk",
      mock: true,
    });
  });

  it("drops transcript text from a rooms or media log payload", () => {
    const rooms = pipelineLogPayload("scope.rooms.result", {
      walkthroughId: "walk",
      roomNames: ["Kitchen"],
      transcript: "now entering the kitchen",
      transcriptText: "now entering the kitchen",
    });
    const media = pipelineLogPayload("media.frames.succeed", {
      walkthroughId: "walk",
      sampledCount: 8,
      originalText: "now entering the kitchen",
    });
    expect(JSON.stringify(rooms)).not.toMatch(/entering the kitchen/i);
    expect(JSON.stringify(media)).not.toMatch(/entering the kitchen/i);
    expect(rooms.roomNames).toEqual(["Kitchen"]);
    expect(media.sampledCount).toBe(8);
  });
});
