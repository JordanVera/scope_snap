import type { Prisma } from "@scopesnap/db";

type WalkthroughKey = { organizationId: string; walkthroughId: string };

/** Serialize publishers with deletion, which updates this same walkthrough row. */
export async function lockEvidenceRevision(
  tx: Prisma.TransactionClient,
  input: WalkthroughKey,
) {
  const [row] = await tx.$queryRaw<
    {
      evidenceRevision: number;
      processedEvidenceRevision: number;
      projectId: string;
      status: string;
    }[]
  >`
    SELECT "evidenceRevision", "processedEvidenceRevision", "projectId", "status"
    FROM "Walkthrough"
    WHERE "id" = ${input.walkthroughId}::uuid AND "organizationId" = ${input.organizationId}::uuid
    FOR UPDATE
  `;
  return row;
}

/** Keep the citation pointer for audit, but never treat it as available evidence. */
export const deletedEvidenceCite = {
  OR: [
    { evidenceReference: { deletedAt: { not: null } } },
    { evidenceReference: { mediaAsset: { deletedAt: { not: null } } } },
    { transcriptSegment: { transcript: { mediaAsset: { deletedAt: { not: null } } } } },
  ],
} satisfies Prisma.EvidenceLinkWhereInput;
