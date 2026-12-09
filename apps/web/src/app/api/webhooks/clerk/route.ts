import { verifyWebhook } from "@clerk/nextjs/webhooks";
import {
  deleteMembership,
  upsertMembership,
  upsertOrganization,
  upsertUser,
} from "@scopesnap/api/identity";
import type { NextRequest } from "next/server";

function displayName(first: string | null | undefined, last: string | null | undefined) {
  const name = [first, last].filter(Boolean).join(" ").trim();
  return name.length > 0 ? name : null;
}

export async function POST(request: NextRequest) {
  let event: Awaited<ReturnType<typeof verifyWebhook>>;
  try {
    event = await verifyWebhook(request);
  } catch (error) {
    console.error("Clerk webhook verification failed", error instanceof Error ? error.name : "error");
    return new Response("Verification failed", { status: 400 });
  }

  try {
    if (event.type === "user.created" || event.type === "user.updated") {
      const email = event.data.email_addresses[0]?.email_address;
      if (email) {
        await upsertUser({
          clerkUserId: event.data.id,
          email,
          displayName: displayName(event.data.first_name, event.data.last_name),
        });
      }
    }

    if (event.type === "organization.created" || event.type === "organization.updated") {
      await upsertOrganization({
        clerkOrganizationId: event.data.id,
        name: event.data.name,
        slug: event.data.slug,
      });
    }

    if (
      event.type === "organizationMembership.created" ||
      event.type === "organizationMembership.updated"
    ) {
      const email = event.data.public_user_data.identifier;
      await upsertMembership({
        clerkUserId: event.data.public_user_data.user_id,
        clerkOrganizationId: event.data.organization.id,
        clerkRole: event.data.role,
        email: email ?? `${event.data.public_user_data.user_id}@members.scopesnap.invalid`,
        displayName: displayName(
          event.data.public_user_data.first_name,
          event.data.public_user_data.last_name,
        ),
        organizationName: event.data.organization.name,
        organizationSlug: event.data.organization.slug ?? event.data.organization.id,
      });
    }

    if (event.type === "organizationMembership.deleted") {
      await deleteMembership({
        clerkUserId: event.data.public_user_data.user_id,
        clerkOrganizationId: event.data.organization.id,
      });
    }
  } catch (error) {
    console.error("Clerk webhook sync failed", error instanceof Error ? error.name : "error");
    return new Response("Sync failed", { status: 500 });
  }

  return new Response("OK", { status: 200 });
}
