import { describe, expect, it } from "vitest";
import {
  formatPropertyAddress,
  resolveRateLocation,
} from "./regional-rates";

describe("rate location", () => {
  it("uses the property address when it is real", () => {
    expect(
      resolveRateLocation(
        {
          line1: "38220 Bonnie Lake Drive South",
          city: "Hempstead",
          region: "TX",
          postalCode: "77445",
        },
        { serviceCity: "Houston", serviceRegion: "TX", servicePostalCode: "77082" },
      ),
    ).toEqual({ locality: "Hempstead, TX, 77445", source: "property" });
  });

  it("falls back to the company service area for a draft placeholder address", () => {
    expect(
      resolveRateLocation(
        {
          line1: "Address to be added",
          city: "",
          region: "",
          postalCode: "",
        },
        { serviceCity: "Houston", serviceRegion: "TX", servicePostalCode: "77082" },
      ),
    ).toEqual({ locality: "Houston, TX, 77082", source: "service_area" });
    expect(
      formatPropertyAddress({
        line1: "Address to be added",
        line2: null,
        city: "",
        region: "",
        postalCode: "",
      }),
    ).toBe("");
  });
});
