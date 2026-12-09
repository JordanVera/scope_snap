import Link from "next/link";

export default function HomePage() {
  const clerkReady = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);

  return (
    <main className="mx-auto grid max-w-6xl gap-16 px-6 py-16 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
      <section>
        <p className="text-primary text-sm tracking-[0.2em] uppercase">Construction estimating</p>
        <h1 className="mt-4 max-w-xl text-5xl leading-[1.05] font-medium tracking-tight">
          Walk it. Capture it. Quote it.
        </h1>
        <p className="text-muted mt-6 max-w-lg text-lg leading-relaxed">
          ScopeSnap is the path from a property walkthrough to a company-priced estimate.
          The contractor stays in control. Suggested work is not a charge until someone
          approves it.
        </p>
        <p className="text-foreground mt-8 text-sm">Less paperwork. More building.</p>
        <div className="mt-10 flex flex-wrap gap-3">
          {clerkReady ? (
            <Link
              href="/sign-up"
              className="bg-primary text-primary-foreground inline-flex min-h-12 items-center rounded-md px-5 text-sm"
            >
              Create account
            </Link>
          ) : (
            <p className="border-border text-muted max-w-md rounded-md border px-4 py-3 text-sm">
              Clerk keys are not configured. The site runs, and sign-in stays unavailable
              until <span className="numeric">NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY</span> and{" "}
              <span className="numeric">CLERK_SECRET_KEY</span> are set. Nothing here pretends
              you are signed in.
            </p>
          )}
          <Link
            href="/app"
            className="border-border inline-flex min-h-12 items-center rounded-md border px-5 text-sm"
          >
            Contractor shell
          </Link>
        </div>
      </section>

      <section
        aria-label="Walkthrough becoming an estimate"
        className="border-border bg-surface rounded-md border p-4"
      >
        <div className="border-border text-frost relative flex aspect-[4/5] flex-col overflow-hidden rounded-sm border bg-obsidian">
          <div className="flex items-center justify-between px-4 pt-4 text-xs">
            <span className="text-recording">REC</span>
            <span className="numeric text-frost">00:14:22</span>
          </div>
          <div className="mx-8 mt-4 min-h-16 flex-1 border border-white/15" />
          <p className="text-frost/80 px-6 py-4 text-sm leading-relaxed">
            “Remove the vinyl and install LVP. Quartz tops. New backsplash.”
          </p>
          <div className="bg-charcoal/95 space-y-2 p-4">
            <div className="flex items-baseline justify-between gap-4 text-sm">
              <span>Remove floating floor</span>
              <span className="numeric text-muted">needs quantity</span>
            </div>
            <div className="flex items-baseline justify-between gap-4 text-sm">
              <span>Install luxury vinyl plank</span>
              <span className="numeric text-muted">price book</span>
            </div>
            <div className="flex items-baseline justify-between gap-4 text-sm">
              <span>Quartz allowance</span>
              <span className="numeric text-warning">suggestion</span>
            </div>
          </div>
        </div>
        <p className="text-muted mt-3 text-xs">
          Illustration of the product idea. Capture, pricing, and proposals are not running
          in this build.
        </p>
      </section>
    </main>
  );
}
