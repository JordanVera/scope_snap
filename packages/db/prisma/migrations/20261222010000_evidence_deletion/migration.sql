ALTER TABLE "Walkthrough"
  ADD COLUMN "evidenceRevision" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "processedEvidenceRevision" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "WalkthroughSegment" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "EvidenceReference" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "MediaAsset" ADD COLUMN "deletedAt" TIMESTAMP(3);

CREATE TABLE "MediaStorageCleanup" (
  "objectKey" TEXT NOT NULL,
  "organizationId" UUID NOT NULL,
  "walkthroughId" UUID NOT NULL,
  "sourceAssetId" UUID,
  "multipart" BOOLEAN NOT NULL DEFAULT false,
  "runAfter" TIMESTAMP(3) NOT NULL,
  "finalSweepAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MediaStorageCleanup_pkey" PRIMARY KEY ("objectKey")
);

CREATE INDEX "MediaStorageCleanup_organizationId_walkthroughId_idx"
  ON "MediaStorageCleanup"("organizationId", "walkthroughId");
CREATE INDEX "MediaStorageCleanup_runAfter_idx" ON "MediaStorageCleanup"("runAfter");
