-- CreateEnum
CREATE TYPE "WalkthroughStatus" AS ENUM ('RECORDING', 'REVIEW');

-- CreateEnum
CREATE TYPE "SegmentKind" AS ENUM ('VIDEO', 'VOICE');

-- CreateEnum
CREATE TYPE "MediaKind" AS ENUM ('VIDEO', 'VOICE', 'PHOTO', 'THUMBNAIL', 'AUDIO', 'FRAME');

-- CreateEnum
CREATE TYPE "MediaUploadStatus" AS ENUM ('OPEN', 'COMPLETED', 'ABANDONED');

-- CreateEnum
CREATE TYPE "UploadKind" AS ENUM ('VIDEO', 'VOICE', 'PHOTO');

-- CreateEnum
CREATE TYPE "ObservationSource" AS ENUM ('USER');

-- CreateEnum
CREATE TYPE "EvidenceKind" AS ENUM ('BOOKMARK', 'PHOTO', 'FRAME');

-- CreateEnum
CREATE TYPE "ProcessingStage" AS ENUM ('PROBE', 'THUMBNAIL', 'AUDIO', 'FRAMES');

-- CreateEnum
CREATE TYPE "ProcessingStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED');

-- CreateTable
CREATE TABLE "Walkthrough" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "status" "WalkthroughStatus" NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "interrupted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Walkthrough_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WalkthroughSegment" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "walkthroughId" UUID NOT NULL,
    "kind" "SegmentKind" NOT NULL,
    "durationMs" INTEGER,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalkthroughSegment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WalkthroughAreaChange" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "walkthroughId" UUID NOT NULL,
    "areaId" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalkthroughAreaChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaAsset" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "walkthroughId" UUID NOT NULL,
    "segmentId" UUID,
    "parentAssetId" UUID,
    "captureEntryId" UUID,
    "kind" "MediaKind" NOT NULL,
    "objectKey" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "checksumSha256" TEXT,
    "multipartEtag" TEXT,
    "processingEnqueuedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaUpload" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "walkthroughId" UUID NOT NULL,
    "segmentId" UUID,
    "captureEntryId" UUID,
    "mediaAssetId" UUID,
    "idempotencyKey" TEXT NOT NULL,
    "kind" "UploadKind" NOT NULL,
    "contentType" TEXT NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "objectKey" TEXT NOT NULL,
    "multipartUploadId" TEXT NOT NULL,
    "status" "MediaUploadStatus" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "MediaUpload_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Observation" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "walkthroughId" UUID NOT NULL,
    "areaId" UUID,
    "body" TEXT NOT NULL,
    "source" "ObservationSource" NOT NULL DEFAULT 'USER',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Observation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Measurement" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "walkthroughId" UUID NOT NULL,
    "areaId" UUID,
    "quantity" DECIMAL(14,4) NOT NULL,
    "unit" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Measurement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvidenceReference" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "walkthroughId" UUID NOT NULL,
    "segmentId" UUID,
    "mediaAssetId" UUID,
    "kind" "EvidenceKind" NOT NULL,
    "offsetMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvidenceReference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcessingJob" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "mediaAssetId" UUID NOT NULL,
    "stage" "ProcessingStage" NOT NULL,
    "status" "ProcessingStatus" NOT NULL,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProcessingJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncReceipt" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "operationType" TEXT NOT NULL,
    "entityId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SyncReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Walkthrough_organizationId_projectId_idx" ON "Walkthrough"("organizationId", "projectId");

-- CreateIndex
CREATE UNIQUE INDEX "Walkthrough_id_organizationId_key" ON "Walkthrough"("id", "organizationId");

-- CreateIndex
CREATE INDEX "WalkthroughSegment_organizationId_walkthroughId_idx" ON "WalkthroughSegment"("organizationId", "walkthroughId");

-- CreateIndex
CREATE UNIQUE INDEX "WalkthroughSegment_id_organizationId_key" ON "WalkthroughSegment"("id", "organizationId");

-- CreateIndex
CREATE INDEX "WalkthroughAreaChange_organizationId_walkthroughId_idx" ON "WalkthroughAreaChange"("organizationId", "walkthroughId");

-- CreateIndex
CREATE UNIQUE INDEX "WalkthroughAreaChange_id_organizationId_key" ON "WalkthroughAreaChange"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "MediaAsset_objectKey_key" ON "MediaAsset"("objectKey");

-- CreateIndex
CREATE INDEX "MediaAsset_organizationId_walkthroughId_idx" ON "MediaAsset"("organizationId", "walkthroughId");

-- CreateIndex
CREATE INDEX "MediaAsset_organizationId_captureEntryId_idx" ON "MediaAsset"("organizationId", "captureEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "MediaAsset_id_organizationId_key" ON "MediaAsset"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "MediaUpload_objectKey_key" ON "MediaUpload"("objectKey");

-- CreateIndex
CREATE INDEX "MediaUpload_organizationId_walkthroughId_idx" ON "MediaUpload"("organizationId", "walkthroughId");

-- CreateIndex
CREATE UNIQUE INDEX "MediaUpload_organizationId_idempotencyKey_key" ON "MediaUpload"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "MediaUpload_id_organizationId_key" ON "MediaUpload"("id", "organizationId");

-- CreateIndex
CREATE INDEX "Observation_organizationId_walkthroughId_idx" ON "Observation"("organizationId", "walkthroughId");

-- CreateIndex
CREATE UNIQUE INDEX "Observation_id_organizationId_key" ON "Observation"("id", "organizationId");

-- CreateIndex
CREATE INDEX "Measurement_organizationId_walkthroughId_idx" ON "Measurement"("organizationId", "walkthroughId");

-- CreateIndex
CREATE UNIQUE INDEX "Measurement_id_organizationId_key" ON "Measurement"("id", "organizationId");

-- CreateIndex
CREATE INDEX "EvidenceReference_organizationId_walkthroughId_idx" ON "EvidenceReference"("organizationId", "walkthroughId");

-- CreateIndex
CREATE INDEX "EvidenceReference_organizationId_segmentId_idx" ON "EvidenceReference"("organizationId", "segmentId");

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceReference_id_organizationId_key" ON "EvidenceReference"("id", "organizationId");

-- CreateIndex
CREATE INDEX "ProcessingJob_organizationId_status_idx" ON "ProcessingJob"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ProcessingJob_mediaAssetId_stage_key" ON "ProcessingJob"("mediaAssetId", "stage");

-- CreateIndex
CREATE UNIQUE INDEX "ProcessingJob_id_organizationId_key" ON "ProcessingJob"("id", "organizationId");

-- CreateIndex
CREATE INDEX "SyncReceipt_organizationId_entityId_idx" ON "SyncReceipt"("organizationId", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "SyncReceipt_organizationId_idempotencyKey_key" ON "SyncReceipt"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "SyncReceipt_id_organizationId_key" ON "SyncReceipt"("id", "organizationId");

-- AddForeignKey
ALTER TABLE "Walkthrough" ADD CONSTRAINT "Walkthrough_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Walkthrough" ADD CONSTRAINT "Walkthrough_projectId_organizationId_fkey" FOREIGN KEY ("projectId", "organizationId") REFERENCES "Project"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalkthroughSegment" ADD CONSTRAINT "WalkthroughSegment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalkthroughSegment" ADD CONSTRAINT "WalkthroughSegment_walkthroughId_organizationId_fkey" FOREIGN KEY ("walkthroughId", "organizationId") REFERENCES "Walkthrough"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalkthroughAreaChange" ADD CONSTRAINT "WalkthroughAreaChange_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalkthroughAreaChange" ADD CONSTRAINT "WalkthroughAreaChange_walkthroughId_organizationId_fkey" FOREIGN KEY ("walkthroughId", "organizationId") REFERENCES "Walkthrough"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalkthroughAreaChange" ADD CONSTRAINT "WalkthroughAreaChange_areaId_organizationId_fkey" FOREIGN KEY ("areaId", "organizationId") REFERENCES "PropertyArea"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_walkthroughId_organizationId_fkey" FOREIGN KEY ("walkthroughId", "organizationId") REFERENCES "Walkthrough"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_segmentId_organizationId_fkey" FOREIGN KEY ("segmentId", "organizationId") REFERENCES "WalkthroughSegment"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_parentAssetId_organizationId_fkey" FOREIGN KEY ("parentAssetId", "organizationId") REFERENCES "MediaAsset"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaUpload" ADD CONSTRAINT "MediaUpload_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaUpload" ADD CONSTRAINT "MediaUpload_walkthroughId_organizationId_fkey" FOREIGN KEY ("walkthroughId", "organizationId") REFERENCES "Walkthrough"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaUpload" ADD CONSTRAINT "MediaUpload_segmentId_organizationId_fkey" FOREIGN KEY ("segmentId", "organizationId") REFERENCES "WalkthroughSegment"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaUpload" ADD CONSTRAINT "MediaUpload_mediaAssetId_organizationId_fkey" FOREIGN KEY ("mediaAssetId", "organizationId") REFERENCES "MediaAsset"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Observation" ADD CONSTRAINT "Observation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Observation" ADD CONSTRAINT "Observation_walkthroughId_organizationId_fkey" FOREIGN KEY ("walkthroughId", "organizationId") REFERENCES "Walkthrough"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Observation" ADD CONSTRAINT "Observation_areaId_organizationId_fkey" FOREIGN KEY ("areaId", "organizationId") REFERENCES "PropertyArea"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Measurement" ADD CONSTRAINT "Measurement_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Measurement" ADD CONSTRAINT "Measurement_walkthroughId_organizationId_fkey" FOREIGN KEY ("walkthroughId", "organizationId") REFERENCES "Walkthrough"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Measurement" ADD CONSTRAINT "Measurement_areaId_organizationId_fkey" FOREIGN KEY ("areaId", "organizationId") REFERENCES "PropertyArea"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceReference" ADD CONSTRAINT "EvidenceReference_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceReference" ADD CONSTRAINT "EvidenceReference_walkthroughId_organizationId_fkey" FOREIGN KEY ("walkthroughId", "organizationId") REFERENCES "Walkthrough"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceReference" ADD CONSTRAINT "EvidenceReference_segmentId_organizationId_fkey" FOREIGN KEY ("segmentId", "organizationId") REFERENCES "WalkthroughSegment"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceReference" ADD CONSTRAINT "EvidenceReference_mediaAssetId_organizationId_fkey" FOREIGN KEY ("mediaAssetId", "organizationId") REFERENCES "MediaAsset"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessingJob" ADD CONSTRAINT "ProcessingJob_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessingJob" ADD CONSTRAINT "ProcessingJob_mediaAssetId_organizationId_fkey" FOREIGN KEY ("mediaAssetId", "organizationId") REFERENCES "MediaAsset"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SyncReceipt" ADD CONSTRAINT "SyncReceipt_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
