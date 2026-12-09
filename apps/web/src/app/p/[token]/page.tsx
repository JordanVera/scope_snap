import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Proposal",
  robots: { index: false, follow: false },
};

export default async function ProposalPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const length = token.length;

  return (
    <main className="mx-auto max-w-xl px-6 py-20">
      <h1 className="text-3xl font-semibold">Proposal portal</h1>
      <p className="text-muted mt-4 text-sm leading-relaxed">
        Customer proposals are planned for Phase 7. This route is separate from the
        contractor app and does not load company data. Token length received:{" "}
        <span className="numeric">{length}</span>.
      </p>
    </main>
  );
}
