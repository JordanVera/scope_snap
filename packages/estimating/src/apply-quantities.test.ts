import { describe, expect, it } from "vitest";
import { applyRoomQuantity } from "./apply-quantities";

const room = {
  length: "12",
  width: "14",
  height: "8",
  unit: "ft",
  lengthOrigin: "STATED" as const,
  widthOrigin: "STATED" as const,
  heightOrigin: "STATED" as const,
};

describe("applyRoomQuantity", () => {
  it("gives flooring the floor area", () => {
    const applied = applyRoomQuantity({
      quantity: null,
      unit: null,
      origin: "MISSING",
      requiresReview: true,
      surface: "floor",
      title: "Install the flooring",
      room,
    });
    expect(applied).toMatchObject({ quantity: "168", unit: "SF", origin: "DERIVED", requiresReview: false });
  });

  it("gives base the floor perimeter", () => {
    const applied = applyRoomQuantity({
      quantity: null,
      unit: "LF",
      origin: "MISSING",
      requiresReview: true,
      surface: null,
      title: "Replace the baseboard",
      room,
    });
    expect(applied).toMatchObject({ quantity: "52", unit: "LF", origin: "DERIVED" });
  });

  it("gives wall paint the gross wall area", () => {
    const applied = applyRoomQuantity({
      quantity: null,
      unit: null,
      origin: "MISSING",
      requiresReview: true,
      surface: "walls",
      title: "Paint the walls",
      room,
    });
    expect(applied.quantity).toBe("416");
  });

  it("does not overwrite a spoken square-foot quantity", () => {
    const applied = applyRoomQuantity({
      quantity: "400",
      unit: "sq ft",
      origin: "STATED",
      requiresReview: false,
      surface: "floor",
      title: "Install the flooring",
      room,
    });
    expect(applied.quantity).toBe("400");
    expect(applied.origin).toBe("STATED");
  });

  it("gives ceiling paint the ceiling area when the surface is missing", () => {
    const applied = applyRoomQuantity({
      quantity: null,
      unit: null,
      origin: "MISSING",
      requiresReview: true,
      surface: null,
      title: "Paint ceilings",
      room,
    });
    expect(applied).toMatchObject({ quantity: "168", unit: "SF", surface: "ceiling" });
  });

  it("does not turn door or window trim into wall area", () => {
    const door = applyRoomQuantity({
      quantity: null,
      unit: "doors",
      origin: "MISSING",
      requiresReview: true,
      surface: null,
      title: "Paint door trim",
      room,
    });
    const window = applyRoomQuantity({
      quantity: null,
      unit: "LF",
      origin: "MISSING",
      requiresReview: true,
      surface: null,
      title: "Paint window trim",
      room,
    });
    expect(door.quantity).toBeNull();
    expect(door.surface).toBe("count");
    expect(window.quantity).toBeNull();
    expect(window.surface).toBe("count");
  });

  it("clears a derived quantity when the line is a count", () => {
    const applied = applyRoomQuantity({
      quantity: "416",
      unit: "SF",
      origin: "DERIVED",
      requiresReview: false,
      surface: "count",
      title: "Paint door trim",
      room,
    });
    expect(applied.quantity).toBeNull();
    expect(applied.origin).toBe("MISSING");
  });

  it("keeps a labeled estimated count for review", () => {
    const applied = applyRoomQuantity({
      quantity: "2",
      unit: "ea",
      origin: "ESTIMATED",
      requiresReview: true,
      surface: "count",
      title: "Paint door trim",
      room,
    });
    expect(applied).toMatchObject({
      quantity: "2",
      origin: "ESTIMATED",
      requiresReview: true,
    });
  });

  it("does not invent a door count from room size", () => {
    const applied = applyRoomQuantity({
      quantity: null,
      unit: "ea",
      origin: "MISSING",
      requiresReview: true,
      surface: "count",
      title: "Replace the door",
      room,
    });
    expect(applied.quantity).toBeNull();
    expect(applied.origin).toBe("MISSING");
  });

  it("marks a quantity estimated when height was estimated", () => {
    const applied = applyRoomQuantity({
      quantity: null,
      unit: null,
      origin: "MISSING",
      requiresReview: true,
      surface: "walls",
      title: "Paint the walls",
      room: { ...room, heightOrigin: "ESTIMATED" },
    });
    expect(applied.origin).toBe("ESTIMATED");
    expect(applied.requiresReview).toBe(true);
    expect(applied.quantity).toBe("416");
  });
});
