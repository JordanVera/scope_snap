import { describe, expect, it } from "vitest";
import { groupEstimateByRoom, sumDecimalStrings } from "./room-estimate";

describe("exact decimal sums", () => {
  it("adds without float drift", () => {
    expect(sumDecimalStrings(["0.10", "0.20"])).toBe("0.30");
    expect(sumDecimalStrings(["9007199254740993.10", "0.01"])).toBe(
      "9007199254740993.11",
    );
  });

  it("aligns different scales and handles signs and whole numbers", () => {
    expect(sumDecimalStrings(["1", "0.5", "0.125"])).toBe("1.625");
    expect(sumDecimalStrings(["10.00", "-12.50"])).toBe("-2.50");
    expect(sumDecimalStrings(["2", "3"])).toBe("5");
    expect(sumDecimalStrings(["0.05", "-0.05"])).toBe("0.00");
  });

  it("returns null for nothing or for text that is not a decimal", () => {
    expect(sumDecimalStrings([])).toBeNull();
    expect(sumDecimalStrings(["1.00", "abc"])).toBeNull();
  });
});

describe("rooms in a draft", () => {
  const line = (
    id: string,
    sectionId: string,
    customerAmount: string | null,
    requiresReview = false,
  ) => ({
    id,
    sectionId,
    customerAmount,
    requiresReview,
  });

  it("groups lines under their room in section order and totals each room", () => {
    const groups = groupEstimateByRoom(
      [
        { id: "k", name: "Kitchen" },
        { id: "b", name: "Bath" },
      ],
      [line("1", "b", "100.00"), line("2", "k", "250.50"), line("3", "k", "49.50", true)],
    );
    expect(groups.map((group) => group.name)).toEqual(["Kitchen", "Bath"]);
    expect(groups[0]).toMatchObject({
      subtotal: "300.00",
      unpricedCount: 0,
      reviewCount: 1,
    });
    expect(groups[1]).toMatchObject({ subtotal: "100.00" });
  });

  it("counts lines without a price and leaves the subtotal null when none is priced", () => {
    const groups = groupEstimateByRoom(
      [{ id: "k", name: "Kitchen" }],
      [line("1", "k", null)],
    );
    expect(groups[0]).toMatchObject({ subtotal: null, unpricedCount: 1 });
  });

  it("keeps a line whose section is unknown instead of dropping it", () => {
    const groups = groupEstimateByRoom(
      [{ id: "k", name: "Kitchen" }],
      [line("1", "gone", "5.00")],
    );
    expect(groups.map((group) => group.name)).toEqual(["Other"]);
    expect(groups[0]?.lines).toHaveLength(1);
  });

  it("hides a room with no lines", () => {
    expect(groupEstimateByRoom([{ id: "k", name: "Kitchen" }], [])).toEqual([]);
  });

  it("keeps unapproved preview amounts out of the room subtotal", () => {
    const groups = groupEstimateByRoom(
      [{ id: "k", name: "Kitchen" }],
      [
        { ...line("1", "k", "100.00"), unapproved: false },
        { ...line("2", "k", "80.00"), unapproved: true },
      ],
    );
    expect(groups[0]).toMatchObject({ subtotal: "100.00", unpricedCount: 0 });
  });
});
