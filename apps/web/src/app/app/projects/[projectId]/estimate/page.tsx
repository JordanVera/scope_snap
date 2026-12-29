import Link from "next/link";
import { notFound } from "next/navigation";
import { TRPCError } from "@trpc/server";
import { EstimateEditor } from "@/components/workspace/estimate-editor";
import { loadWorkspace } from "@/server/caller";

export default async function EstimatePage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ version?: string }>;
}) {
  const { projectId } = await params;
  const { version } = await searchParams;
  const loaded = await loadWorkspace();
  if (!loaded.mirrored || !loaded.workspace) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-16">
        <p className="text-muted">Signed in. Membership has not been mirrored yet.</p>
      </main>
    );
  }

  try {
    const [estimate, book] = await Promise.all([
      loaded.caller.estimates.forProject({ projectId, versionId: version }),
      loaded.caller.priceBook.current(),
    ]);
    return (
      <main className="mx-auto max-w-3xl px-6 py-16">
        <Link href={`/app/projects/${projectId}`} className="text-primary inline-flex min-h-12 items-center text-sm">
          Project
        </Link>
        <p className="text-primary mt-4 text-sm tracking-[0.18em] uppercase">Estimate</p>
        <h1 className="mt-3 text-4xl font-semibold">Draft and versions</h1>
        <p className="text-muted mt-4 max-w-xl text-sm leading-relaxed">
          Totals come from the server. Saving a version freezes those numbers. Edit, remove, or reprice
          draft lines here. Refresh prices opens the current book on the draft and leaves saved versions as they were.
        </p>
        <EstimateEditor
          projectId={projectId}
          estimate={estimate}
          items={book.items.map((item) => ({
            id: item.id,
            name: item.name,
            unitPrice: item.unitPrice,
            unitCost: item.unitCost,
          }))}
        />
      </main>
    );
  } catch (error) {
    if (error instanceof TRPCError && error.code === "NOT_FOUND") {
      notFound();
    }
    if (error instanceof TRPCError && error.code === "FORBIDDEN") {
      return (
        <main className="mx-auto max-w-3xl px-6 py-16">
          <h1 className="text-4xl font-semibold">Estimate</h1>
          <p className="text-muted mt-4">An estimator reviews the priced draft. This role cannot open it.</p>
        </main>
      );
    }
    throw error;
  }
}
