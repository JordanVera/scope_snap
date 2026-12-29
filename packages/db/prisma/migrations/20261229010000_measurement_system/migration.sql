-- CreateEnum
CREATE TYPE "MeasurementSystem" AS ENUM ('IMPERIAL', 'METRIC');

-- AlterTable
ALTER TABLE "OrganizationSettings" ADD COLUMN "measurementSystem" "MeasurementSystem" NOT NULL DEFAULT 'IMPERIAL';
