-- AlterEnum
ALTER TYPE "AiStage" ADD VALUE 'DIMENSIONS';

-- AlterEnum
ALTER TYPE "QuantityOrigin" ADD VALUE 'ESTIMATED';

-- AlterEnum
ALTER TYPE "ScopeCheckCode" ADD VALUE 'ESTIMATED_DIMENSIONS';

-- CreateEnum
CREATE TYPE "DimensionOrigin" AS ENUM ('STATED', 'MEASURED', 'ESTIMATED');

-- AlterTable
ALTER TABLE "ScopeItem" ADD COLUMN "surface" TEXT;

-- AlterTable
ALTER TABLE "EstimateSection" ADD COLUMN "areaId" UUID;

-- CreateTable
CREATE TABLE "RoomDimension" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "walkthroughId" UUID NOT NULL,
    "areaId" UUID NOT NULL,
    "length" DECIMAL(14,4) NOT NULL,
    "width" DECIMAL(14,4) NOT NULL,
    "height" DECIMAL(14,4),
    "unit" TEXT NOT NULL,
    "lengthOrigin" "DimensionOrigin" NOT NULL,
    "widthOrigin" "DimensionOrigin" NOT NULL,
    "heightOrigin" "DimensionOrigin",
    "requiresReview" BOOLEAN NOT NULL DEFAULT false,
    "generation" INTEGER NOT NULL,
    "citedSegmentIds" UUID[],
    "citedEvidenceIds" UUID[],
    "citedMeasurementIds" UUID[],
    "citedNoteIds" UUID[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoomDimension_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RoomDimension_id_organizationId_key" ON "RoomDimension"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "RoomDimension_organizationId_walkthroughId_areaId_key" ON "RoomDimension"("organizationId", "walkthroughId", "areaId");

-- CreateIndex
CREATE INDEX "RoomDimension_organizationId_walkthroughId_idx" ON "RoomDimension"("organizationId", "walkthroughId");

-- AddForeignKey
ALTER TABLE "EstimateSection" ADD CONSTRAINT "EstimateSection_areaId_organizationId_fkey" FOREIGN KEY ("areaId", "organizationId") REFERENCES "PropertyArea"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomDimension" ADD CONSTRAINT "RoomDimension_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomDimension" ADD CONSTRAINT "RoomDimension_walkthroughId_organizationId_fkey" FOREIGN KEY ("walkthroughId", "organizationId") REFERENCES "Walkthrough"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomDimension" ADD CONSTRAINT "RoomDimension_areaId_organizationId_fkey" FOREIGN KEY ("areaId", "organizationId") REFERENCES "PropertyArea"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
