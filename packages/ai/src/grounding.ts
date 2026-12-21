import type { Cites } from "./schemas";
import type { PacketIds } from "./packet";

export function groundCites(cites: Cites, ids: PacketIds): { cites: Cites; dropped: number } {
  const transcriptSegmentIds = cites.transcriptSegmentIds.filter((id) => ids.segmentIds.has(id));
  const evidenceIds = cites.evidenceIds.filter((id) => ids.evidenceIds.has(id));
  const measurementIds = cites.measurementIds.filter((id) => ids.measurementIds.has(id));
  const noteIds = cites.noteIds.filter((id) => ids.noteIds.has(id));
  const dropped =
    cites.transcriptSegmentIds.length -
    transcriptSegmentIds.length +
    (cites.evidenceIds.length - evidenceIds.length) +
    (cites.measurementIds.length - measurementIds.length) +
    (cites.noteIds.length - noteIds.length);
  return {
    cites: { transcriptSegmentIds, evidenceIds, measurementIds, noteIds },
    dropped,
  };
}

export function citeCount(cites: Cites): number {
  return (
    cites.transcriptSegmentIds.length +
    cites.evidenceIds.length +
    cites.measurementIds.length +
    cites.noteIds.length
  );
}

export function knownArea(areaId: string | null, ids: PacketIds): string | null {
  if (!areaId || !ids.areaIds.has(areaId)) {
    return null;
  }
  return areaId;
}
