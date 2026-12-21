import { describe, expect, it } from "vitest";
import { formatElapsed, recorderPresentation } from "./recorder-state";

describe("recorder presentation", () => {
  it("uses picture mode only for idle photo capture, not while video is active", () => {
    expect(recorderPresentation("idle")).toEqual({
      kind: "controls",
      cameraMode: "picture",
      mode: "idle",
    });
    expect(recorderPresentation("video")).toEqual({
      kind: "controls",
      cameraMode: "video",
      mode: "video",
    });
    expect(recorderPresentation("voice")).toEqual({
      kind: "controls",
      cameraMode: "picture",
      mode: "voice",
    });
  });

  it("does not offer live controls before recording has started", () => {
    expect(recorderPresentation("armingVideo")).toMatchObject({
      kind: "setup",
      cameraMode: "video",
    });
    expect(recorderPresentation("startingVideo")).toMatchObject({
      kind: "setup",
      cameraMode: "video",
    });
    expect(recorderPresentation("startingVoice")).toMatchObject({
      kind: "busy",
      cameraMode: "picture",
    });
  });

  it("keeps the active camera binding while stopping and committing", () => {
    expect(recorderPresentation("stoppingVideo")).toMatchObject({
      kind: "busy",
      cameraMode: "video",
    });
    expect(recorderPresentation("savingVideo")).toMatchObject({
      kind: "busy",
      cameraMode: "video",
    });
    expect(recorderPresentation("savingPhoto")).toMatchObject({
      kind: "busy",
      cameraMode: "picture",
    });
    expect(recorderPresentation("savingVoice")).toMatchObject({
      kind: "busy",
      cameraMode: "picture",
    });
  });

  it("formats elapsed whole seconds without wrapping longer recordings", () => {
    expect(formatElapsed(0)).toBe("00:00");
    expect(formatElapsed(59.99)).toBe("00:59");
    expect(formatElapsed(60)).toBe("01:00");
    expect(formatElapsed(3601)).toBe("60:01");
  });
});
