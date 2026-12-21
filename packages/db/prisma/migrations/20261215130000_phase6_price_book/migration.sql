-- CreateEnum
CREATE TYPE "PricingMethod" AS ENUM ('FIXED', 'UNIT', 'LABOR_ONLY', 'MATERIAL_ONLY', 'COMBINED', 'ALLOWANCE', 'COST_PLUS', 'MARKUP', 'TARGET_MARGIN');

-- CreateEnum
CREATE TYPE "EstimateLineType" AS ENUM ('LABOR', 'MATERIALS', 'EQUIPMENT', 'SUBCONTRACTOR', 'COMBINED', 'ALLOWANCE', 'FIXED', 'DISCOUNT', 'OPTIONAL', 'CONTINGENCY', 'CUSTOM');

-- CreateEnum
CREATE TYPE "EstimateVersionStatus" AS ENUM ('DRAFT', 'SAVED');

-- CreateEnum
CREATE TYPE "AdjustmentKind" AS ENUM ('PERCENT', 'FIXED');

-- CreateEnum
CREATE TYPE "SuggestionStatus" AS ENUM ('UNVERIFIED', 'ACCEPTED', 'REJECTED');

-- CreateTable
CREATE TABLE "PriceBook" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PriceBook_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PriceBookCategory" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "priceBookId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PriceBookCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PriceBookItem" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "priceBookId" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "currentVersionId" UUID,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PriceBookItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PriceBookItemVersion" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "unitCost" DECIMAL(14,4) NOT NULL,
    "unitPrice" DECIMAL(14,4) NOT NULL,
    "unit" TEXT NOT NULL,
    "pricingMethod" "PricingMethod" NOT NULL,
    "lineType" "EstimateLineType" NOT NULL,
    "markupRate" DECIMAL(9,6),
    "marginRate" DECIMAL(9,6),
    "taxClass" TEXT NOT NULL,
    "minimumCharge" DECIMAL(14,4),
    "optional" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PriceBookItemVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PriceBookSynonym" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "phrase" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PriceBookSynonym_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PricingSuggestion" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "itemId" UUID,
    "phrase" TEXT NOT NULL,
    "status" "SuggestionStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PricingSuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PricingFeedback" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "phrase" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PricingFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EstimateTaxRule" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "taxClass" TEXT NOT NULL,
    "rate" DECIMAL(9,6) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EstimateTaxRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Estimate" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Estimate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EstimateVersion" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "estimateId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "status" "EstimateVersionStatus" NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "sourceHash" TEXT,
    "subtotal" DECIMAL(14,4) NOT NULL,
    "tax" DECIMAL(14,4) NOT NULL,
    "total" DECIMAL(14,4) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EstimateVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EstimateSection" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "EstimateSection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EstimateLineItem" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "sectionId" UUID NOT NULL,
    "scopeItemId" UUID,
    "priceBookItemId" UUID,
    "priceBookItemVersionId" UUID,
    "description" TEXT NOT NULL,
    "quantity" DECIMAL(14,4) NOT NULL,
    "unit" TEXT NOT NULL,
    "unitCost" DECIMAL(14,4),
    "unitPrice" DECIMAL(14,4),
    "pricingMethod" "PricingMethod",
    "lineType" "EstimateLineType" NOT NULL DEFAULT 'CUSTOM',
    "markupRate" DECIMAL(9,6),
    "marginRate" DECIMAL(9,6),
    "taxClass" TEXT NOT NULL DEFAULT 'standard',
    "taxRate" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "minimumCharge" DECIMAL(14,4),
    "discountKind" "AdjustmentKind",
    "discountValue" DECIMAL(14,6),
    "optional" BOOLEAN NOT NULL DEFAULT false,
    "selected" BOOLEAN NOT NULL DEFAULT true,
    "extendedCost" DECIMAL(14,4),
    "customerAmount" DECIMAL(14,4),
    "taxAmount" DECIMAL(14,4),
    "requiresReview" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "EstimateLineItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EstimateAdjustment" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "kind" "AdjustmentKind" NOT NULL,
    "value" DECIMAL(14,6) NOT NULL,

    CONSTRAINT "EstimateAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PriceBook_organizationId_key" ON "PriceBook"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "PriceBook_id_organizationId_key" ON "PriceBook"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "PriceBookCategory_id_organizationId_key" ON "PriceBookCategory"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "PriceBookCategory_organizationId_name_key" ON "PriceBookCategory"("organizationId", "name");

-- CreateIndex
CREATE INDEX "PriceBookCategory_organizationId_priceBookId_idx" ON "PriceBookCategory"("organizationId", "priceBookId");

-- CreateIndex
CREATE UNIQUE INDEX "PriceBookItem_id_organizationId_key" ON "PriceBookItem"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "PriceBookItem_organizationId_categoryId_name_key" ON "PriceBookItem"("organizationId", "categoryId", "name");

-- CreateIndex
CREATE INDEX "PriceBookItem_organizationId_priceBookId_idx" ON "PriceBookItem"("organizationId", "priceBookId");

-- CreateIndex
CREATE UNIQUE INDEX "PriceBookItemVersion_id_organizationId_key" ON "PriceBookItemVersion"("id", "organizationId");

-- CreateIndex
CREATE INDEX "PriceBookItemVersion_organizationId_itemId_idx" ON "PriceBookItemVersion"("organizationId", "itemId");

-- CreateIndex
CREATE UNIQUE INDEX "PriceBookSynonym_id_organizationId_key" ON "PriceBookSynonym"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "PriceBookSynonym_organizationId_phrase_key" ON "PriceBookSynonym"("organizationId", "phrase");

-- CreateIndex
CREATE INDEX "PriceBookSynonym_organizationId_itemId_idx" ON "PriceBookSynonym"("organizationId", "itemId");

-- CreateIndex
CREATE UNIQUE INDEX "PricingSuggestion_id_organizationId_key" ON "PricingSuggestion"("id", "organizationId");

-- CreateIndex
CREATE INDEX "PricingSuggestion_organizationId_phrase_idx" ON "PricingSuggestion"("organizationId", "phrase");

-- CreateIndex
CREATE UNIQUE INDEX "PricingFeedback_id_organizationId_key" ON "PricingFeedback"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "PricingFeedback_organizationId_phrase_key" ON "PricingFeedback"("organizationId", "phrase");

-- CreateIndex
CREATE UNIQUE INDEX "EstimateTaxRule_organizationId_taxClass_key" ON "EstimateTaxRule"("organizationId", "taxClass");

-- CreateIndex
CREATE UNIQUE INDEX "EstimateTaxRule_id_organizationId_key" ON "EstimateTaxRule"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "Estimate_id_organizationId_key" ON "Estimate"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "Estimate_projectId_organizationId_key" ON "Estimate"("projectId", "organizationId");

-- CreateIndex
CREATE INDEX "Estimate_organizationId_projectId_idx" ON "Estimate"("organizationId", "projectId");

-- CreateIndex
CREATE UNIQUE INDEX "EstimateVersion_estimateId_number_key" ON "EstimateVersion"("estimateId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "EstimateVersion_id_organizationId_key" ON "EstimateVersion"("id", "organizationId");

-- CreateIndex
CREATE INDEX "EstimateVersion_organizationId_estimateId_idx" ON "EstimateVersion"("organizationId", "estimateId");

-- One open draft per estimate. Saved versions stay. Prisma does not model this partial index.
CREATE UNIQUE INDEX "EstimateVersion_estimateId_draft_key" ON "EstimateVersion"("estimateId") WHERE "status" = 'DRAFT';

-- CreateIndex
CREATE UNIQUE INDEX "EstimateSection_id_organizationId_key" ON "EstimateSection"("id", "organizationId");

-- CreateIndex
CREATE INDEX "EstimateSection_organizationId_versionId_idx" ON "EstimateSection"("organizationId", "versionId");

-- CreateIndex
CREATE UNIQUE INDEX "EstimateLineItem_id_organizationId_key" ON "EstimateLineItem"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "EstimateLineItem_versionId_scopeItemId_key" ON "EstimateLineItem"("versionId", "scopeItemId");

-- CreateIndex
CREATE INDEX "EstimateLineItem_organizationId_versionId_idx" ON "EstimateLineItem"("organizationId", "versionId");

-- CreateIndex
CREATE UNIQUE INDEX "EstimateAdjustment_id_organizationId_key" ON "EstimateAdjustment"("id", "organizationId");

-- CreateIndex
CREATE INDEX "EstimateAdjustment_organizationId_versionId_idx" ON "EstimateAdjustment"("organizationId", "versionId");

-- AddForeignKey
ALTER TABLE "PriceBook" ADD CONSTRAINT "PriceBook_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceBookCategory" ADD CONSTRAINT "PriceBookCategory_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceBookCategory" ADD CONSTRAINT "PriceBookCategory_priceBookId_organizationId_fkey" FOREIGN KEY ("priceBookId", "organizationId") REFERENCES "PriceBook"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceBookItem" ADD CONSTRAINT "PriceBookItem_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceBookItem" ADD CONSTRAINT "PriceBookItem_priceBookId_organizationId_fkey" FOREIGN KEY ("priceBookId", "organizationId") REFERENCES "PriceBook"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceBookItem" ADD CONSTRAINT "PriceBookItem_categoryId_organizationId_fkey" FOREIGN KEY ("categoryId", "organizationId") REFERENCES "PriceBookCategory"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceBookItem" ADD CONSTRAINT "PriceBookItem_currentVersionId_organizationId_fkey" FOREIGN KEY ("currentVersionId", "organizationId") REFERENCES "PriceBookItemVersion"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceBookItemVersion" ADD CONSTRAINT "PriceBookItemVersion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceBookItemVersion" ADD CONSTRAINT "PriceBookItemVersion_itemId_organizationId_fkey" FOREIGN KEY ("itemId", "organizationId") REFERENCES "PriceBookItem"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceBookSynonym" ADD CONSTRAINT "PriceBookSynonym_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceBookSynonym" ADD CONSTRAINT "PriceBookSynonym_itemId_organizationId_fkey" FOREIGN KEY ("itemId", "organizationId") REFERENCES "PriceBookItem"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PricingSuggestion" ADD CONSTRAINT "PricingSuggestion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PricingSuggestion" ADD CONSTRAINT "PricingSuggestion_itemId_organizationId_fkey" FOREIGN KEY ("itemId", "organizationId") REFERENCES "PriceBookItem"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PricingFeedback" ADD CONSTRAINT "PricingFeedback_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PricingFeedback" ADD CONSTRAINT "PricingFeedback_itemId_organizationId_fkey" FOREIGN KEY ("itemId", "organizationId") REFERENCES "PriceBookItem"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateTaxRule" ADD CONSTRAINT "EstimateTaxRule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Estimate" ADD CONSTRAINT "Estimate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Estimate" ADD CONSTRAINT "Estimate_projectId_organizationId_fkey" FOREIGN KEY ("projectId", "organizationId") REFERENCES "Project"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateVersion" ADD CONSTRAINT "EstimateVersion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateVersion" ADD CONSTRAINT "EstimateVersion_estimateId_organizationId_fkey" FOREIGN KEY ("estimateId", "organizationId") REFERENCES "Estimate"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateSection" ADD CONSTRAINT "EstimateSection_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateSection" ADD CONSTRAINT "EstimateSection_versionId_organizationId_fkey" FOREIGN KEY ("versionId", "organizationId") REFERENCES "EstimateVersion"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateLineItem" ADD CONSTRAINT "EstimateLineItem_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateLineItem" ADD CONSTRAINT "EstimateLineItem_versionId_organizationId_fkey" FOREIGN KEY ("versionId", "organizationId") REFERENCES "EstimateVersion"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateLineItem" ADD CONSTRAINT "EstimateLineItem_sectionId_organizationId_fkey" FOREIGN KEY ("sectionId", "organizationId") REFERENCES "EstimateSection"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateLineItem" ADD CONSTRAINT "EstimateLineItem_priceBookItemVersionId_organizationId_fkey" FOREIGN KEY ("priceBookItemVersionId", "organizationId") REFERENCES "PriceBookItemVersion"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateAdjustment" ADD CONSTRAINT "EstimateAdjustment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateAdjustment" ADD CONSTRAINT "EstimateAdjustment_versionId_organizationId_fkey" FOREIGN KEY ("versionId", "organizationId") REFERENCES "EstimateVersion"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
