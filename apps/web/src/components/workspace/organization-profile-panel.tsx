"use client";

import { OrganizationProfile } from "@clerk/nextjs";
import { clerkAppearance } from "@/components/clerk-appearance";

export function OrganizationProfilePanel() {
  return (
    <OrganizationProfile
      appearance={{
        ...clerkAppearance,
        elements: {
          navbarButton__billing: { display: "none" },
          profileSection__organizationBilling: { display: "none" },
        },
      }}
    />
  );
}
