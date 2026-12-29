import { describe, expect, it } from "vitest";
import {
  visitAudioReady,
  visitFramesReady,
  visitMediaFailed,
  visitPhotosReady,
  visitVisualFailed,
  visitVisualReady,
  type MediaJobSnapshot,
} from "./media-ready";

function asset(
  kind: string,
  jobs: MediaJobSnapshot["jobs"],
  parentAssetId: string | null = null,
): MediaJobSnapshot {
  return { kind, parentAssetId, jobs };
}

describe("visit media readiness", () => {
  it("starts once video audio and voice probe succeed, even if photos are still running", () => {
    expect(
      visitAudioReady([
        asset("VIDEO", [
          { stage: "PROBE", status: "SUCCEEDED" },
          { stage: "AUDIO", status: "SUCCEEDED" },
          { stage: "FRAMES", status: "PENDING" },
        ]),
        asset("PHOTO", [
          { stage: "PROBE", status: "PENDING" },
          { stage: "THUMBNAIL", status: "PENDING" },
        ]),
      ]),
    ).toBe(true);
  });

  it("waits while video audio is still extracting", () => {
    expect(
      visitAudioReady([
        asset("VIDEO", [
          { stage: "PROBE", status: "SUCCEEDED" },
          { stage: "AUDIO", status: "PENDING" },
        ]),
      ]),
    ).toBe(false);
  });

  it("treats a photo-only visit as audio-ready", () => {
    expect(
      visitAudioReady([
        asset("PHOTO", [
          { stage: "PROBE", status: "PENDING" },
          { stage: "THUMBNAIL", status: "PENDING" },
        ]),
      ]),
    ).toBe(true);
  });

  it("waits for frames and photos separately from audio", () => {
    const assets = [
      asset("VIDEO", [
        { stage: "AUDIO", status: "SUCCEEDED" },
        { stage: "FRAMES", status: "PENDING" },
      ]),
      asset("PHOTO", [
        { stage: "PROBE", status: "SUCCEEDED" },
        { stage: "THUMBNAIL", status: "PENDING" },
      ]),
    ];
    expect(visitFramesReady(assets)).toBe(false);
    expect(visitPhotosReady(assets)).toBe(false);
    expect(visitVisualReady(assets)).toBe(false);
    expect(visitMediaFailed(assets)).toBe(false);
    expect(
      visitMediaFailed([
        asset("VIDEO", [
          { stage: "AUDIO", status: "FAILED" },
          { stage: "FRAMES", status: "PENDING" },
        ]),
      ]),
    ).toBe(true);
    expect(
      visitFramesReady([
        asset("VIDEO", [
          { stage: "AUDIO", status: "SUCCEEDED" },
          { stage: "FRAMES", status: "SUCCEEDED" },
        ]),
      ]),
    ).toBe(true);
  });

  it("does not treat a pending frames retry as a visual failure", () => {
    const assets = [
      asset("VIDEO", [
        { stage: "AUDIO", status: "SUCCEEDED" },
        { stage: "FRAMES", status: "PENDING" },
      ]),
    ];
    expect(visitVisualFailed(assets)).toBe(false);
    expect(visitVisualReady(assets)).toBe(false);
    expect(visitMediaFailed(assets)).toBe(false);
  });

  it("treats an exhausted frames job as a visual failure", () => {
    expect(
      visitVisualFailed([
        asset("VIDEO", [
          { stage: "AUDIO", status: "SUCCEEDED" },
          { stage: "FRAMES", status: "FAILED" },
        ]),
      ]),
    ).toBe(true);
  });

  it("does not treat a photo-only visit as visually ready until photos finish", () => {
    expect(
      visitVisualReady([
        asset("PHOTO", [
          { stage: "PROBE", status: "SUCCEEDED" },
          { stage: "THUMBNAIL", status: "PENDING" },
        ]),
      ]),
    ).toBe(false);
    expect(
      visitVisualReady([
        asset("PHOTO", [
          { stage: "PROBE", status: "SUCCEEDED" },
          { stage: "THUMBNAIL", status: "SUCCEEDED" },
        ]),
      ]),
    ).toBe(true);
  });
});
