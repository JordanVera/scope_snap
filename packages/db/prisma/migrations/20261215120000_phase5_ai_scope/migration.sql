-- CreateEnum
CREATE TYPE "AiPreset" AS ENUM ('ACCURACY', 'BALANCED', 'FAST');

-- CreateEnum
CREATE TYPE "AiStage" AS ENUM ('TRANSCRIBE', 'OBSERVE', 'SCOPE', 'CLARIFY', 'GAPS', 'CHECKS');

-- CreateEnum
CREATE TYPE "AiRunStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "ExtractedKind" AS ENUM ('FACT', 'ASSUMPTION', 'SUGGESTION');

-- CreateEnum
CREATE TYPE "ReviewState" AS ENUM ('SUGGESTED', 'APPROVED', 'REJECTED', 'EDITED');

-- CreateEnum
CREATE TYPE "QuantityOrigin" AS ENUM ('STATED', 'MEASURED', 'MISSING', 'DERIVED');

-- CreateEnum
CREATE TYPE "QuestionStatus" AS ENUM ('OPEN', 'ANSWERED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "EvidenceLinkKind" AS ENUM ('TRANSCRIPT', 'EVIDENCE', 'MEASUREMENT', 'USER_NOTE', 'EXTRACTED_OBSERVATION');

-- CreateEnum
CREATE TYPE "ScopeCheckCode" AS ENUM ('DUPLICATE', 'MISSING_QUANTITY', 'CONFLICTING_MEASUREMENT', 'CRITICAL_QUESTION', 'UNSUPPORTED_ASSUMPTION', 'UNKNOWN_EVIDENCE');

-- CreateTable
CREATE TABLE "OrganizationAiSettings" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "preset" "AiPreset" NOT NULL DEFAULT 'ACCURACY',
    "transcriptionModelId" TEXT,
    "scopeModelId" TEXT,
    "allowNonZdr" BOOLEAN NOT NULL DEFAULT false,
    "extraPhrases" TEXT NOT NULL DEFAULT '',
    "openaiCiphertext" TEXT,
    "openaiNonce" TEXT,
    "openaiLast4" TEXT,
    "anthropicCiphertext" TEXT,
    "anthropicNonce" TEXT,
    "anthropicLast4" TEXT,
    "googleCiphertext" TEXT,
    "googleNonce" TEXT,
    "googleLast4" TEXT,
    "azureCiphertext" TEXT,
    "azureNonce" TEXT,
    "azureLast4" TEXT,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrganizationAiSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiRun" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "walkthroughId" UUID NOT NULL,
    "generation" INTEGER NOT NULL,
    "status" "AiRunStatus" NOT NULL,
    "startStage" "AiStage" NOT NULL,
    "mock" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "AiRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiStageRun" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "walkthroughId" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "stage" "AiStage" NOT NULL,
    "generation" INTEGER NOT NULL,
    "status" "AiRunStatus" NOT NULL,
    "inputHash" TEXT NOT NULL,
    "modelId" TEXT,
    "promptVersion" TEXT,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "estimatedCost" DECIMAL(14,4),
    "lastError" TEXT,
    "coverageNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiStageRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Transcript" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "walkthroughId" UUID NOT NULL,
    "mediaAssetId" UUID NOT NULL,
    "originalText" TEXT NOT NULL,
    "language" TEXT,
    "mock" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Transcript_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TranscriptSegment" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "transcriptId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "sequence" INTEGER NOT NULL,
    "startMs" INTEGER NOT NULL,
    "endMs" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "speakerLabel" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TranscriptSegment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Scope" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "walkthroughId" UUID NOT NULL,
    "mock" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Scope_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScopeSection" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "scopeId" UUID NOT NULL,
    "areaId" UUID,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScopeSection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScopeItem" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "scopeId" UUID NOT NULL,
    "sectionId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    "modelTitle" TEXT NOT NULL,
    "modelDetail" TEXT NOT NULL DEFAULT '',
    "reviewState" "ReviewState" NOT NULL DEFAULT 'SUGGESTED',
    "requiresReview" BOOLEAN NOT NULL DEFAULT true,
    "quantity" DECIMAL(14,4),
    "unit" TEXT,
    "quantityOrigin" "QuantityOrigin" NOT NULL DEFAULT 'MISSING',
    "generation" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScopeItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExtractedObservation" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "walkthroughId" UUID NOT NULL,
    "scopeId" UUID NOT NULL,
    "areaId" UUID,
    "kind" "ExtractedKind" NOT NULL,
    "reviewState" "ReviewState" NOT NULL DEFAULT 'SUGGESTED',
    "requiresReview" BOOLEAN NOT NULL DEFAULT true,
    "body" TEXT NOT NULL,
    "modelBody" TEXT NOT NULL,
    "generation" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExtractedObservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FollowUpQuestion" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "walkthroughId" UUID NOT NULL,
    "scopeId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "critical" BOOLEAN NOT NULL DEFAULT false,
    "status" "QuestionStatus" NOT NULL DEFAULT 'OPEN',
    "generation" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FollowUpQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FollowUpAnswer" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "questionId" UUID NOT NULL,
    "authorUserId" UUID,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FollowUpAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GapSuggestion" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "walkthroughId" UUID NOT NULL,
    "scopeId" UUID NOT NULL,
    "areaId" UUID,
    "title" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    "reviewState" "ReviewState" NOT NULL DEFAULT 'SUGGESTED',
    "generation" INTEGER NOT NULL,
    "promotedScopeItemId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GapSuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvidenceLink" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "walkthroughId" UUID NOT NULL,
    "kind" "EvidenceLinkKind" NOT NULL,
    "transcriptSegmentId" UUID,
    "evidenceReferenceId" UUID,
    "measurementId" UUID,
    "userObservationId" UUID,
    "extractedObservationId" UUID,
    "ownerObservationId" UUID,
    "ownerScopeItemId" UUID,
    "ownerQuestionId" UUID,
    "ownerGapId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvidenceLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScopeCheck" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "scopeId" UUID NOT NULL,
    "scopeItemId" UUID,
    "code" "ScopeCheckCode" NOT NULL,
    "message" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScopeCheck_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationAiSettings_organizationId_key" ON "OrganizationAiSettings"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationAiSettings_id_organizationId_key" ON "OrganizationAiSettings"("id", "organizationId");

-- CreateIndex
CREATE INDEX "AiRun_organizationId_walkthroughId_status_idx" ON "AiRun"("organizationId", "walkthroughId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AiRun_walkthroughId_generation_key" ON "AiRun"("walkthroughId", "generation");

-- CreateIndex
CREATE UNIQUE INDEX "AiRun_id_organizationId_key" ON "AiRun"("id", "organizationId");

-- One open run per walkthrough. A retry of a finished generation inserts a new row.
CREATE UNIQUE INDEX "AiRun_walkthroughId_pending_key" ON "AiRun"("walkthroughId") WHERE "status" = 'PENDING';

-- CreateIndex
CREATE INDEX "AiStageRun_organizationId_walkthroughId_idx" ON "AiStageRun"("organizationId", "walkthroughId");

-- CreateIndex
CREATE UNIQUE INDEX "AiStageRun_walkthroughId_scopeKey_stage_generation_key" ON "AiStageRun"("walkthroughId", "scopeKey", "stage", "generation");

-- CreateIndex
CREATE UNIQUE INDEX "AiStageRun_id_organizationId_key" ON "AiStageRun"("id", "organizationId");

-- CreateIndex
CREATE INDEX "Transcript_organizationId_walkthroughId_idx" ON "Transcript"("organizationId", "walkthroughId");

-- CreateIndex
CREATE UNIQUE INDEX "Transcript_mediaAssetId_organizationId_key" ON "Transcript"("mediaAssetId", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "Transcript_id_organizationId_key" ON "Transcript"("id", "organizationId");

-- CreateIndex
CREATE INDEX "TranscriptSegment_organizationId_transcriptId_revision_idx" ON "TranscriptSegment"("organizationId", "transcriptId", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "TranscriptSegment_id_organizationId_key" ON "TranscriptSegment"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "Scope_walkthroughId_organizationId_key" ON "Scope"("walkthroughId", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "Scope_id_organizationId_key" ON "Scope"("id", "organizationId");

-- CreateIndex
CREATE INDEX "ScopeSection_organizationId_scopeId_idx" ON "ScopeSection"("organizationId", "scopeId");

-- CreateIndex
CREATE UNIQUE INDEX "ScopeSection_id_organizationId_key" ON "ScopeSection"("id", "organizationId");

-- CreateIndex
CREATE INDEX "ScopeItem_organizationId_scopeId_idx" ON "ScopeItem"("organizationId", "scopeId");

-- CreateIndex
CREATE UNIQUE INDEX "ScopeItem_id_organizationId_key" ON "ScopeItem"("id", "organizationId");

-- CreateIndex
CREATE INDEX "ExtractedObservation_organizationId_walkthroughId_idx" ON "ExtractedObservation"("organizationId", "walkthroughId");

-- CreateIndex
CREATE UNIQUE INDEX "ExtractedObservation_id_organizationId_key" ON "ExtractedObservation"("id", "organizationId");

-- CreateIndex
CREATE INDEX "FollowUpQuestion_organizationId_walkthroughId_idx" ON "FollowUpQuestion"("organizationId", "walkthroughId");

-- CreateIndex
CREATE UNIQUE INDEX "FollowUpQuestion_id_organizationId_key" ON "FollowUpQuestion"("id", "organizationId");

-- CreateIndex
CREATE INDEX "FollowUpAnswer_organizationId_questionId_idx" ON "FollowUpAnswer"("organizationId", "questionId");

-- CreateIndex
CREATE UNIQUE INDEX "FollowUpAnswer_id_organizationId_key" ON "FollowUpAnswer"("id", "organizationId");

-- CreateIndex
CREATE INDEX "GapSuggestion_organizationId_walkthroughId_idx" ON "GapSuggestion"("organizationId", "walkthroughId");

-- CreateIndex
CREATE UNIQUE INDEX "GapSuggestion_promotedScopeItemId_organizationId_key" ON "GapSuggestion"("promotedScopeItemId", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "GapSuggestion_id_organizationId_key" ON "GapSuggestion"("id", "organizationId");

-- CreateIndex
CREATE INDEX "EvidenceLink_organizationId_walkthroughId_idx" ON "EvidenceLink"("organizationId", "walkthroughId");

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceLink_id_organizationId_key" ON "EvidenceLink"("id", "organizationId");

-- CreateIndex
CREATE INDEX "ScopeCheck_organizationId_scopeId_idx" ON "ScopeCheck"("organizationId", "scopeId");

-- CreateIndex
CREATE UNIQUE INDEX "ScopeCheck_id_organizationId_key" ON "ScopeCheck"("id", "organizationId");

-- AddForeignKey
ALTER TABLE "OrganizationAiSettings" ADD CONSTRAINT "OrganizationAiSettings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiRun" ADD CONSTRAINT "AiRun_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiRun" ADD CONSTRAINT "AiRun_walkthroughId_organizationId_fkey" FOREIGN KEY ("walkthroughId", "organizationId") REFERENCES "Walkthrough"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiStageRun" ADD CONSTRAINT "AiStageRun_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiStageRun" ADD CONSTRAINT "AiStageRun_walkthroughId_organizationId_fkey" FOREIGN KEY ("walkthroughId", "organizationId") REFERENCES "Walkthrough"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiStageRun" ADD CONSTRAINT "AiStageRun_runId_organizationId_fkey" FOREIGN KEY ("runId", "organizationId") REFERENCES "AiRun"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transcript" ADD CONSTRAINT "Transcript_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transcript" ADD CONSTRAINT "Transcript_walkthroughId_organizationId_fkey" FOREIGN KEY ("walkthroughId", "organizationId") REFERENCES "Walkthrough"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transcript" ADD CONSTRAINT "Transcript_mediaAssetId_organizationId_fkey" FOREIGN KEY ("mediaAssetId", "organizationId") REFERENCES "MediaAsset"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TranscriptSegment" ADD CONSTRAINT "TranscriptSegment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TranscriptSegment" ADD CONSTRAINT "TranscriptSegment_transcriptId_organizationId_fkey" FOREIGN KEY ("transcriptId", "organizationId") REFERENCES "Transcript"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope" ADD CONSTRAINT "Scope_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scope" ADD CONSTRAINT "Scope_walkthroughId_organizationId_fkey" FOREIGN KEY ("walkthroughId", "organizationId") REFERENCES "Walkthrough"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScopeSection" ADD CONSTRAINT "ScopeSection_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScopeSection" ADD CONSTRAINT "ScopeSection_scopeId_organizationId_fkey" FOREIGN KEY ("scopeId", "organizationId") REFERENCES "Scope"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScopeSection" ADD CONSTRAINT "ScopeSection_areaId_organizationId_fkey" FOREIGN KEY ("areaId", "organizationId") REFERENCES "PropertyArea"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScopeItem" ADD CONSTRAINT "ScopeItem_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScopeItem" ADD CONSTRAINT "ScopeItem_scopeId_organizationId_fkey" FOREIGN KEY ("scopeId", "organizationId") REFERENCES "Scope"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScopeItem" ADD CONSTRAINT "ScopeItem_sectionId_organizationId_fkey" FOREIGN KEY ("sectionId", "organizationId") REFERENCES "ScopeSection"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractedObservation" ADD CONSTRAINT "ExtractedObservation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractedObservation" ADD CONSTRAINT "ExtractedObservation_walkthroughId_organizationId_fkey" FOREIGN KEY ("walkthroughId", "organizationId") REFERENCES "Walkthrough"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractedObservation" ADD CONSTRAINT "ExtractedObservation_scopeId_organizationId_fkey" FOREIGN KEY ("scopeId", "organizationId") REFERENCES "Scope"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractedObservation" ADD CONSTRAINT "ExtractedObservation_areaId_organizationId_fkey" FOREIGN KEY ("areaId", "organizationId") REFERENCES "PropertyArea"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUpQuestion" ADD CONSTRAINT "FollowUpQuestion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUpQuestion" ADD CONSTRAINT "FollowUpQuestion_walkthroughId_organizationId_fkey" FOREIGN KEY ("walkthroughId", "organizationId") REFERENCES "Walkthrough"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUpQuestion" ADD CONSTRAINT "FollowUpQuestion_scopeId_organizationId_fkey" FOREIGN KEY ("scopeId", "organizationId") REFERENCES "Scope"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUpAnswer" ADD CONSTRAINT "FollowUpAnswer_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUpAnswer" ADD CONSTRAINT "FollowUpAnswer_questionId_organizationId_fkey" FOREIGN KEY ("questionId", "organizationId") REFERENCES "FollowUpQuestion"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUpAnswer" ADD CONSTRAINT "FollowUpAnswer_authorUserId_fkey" FOREIGN KEY ("authorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GapSuggestion" ADD CONSTRAINT "GapSuggestion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GapSuggestion" ADD CONSTRAINT "GapSuggestion_walkthroughId_organizationId_fkey" FOREIGN KEY ("walkthroughId", "organizationId") REFERENCES "Walkthrough"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GapSuggestion" ADD CONSTRAINT "GapSuggestion_scopeId_organizationId_fkey" FOREIGN KEY ("scopeId", "organizationId") REFERENCES "Scope"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GapSuggestion" ADD CONSTRAINT "GapSuggestion_areaId_organizationId_fkey" FOREIGN KEY ("areaId", "organizationId") REFERENCES "PropertyArea"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GapSuggestion" ADD CONSTRAINT "GapSuggestion_promotedScopeItemId_organizationId_fkey" FOREIGN KEY ("promotedScopeItemId", "organizationId") REFERENCES "ScopeItem"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_walkthroughId_organizationId_fkey" FOREIGN KEY ("walkthroughId", "organizationId") REFERENCES "Walkthrough"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_transcriptSegmentId_organizationId_fkey" FOREIGN KEY ("transcriptSegmentId", "organizationId") REFERENCES "TranscriptSegment"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_evidenceReferenceId_organizationId_fkey" FOREIGN KEY ("evidenceReferenceId", "organizationId") REFERENCES "EvidenceReference"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_measurementId_organizationId_fkey" FOREIGN KEY ("measurementId", "organizationId") REFERENCES "Measurement"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_userObservationId_organizationId_fkey" FOREIGN KEY ("userObservationId", "organizationId") REFERENCES "Observation"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_extractedObservationId_organizationId_fkey" FOREIGN KEY ("extractedObservationId", "organizationId") REFERENCES "ExtractedObservation"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_ownerObservationId_organizationId_fkey" FOREIGN KEY ("ownerObservationId", "organizationId") REFERENCES "ExtractedObservation"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_ownerScopeItemId_organizationId_fkey" FOREIGN KEY ("ownerScopeItemId", "organizationId") REFERENCES "ScopeItem"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_ownerQuestionId_organizationId_fkey" FOREIGN KEY ("ownerQuestionId", "organizationId") REFERENCES "FollowUpQuestion"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceLink" ADD CONSTRAINT "EvidenceLink_ownerGapId_organizationId_fkey" FOREIGN KEY ("ownerGapId", "organizationId") REFERENCES "GapSuggestion"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScopeCheck" ADD CONSTRAINT "ScopeCheck_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScopeCheck" ADD CONSTRAINT "ScopeCheck_scopeId_organizationId_fkey" FOREIGN KEY ("scopeId", "organizationId") REFERENCES "Scope"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScopeCheck" ADD CONSTRAINT "ScopeCheck_scopeItemId_organizationId_fkey" FOREIGN KEY ("scopeItemId", "organizationId") REFERENCES "ScopeItem"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
