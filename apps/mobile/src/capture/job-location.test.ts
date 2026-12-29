import { describe, expect, it } from "vitest";
import {
  formatJobAddress,
  jobAddressFromGeocode,
  jobAddressIsReal,
  jobDisplayName,
} from "./job-location";

describe("job address", () => {
  it("formats reverse-geocode parts into a street address", () => {
    const address = jobAddressFromGeocode({
      streetNumber: "12",
      street: "Oak Street",
      city: "Austin",
      region: "TX",
      postalCode: "78701",
    });
    expect(address).toEqual({
      line1: "12 Oak Street",
      city: "Austin",
      region: "TX",
      postalCode: "78701",
    });
    expect(formatJobAddress(address)).toBe("12 Oak Street, Austin, TX, 78701");
    expect(jobAddressIsReal(address)).toBe(true);
  });

  it("keeps a locality when the street is missing", () => {
    const address = jobAddressFromGeocode({
      city: "Austin",
      region: "TX",
    });
    expect(formatJobAddress(address)).toBe("Austin, TX");
    expect(jobAddressIsReal(address)).toBe(true);
  });

  it("treats a missing geocode as no address so capture can still start", () => {
    expect(jobAddressFromGeocode(null)).toBeNull();
    expect(jobAddressIsReal(null)).toBe(false);
    expect(jobDisplayName("Address pending", "Walkthrough Dec 20, 3:41 PM")).toBe(
      "Walkthrough Dec 20, 3:41 PM",
    );
    expect(jobDisplayName("12 Oak Street, Austin, TX", "12 Oak Street, Austin, TX")).toBe(
      "12 Oak Street, Austin, TX",
    );
  });
});
