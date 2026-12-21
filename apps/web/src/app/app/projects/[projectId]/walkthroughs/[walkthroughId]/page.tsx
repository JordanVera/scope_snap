import { notFound } from "next/navigation";
import { TRPCError } from "@trpc/server";
import { ScopeReviewPanel } from "@/components/workspace/scope-review";
import { loadWorkspace } from "@/server/caller";

export default async function WalkthroughScopePage({
  params,
}: {
  params: Promise<{ projectId: string; walkthroughId: string }>;
}) {
  const { walkthroughId } = await params;
  const loaded = await loadWorkspace();
  if (!loaded.mirrored || !loaded.workspace) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-16">
        <p className="text-muted">Signed in. Membership has not been mirrored yet.</p>
      </main>
    );
  }

  try {
    const review = await loaded.caller.scope.review({ walkthroughId });
    return (
      <main className="mx-auto max-w-3xl px-6 py-16">
        <ScopeReviewPanel review={review} />
      </main>
    );
  } catch (error) {
    if (error instanceof TRPCError && error.code === "NOT_FOUND") {
      notFound();
    }
    throw error;
  }
}
