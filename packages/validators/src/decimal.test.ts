import { describe, expect, it } from "vitest";
import { decimalStringSchema } from "./index";

describe("decimalStringSchema", () => {
  it("accepts money-shaped strings and rejects floats written in scientific form", () => {
    expect(decimalStringSchema.safeParse("1333.3333").success).toBe(true);
    expect(decimalStringSchema.safeParse("0.0825").success).toBe(true);
    expect(decimalStringSchema.safeParse("1e2").success).toBe(false);
    expect(decimalStringSchema.safeParse("12.5.0").success).toBe(false);
  });
});
