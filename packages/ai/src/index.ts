export {
  scopeCatalog,
  transcriptionCatalog,
  aiScopeTaskId,
  byokForModel,
  aiPresets,
  aiStages,
  coverageNote,
  embeddingModelId,
  imageCap,
  mockBanner,
  ModelNotAllowedError,
  promptVersion,
  planAiRun,
  resolveModels,
  shouldSkipStage,
  stageLabels,
  stagesFrom,
  walkthroughScopeKey,
} from "./catalog";
export type { AiPresetName, AiStageName, ResolvedModels } from "./catalog";
export { estimateTokenCost } from "./cost";
export { groundRoomDimensions, mockDimensionNote, mockDimensions } from "./dimensions";
export type { GroundedRoomDimension } from "./dimensions";
export { reviewChecks, normalizeTitle } from "./checks";
export type { CheckCode, ScopeCheckDraft } from "./checks";
export { assembleDraft, draftFromMock, draftFromProvider } from "./draft";
export type { DraftGap, DraftItem, DraftObservation, DraftQuestion, ScopeDraft } from "./draft";
export { fixtureModelOutput, fixtureNames, fixturePacket, requiredWork } from "./fixtures";
export type { FixtureName } from "./fixtures";
export { createGatewayStructured, createGatewayTranscription } from "./gateway";
export { phraseList, tradeGlossary } from "./glossary";
export { citeCount, groundCites, knownArea } from "./grounding";
export { inputHash } from "./hash";
export { mockGaps, mockObservations, mockQuestions, mockRates, mockScope, mockTranscript } from "./mock";
export { parseRatesOutput, unitPriceForTier } from "./rates";
export { packetIds } from "./packet";
export type {
  EvidencePacket,
  PacketFrame,
  PacketIds,
  PacketMarker,
  PacketMeasurement,
  PacketRoomDimension,
  PacketSegment,
} from "./packet";
export { dimensionsPrompt, gapPrompt, observePrompt, questionPrompt, ratesPrompt, roomsPrompt, scopePrompt, verifierPrompt } from "./prompts";
export {
  assignSegmentAreas,
  maxRooms,
  mergeRanges,
  mockRooms,
  normalizeRooms,
  parseRanges,
  rangesDurationMs,
  roomKey,
} from "./rooms";
export type { DetectedRoom, TimeRange } from "./rooms";
export type { GenerationUsage, StructuredProvider, TranscriptDraft, TranscriptionProvider } from "./provider";
export { classifyQuantity } from "./quantity";
export type { QuantityDecision } from "./quantity";
export {
  citesSchema,
  dimensionOutputSchema,
  gapOutputSchema,
  observationOutputSchema,
  questionOutputSchema,
  ratesOutputSchema,
  roomOutputSchema,
  scopeOutputSchema,
  verifierOutputSchema,
} from "./schemas";
export type {
  Cites,
  DimensionOutput,
  GapOutput,
  ObservationOutput,
  QuestionOutput,
  RatesOutput,
  RoomOutput,
  ScopeOutput,
  VerifierOutput,
} from "./schemas";
export { reviseTranscript } from "./revise";
export type { RevisionSegment } from "./revise";
export { decryptSecret, encryptSecret, last4 } from "./secrets";
