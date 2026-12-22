import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const dir = path.dirname(fileURLToPath(import.meta.url));

function source(name: string): string {
  return readFileSync(path.join(dir, name), "utf8");
}

describe("unattended review flow", () => {
  it("does not render room editing on review or the recorder", () => {
    const review = source("review-screen.tsx");
    const recorder = source("recorder.tsx");
    const tools = source("recorder-presenter.tsx");
    expect(review).not.toMatch(/RoomConfirmation|Save rooms/);
    expect(recorder).not.toMatch(/No room selected|Save rooms/);
    expect(tools).not.toMatch(/Room tool|onRoom|panel: "room"/);
    expect(review).toMatch(/Generate scope/);
    expect(review).toMatch(/ScopeApprovalList/);
  });
});
