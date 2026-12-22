import { roleHasPermission } from "@scopesnap/auth";
import { organizationRoles, type OrganizationRole } from "@scopesnap/domain";
import { decimalStringSchema } from "@scopesnap/validators";

export const measurementUnits = ["ft", "in", "sq ft", "m", "count"] as const;

export type MeasurementUnit = (typeof measurementUnits)[number];

export type SegmentLocation = "cache" | "document";

const roles: readonly string[] = organizationRoles;

export function isKnownRole(role: string): role is OrganizationRole {
  return roles.includes(role);
}

/** Missing or unknown roles stay closed. Viewers do not record. */
export function canCapture(role: string | null): boolean {
  if (!role || !isKnownRole(role)) {
    return false;
  }
  return roleHasPermission(role, "walkthrough:capture");
}

export function canEditEstimate(role: string | null): boolean {
  return Boolean(role && isKnownRole(role) && roleHasPermission(role, "estimate:edit"));
}

/** One-tap capture starts a draft project, which the server only allows for roles that can create projects. */
export function canCreateProject(role: string | null): boolean {
  if (!role || !isKnownRole(role)) {
    return false;
  }
  return roleHasPermission(role, "project:create");
}

const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/**
 * The name of a project made by one-tap capture. A label the person typed wins. Otherwise the
 * name is the local date and time, so the project is easy to find and rename later.
 */
export function draftProjectName(label: string | null, when: Date): string {
  const typed = (label ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (typed) {
    return typed;
  }
  const hours = when.getHours();
  const minutes = String(when.getMinutes()).padStart(2, "0");
  const clock = `${hours % 12 === 0 ? 12 : hours % 12}:${minutes} ${hours < 12 ? "AM" : "PM"}`;
  return `Walkthrough ${monthNames[when.getMonth()]} ${when.getDate()}, ${clock}`;
}

export function isCachePath(path: string): boolean {
  return (
    path.includes("/Caches/") ||
    path.includes("/cache/") ||
    path.startsWith("cache:")
  );
}

/** A saved segment is a relative document-directory path, never a camera cache URI. */
export function isDocumentRelativePath(path: string): boolean {
  return path.startsWith("walkthroughs/") && !path.includes("://") && !isCachePath(path);
}

export function segmentSaved(input: { path: string; committed: boolean }): boolean {
  return input.committed && isDocumentRelativePath(input.path) && !isCachePath(input.path);
}

/** A still requested while video is recording is a bookmark. The camera is not asked for a photo. */
export function stillIntent(recording: boolean): "bookmark" | "photo" {
  return recording ? "bookmark" : "photo";
}

export function measurementAccepted(value: string): boolean {
  return decimalStringSchema.safeParse(value).success;
}

export function isMeasurementUnit(value: string): value is MeasurementUnit {
  return (measurementUnits as readonly string[]).includes(value);
}

export function recoverWalkthrough(input: {
  status: "recording" | "review";
  committedSegmentIds: readonly string[];
  unfinishedFile: boolean;
}): {
  status: "review";
  interrupted: boolean;
  keptSegmentIds: readonly string[];
  keptUnfinishedFile: false;
} {
  return {
    status: "review",
    interrupted: input.status === "recording",
    keptSegmentIds: input.committedSegmentIds,
    keptUnfinishedFile: false,
  };
}
