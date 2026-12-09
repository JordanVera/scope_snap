import { auth } from "@clerk/nextjs/server";
import Link from "next/link";

export default async function ContractorHomePage() {
  const configured = Boolean(
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY,
  );
  const session = configured ? await auth() : null;

  return (
    <main className="mx-auto max-w-3xl px-6 py-16">
      <p className="text-primary text-sm tracking-[0.18em] uppercase">Workspace</p>
      <h1 className="mt-3 text-4xl font-medium tracking-tight">Contractor shell</h1>
      <p className="text-muted mt-4 max-w-xl text-base leading-relaxed">
        Projects, estimates, and the price book arrive in later phases. This screen confirms
        the authenticated app route.
      </p>
      <dl className="border-border mt-10 grid gap-4 border-t pt-6 text-sm">
        <div className="flex justify-between gap-6">
          <dt className="text-muted">Signed in</dt>
          <dd className="numeric">{session?.userId ? "Yes" : "No"}</dd>
        </div>
        <div className="flex justify-between gap-6">
          <dt className="text-muted">Active organization</dt>
          <dd className="numeric">{session?.orgId ?? "None"}</dd>
        </div>
      </dl>
      <Link href="/" className="text-primary mt-10 inline-block text-sm">
        Back to the product site
      </Link>
    </main>
  );
}
