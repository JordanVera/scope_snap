export const entitlementKeys = [
  "team_members",
  "walkthrough_processing",
  "ai_processing",
  "media_storage",
  "projects",
  "proposal_branding",
  "integrations",
  "advanced_estimating",
] as const;

export type EntitlementKey = (typeof entitlementKeys)[number];

/**
 * Pilot access until Stripe exists. This is not a priced plan and must not be
 * displayed as a charge. Feature code asks for a key, never a plan name.
 */
const pilotGrant: Record<EntitlementKey, true> = {
  team_members: true,
  walkthrough_processing: true,
  ai_processing: true,
  media_storage: true,
  projects: true,
  proposal_branding: true,
  integrations: true,
  advanced_estimating: true,
};

export function hasEntitlement(_organizationId: string, key: EntitlementKey): boolean {
  return pilotGrant[key];
}
