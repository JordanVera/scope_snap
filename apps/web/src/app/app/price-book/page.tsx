import { TRPCError } from "@trpc/server";
import { PriceBookPanel } from "@/components/workspace/price-book-panel";
import { loadWorkspace } from "@/server/caller";

export default async function PriceBookPage() {
  const loaded = await loadWorkspace();
  if (!loaded.mirrored || !loaded.workspace) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-16">
        <h1 className="text-4xl font-semibold">Price book</h1>
        <p className="text-muted mt-4">Signed in. Membership has not been mirrored yet.</p>
      </main>
    );
  }

  try {
    const book = await loaded.caller.priceBook.current();
    return (
      <main className="mx-auto max-w-3xl px-6 py-16">
        <p className="text-primary text-sm tracking-[0.18em] uppercase">Workspace</p>
        <h1 className="mt-3 text-4xl font-semibold">Price book</h1>
        <PriceBookPanel book={book} />
      </main>
    );
  } catch (error) {
    if (error instanceof TRPCError && error.code === "FORBIDDEN") {
      return (
        <main className="mx-auto max-w-3xl px-6 py-16">
          <h1 className="text-4xl font-semibold">Price book</h1>
          <p className="text-muted mt-4">Your role cannot open the price book.</p>
        </main>
      );
    }
    throw error;
  }
}
