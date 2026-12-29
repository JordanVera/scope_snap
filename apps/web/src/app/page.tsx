import Link from "next/link";

export default function HomePage() {
  const clerkReady = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);

  return (
    <main className="mx-auto grid max-w-6xl gap-16 px-6 py-16 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
      <section>
        <h1 className="max-w-xl text-5xl leading-tight font-semibold">
          Capture. Estimate. Propose. Win.
        </h1>
        <p className="text-muted mt-6 max-w-lg text-lg leading-relaxed">
          ScopeSnap is an AI-powered estimating platform for residential and commercial
          general contractors—built to capture the job, price it accurately, and close faster.
        </p>
        <p className="text-foreground mt-4 max-w-lg text-sm leading-relaxed">
          A walkthrough produces a draft estimate you can edit before you save it.
        </p>
        <div className="mt-10 flex flex-wrap gap-3">
          {clerkReady ? (
            <Link
              href="/sign-up"
              className="bg-primary text-primary-foreground hover:bg-primary-hover inline-flex min-h-12 items-center rounded-md px-5 text-sm font-medium"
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
            className="border-border hover:bg-surface inline-flex min-h-12 items-center rounded-md border px-5 text-sm"
          >
            Open workspace
          </Link>
        </div>
      </section>

      <section
        aria-label="Walkthrough becoming an estimate"
        className="border-border bg-surface rounded-md border p-4"
      >
        <div className="border-border text-foreground relative flex aspect-[4/5] flex-col overflow-hidden rounded-sm border bg-background">
          <div className="flex items-center justify-between px-4 pt-4 text-xs">
            <span className="text-recording">REC</span>
            <span className="numeric text-foreground">00:14:22</span>
          </div>
          <div className="border-border mx-8 mt-4 min-h-16 flex-1 border" />
          <p className="text-foreground/80 px-6 py-4 text-sm leading-relaxed">
            “Remove the vinyl and install LVP. Quartz tops. New backsplash.”
          </p>
          <div className="bg-surface-2/95 space-y-2 p-4">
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
