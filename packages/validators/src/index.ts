import { z } from "zod";
import { organizationRoles } from "@scopesnap/domain";

/** Exact decimal text. No binary floats cross the API. */
export const decimalStringSchema = z
  .string()
  .regex(/^-?\d+(\.\d+)?$/, "Expected a base-10 decimal string");

export const isoDateTimeSchema = z.iso.datetime();

export const organizationRoleSchema = z.enum(organizationRoles);

export const sessionCurrentSchema = z.object({
  clerkUserId: z.string().min(1),
  userId: z.string().nullable(),
  organizationId: z.string().nullable(),
  role: organizationRoleSchema.nullable(),
});

export type SessionCurrent = z.infer<typeof sessionCurrentSchema>;

export {
  areaCreateSchema,
  areaListInputSchema,
  areaSchema,
  areaUpdateSchema,
  assignmentAddSchema,
  assignmentRemoveSchema,
  assignmentSchema,
  contactCreateSchema,
  contactSchema,
  contactUpdateSchema,
  currencyCodeSchema,
  measurementSystemSchema,
  customerCreateSchema,
  customerListItemSchema,
  customerSchema,
  customerUpdateSchema,
  idInputSchema,
  idSchema,
  memberSchema,
  projectCreateSchema,
  projectDetailSchema,
  projectListItemSchema,
  projectUpdateSchema,
  propertyCreateSchema,
  propertyListInputSchema,
  propertyListItemSchema,
  propertySchema,
  propertyUpdateSchema,
  workspaceCurrentSchema,
  workspaceUpdateSchema,
} from "./commercial";
export type {
  Customer,
  Member,
  ProjectDetail,
  ProjectListItem,
  Property,
  WorkspaceCurrent,
  WorkspaceUpdate,
} from "./commercial";
export {
  galleryItemSchema,
  processingSnapshotSchema,
  projectGallerySchema,
  removableEvidenceSchema,
  removeEvidenceResultSchema,
  removeEvidenceSchema,
  syncPushSchema,
  syncResultSchema,
  uploadCompleteResultSchema,
  uploadCompleteSchema,
  uploadCreateSchema,
  uploadTargetSchema,
} from "./media";
export {
  aiPresetSchema,
  aiSettingsUpdateSchema,
  aiSettingsViewSchema,
  aiStageSchema,
  answerQuestionSchema,
  pipelinePhaseSchema,
  roomProposalSchema,
  roomsConfirmSchema,
  roomsReviewInputSchema,
  roomsReviewSchema,
  roomTimeRangeSchema,
  scopeItemEditSchema,
  scopePrepareSchema,
  scopeReviewInputSchema,
  scopeReviewSchema,
  submitEvidenceRevisionSchema,
  transcriptCorrectionSchema,
} from "./scope";
export type {
  AiSettingsView,
  PipelinePhase,
  RoomProposalView,
  RoomsConfirm,
  RoomsReview,
  ScopeReview,
} from "./scope";
export {
  deriveAreaSchema,
  roomDimensionUpdateSchema,
  estimateAdjustmentSchema,
  estimateFinishTierSchema,
  estimateLineCreateSchema,
  estimateLineUpdateSchema,
  estimateProjectSchema,
  estimateSectionSchema,
  estimateViewSchema,
  finishTierSchema,
  rateSourceSchema,
  priceBookCsvSchema,
  priceBookItemSchema,
  priceFeedbackSchema,
  taxRuleSchema,
} from "./estimate";
export type { EstimateView, PriceBookItemInput } from "./estimate";
export type {
  ProcessingSnapshot,
  ProjectGallery,
  RemoveEvidence,
  RemoveEvidenceResult,
  SyncPush,
  SyncResult,
  UploadComplete,
  UploadCompleteResult,
  UploadCreate,
  UploadTarget,
} from "./media";
