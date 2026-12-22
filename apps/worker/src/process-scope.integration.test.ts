import { getDb } from "@scopesnap/db";
import { createId } from "@scopesnap/domain";
import { describe, expect, it, vi } from "vitest";
import { processScope } from "./process-scope";

describe.skipIf(!process.env.DATABASE_URL)(
  "scope revision publication in Postgres",
  () => {
    it("uses only surviving evidence to detect rooms and publishes only after draft pricing succeeds", async () => {
      const db = getDb();
      const organizationId = createId();
      const customerId = createId();
      const propertyId = createId();
      const projectId = createId();
      const walkthroughId = createId();
      const runId = createId();
      const keptPhotoId = createId();
      const deletedPhotoId = createId();
      const keptEvidenceId = createId();
      const deletedEvidenceId = createId();
      const deletedVoiceId = createId();
      const oldRoomId = createId();
      const oldAreaId = createId();
      const startedAt = new Date();
      const visit = { organizationId, walkthroughId };
      vi.stubEnv("AI_GATEWAY_API_KEY", "");

      try {
        await db.organization.create({
          data: {
            id: organizationId,
            clerkOrganizationId: `test_${organizationId}`,
            name: "Scope revision test",
            slug: `test-${organizationId}`,
            settings: { create: { id: createId(), currencyCode: "invalid" } },
          },
        });
        await db.customer.create({
          data: { id: customerId, organizationId, displayName: "Test customer" },
        });
        await db.property.create({
          data: {
            id: propertyId,
            organizationId,
            customerId,
            name: "Test property",
            line1: "1 Test Street",
            city: "Austin",
            region: "TX",
            postalCode: "78701",
          },
        });
        await db.project.create({
          data: {
            id: projectId,
            organizationId,
            customerId,
            propertyId,
            name: "Test project",
          },
        });
        await db.walkthrough.create({
          data: {
            id: walkthroughId,
            organizationId,
            projectId,
            status: "REVIEW",
            startedAt,
            evidenceRevision: 1,
          },
        });
        await db.mediaAsset.createMany({
          data: [
          { id: keptPhotoId, kind: "PHOTO" as const, deletedAt: null },
          { id: deletedPhotoId, kind: "PHOTO" as const, deletedAt: new Date() },
          { id: deletedVoiceId, kind: "VOICE" as const, deletedAt: new Date() },
          ].map((asset) => ({
            ...visit,
            ...asset,
            byteSize: 1,
            objectKey: `test/${asset.id}`,
            contentType: asset.kind === "PHOTO" ? "image/jpeg" : "audio/mp4",
          })),
        });
        await db.processingJob.createMany({
          data: (["PROBE", "THUMBNAIL"] as const).map((stage) => ({
            id: createId(),
            organizationId,
            stage,
            status: "SUCCEEDED",
            mediaAssetId: keptPhotoId,
          })),
        });
        await db.evidenceReference.createMany({
          data: [
            { id: keptEvidenceId, mediaAssetId: keptPhotoId, deletedAt: null },
            {
              id: deletedEvidenceId,
              mediaAssetId: deletedPhotoId,
              deletedAt: new Date(),
            },
          ].map((row) => ({ ...visit, ...row, kind: "PHOTO" as const })),
        });
        await db.propertyArea.create({
          data: { id: oldAreaId, organizationId, propertyId, name: "Deleted room" },
        });
        await db.walkthroughAreaChange.create({
          data: {
            ...visit,
            id: createId(),
            areaId: oldAreaId,
            label: "Deleted room",
            createdAt: startedAt,
          },
        });
        await db.roomProposal.create({
          data: {
            ...visit,
            id: oldRoomId,
            generation: 1,
            sortOrder: 0,
            name: "Deleted room",
            modelName: "Deleted room",
            confidence: 90,
            announcedByVoice: false,
            needsReview: false,
            status: "CONFIRMED",
            areaId: oldAreaId,
            ranges: [{ startMs: 0, endMs: 1000 }],
            citedEvidenceIds: [deletedEvidenceId],
            citedSegmentIds: [],
          },
        });
        await db.aiRun.create({
          data: {
            ...visit,
            id: runId,
            evidenceRevision: 1,
            generation: 2,
            status: "PENDING",
            startStage: "TRANSCRIBE",
          },
        });
        const scopeId = createId();
        const sectionId = createId();
        const itemId = createId();
        await db.scope.create({ data: { ...visit, id: scopeId } });
        await db.scopeSection.create({
          data: { organizationId, scopeId, id: sectionId, name: "General" },
        });
        await db.scopeItem.create({
          data: {
            id: itemId,
            organizationId,
            scopeId,
            sectionId,
            title: "Keep manual work",
            modelTitle: "Old model title",
            generation: 1,
            reviewState: "EDITED",
          },
        });
        await db.evidenceLink.create({
          data: {
            ...visit,
            id: createId(),
            kind: "EVIDENCE",
            evidenceReferenceId: deletedEvidenceId,
            ownerScopeItemId: itemId,
          },
        });

        const job = { ...visit, generation: 2, startStage: "transcribe" as const };
        await expect(processScope(job)).rejects.toThrow("no minor-unit scale");
        expect(
          await db.aiStageRun.findFirst({ where: { runId, stage: "CHECKS" } }),
        ).toMatchObject({ status: "SUCCEEDED" });
        expect(await db.aiRun.findUnique({ where: { id: runId } })).toMatchObject({
          status: "FAILED",
        });
        expect(
          await db.walkthrough.findUnique({ where: { id: walkthroughId } }),
        ).toMatchObject({ processedEvidenceRevision: 0 });
        expect(await db.estimate.count({ where: { organizationId, projectId } })).toBe(0);

        await db.organizationSettings.update({
          where: { organizationId },
          data: { currencyCode: "USD" },
        });
        await processScope(job);
        expect(
          await db.walkthrough.findUnique({ where: { id: walkthroughId } }),
        ).toMatchObject({ processedEvidenceRevision: 1 });
        expect(await db.aiRun.findUnique({ where: { id: runId } })).toMatchObject({
          status: "SUCCEEDED",
        });
        const rooms = await db.roomProposal.findMany({
          where: { ...visit, status: "CONFIRMED" },
        });
        expect(rooms).toMatchObject([
          { generation: 2, citedEvidenceIds: [keptEvidenceId] },
        ]);
        expect(
          await db.roomProposal.findUnique({ where: { id: oldRoomId } }),
        ).toMatchObject({ status: "REJECTED" });
        expect(await db.transcript.count({ where: visit })).toBe(0);
        const draft = await db.estimateVersion.findFirst({
          where: { organizationId, status: "DRAFT" },
          include: { lines: true },
        });
        expect(draft?.lines).toContainEqual(
          expect.objectContaining({
            scopeItemId: itemId,
            description: "Keep manual work",
            unapproved: false,
            requiresReview: true,
          }),
        );
      } finally {
        vi.unstubAllEnvs();
        await db.organization.deleteMany({ where: { id: organizationId } });
      }
    });
  },
);
