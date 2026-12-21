-- CreateEnum
CREATE TYPE "RoomProposalStatus" AS ENUM ('PROPOSED', 'CONFIRMED', 'REJECTED');

-- AlterEnum
ALTER TYPE "AiStage" ADD VALUE 'ROOMS';

-- AlterTable
ALTER TABLE "Walkthrough" ADD COLUMN     "uploadsCompletedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "RoomProposal" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "walkthroughId" UUID NOT NULL,
    "generation" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "modelName" TEXT NOT NULL,
    "confidence" INTEGER NOT NULL,
    "announcedByVoice" BOOLEAN NOT NULL,
    "needsReview" BOOLEAN NOT NULL,
    "status" "RoomProposalStatus" NOT NULL DEFAULT 'PROPOSED',
    "ranges" JSONB NOT NULL,
    "citedSegmentIds" UUID[],
    "citedEvidenceIds" UUID[],
    "areaId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoomProposal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RoomProposal_organizationId_walkthroughId_status_idx" ON "RoomProposal"("organizationId", "walkthroughId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "RoomProposal_id_organizationId_key" ON "RoomProposal"("id", "organizationId");

-- AddForeignKey
ALTER TABLE "RoomProposal" ADD CONSTRAINT "RoomProposal_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomProposal" ADD CONSTRAINT "RoomProposal_walkthroughId_organizationId_fkey" FOREIGN KEY ("walkthroughId", "organizationId") REFERENCES "Walkthrough"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomProposal" ADD CONSTRAINT "RoomProposal_areaId_organizationId_fkey" FOREIGN KEY ("areaId", "organizationId") REFERENCES "PropertyArea"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

