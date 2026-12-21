import { OrganizationSwitcher, UserButton } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { Suspense } from "react";
import { Lockup } from "@/components/logo";
import { CreateOrganizationPanel } from "@/components/workspace/create-organization";

export const dynamic = "force-dynamic";

export default async function ContractorLayout({ children }: { children: React.ReactNode }) {
  const configured = Boolean(
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY,
  );

  if (!configured) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-16">
        <h1 className="text-4xl font-semibold">Clerk is not configured</h1>
        <p className="text-muted mt-4 max-w-xl text-base leading-relaxed">
          Set the publishable key and secret before using the workspace. Protected API calls stay
          rejected.
        </p>
      </main>
    );
  }

  const session = await auth({ acceptsToken: "session_token" });

  return (
    <div>
      <header className="border-border flex flex-wrap items-center justify-between gap-4 border-b px-6 py-4">
        <div className="flex flex-wrap items-center gap-6">
          <Link href="/app" className="inline-flex min-h-12 items-center">
            <Lockup />
          </Link>
          <nav className="flex items-center gap-4 text-sm">
            <Link href="/app" className="text-foreground inline-flex min-h-12 items-center">
              Projects
            </Link>
            <Link href="/app/workspace" className="text-foreground inline-flex min-h-12 items-center">
              Workspace
            </Link>
            <Link href="/app/price-book" className="text-foreground inline-flex min-h-12 items-center">
              Price book
            </Link>
          </nav>
        </div>
        <div className="flex items-center gap-3">
          <Suspense>
            <OrganizationSwitcher hidePersonal />
            <UserButton />
          </Suspense>
          <Link href="/" className="text-muted inline-flex min-h-12 items-center text-sm">
            Product site
          </Link>
        </div>
      </header>
      {session.orgId ? children : <CreateOrganizationPanel />}
    </div>
  );
}
