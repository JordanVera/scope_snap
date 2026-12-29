-- AlterEnum
ALTER TYPE "AiStage" ADD VALUE 'RATES';

-- CreateEnum
CREATE TYPE "FinishTier" AS ENUM ('STANDARD', 'HIGH_END');

-- CreateEnum
CREATE TYPE "RateSource" AS ENUM ('PRICE_BOOK', 'REGIONAL', 'MANUAL', 'UNPRICED');

-- AlterTable
ALTER TABLE "OrganizationSettings" ADD COLUMN "serviceCity" TEXT,
ADD COLUMN "serviceRegion" TEXT,
ADD COLUMN "servicePostalCode" TEXT;

-- AlterTable
ALTER TABLE "Scope" ADD COLUMN "finishTier" "FinishTier",
ADD COLUMN "rateLocality" TEXT,
ADD COLUMN "regionalRates" JSONB;

-- AlterTable
ALTER TABLE "EstimateVersion" ADD COLUMN "finishTier" "FinishTier" NOT NULL DEFAULT 'STANDARD',
ADD COLUMN "rateLocality" TEXT;

-- AlterTable
ALTER TABLE "EstimateLineItem" ADD COLUMN "productName" TEXT NOT NULL DEFAULT '',
ADD COLUMN "rateSource" "RateSource" NOT NULL DEFAULT 'UNPRICED',
ADD COLUMN "contractorEdited" BOOLEAN NOT NULL DEFAULT false;
