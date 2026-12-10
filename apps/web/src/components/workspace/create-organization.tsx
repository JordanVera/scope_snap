"use client";

import { CreateOrganization } from "@clerk/nextjs";
import { clerkAppearance } from "@/components/clerk-appearance";

export function CreateOrganizationPanel() {
  return (
    <div className="mx-auto max-w-lg px-6 py-16">
      <p className="text-primary text-sm tracking-[0.18em] uppercase">Workspace</p>
      <h1 className="mt-3 text-4xl font-semibold">Create your company</h1>
      <p className="text-muted mt-4 text-base leading-relaxed">
        ScopeSnap keeps each company’s customers and projects separate. Create the company you
        estimate for, then you can add a project.
      </p>
      <div className="mt-8">
        <CreateOrganization appearance={clerkAppearance} afterCreateOrganizationUrl="/app" />
      </div>
    </div>
  );
}
