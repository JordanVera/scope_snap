export type RevisionSegment = {
  id: string;
  revision: number;
  sequence: number;
  startMs: number;
  endMs: number;
  text: string;
  speakerLabel: string | null;
};

/** Returns the next revision. The caller inserts it and leaves the earlier revision in place. */
export function reviseTranscript(input: {
  segments: RevisionSegment[];
  segmentId: string;
  text: string;
}): RevisionSegment[] {
  const target = input.segments.find((segment) => segment.id === input.segmentId);
  if (!target) {
    throw new Error("That transcript span was not found.");
  }
  return input.segments
    .filter((segment) => segment.revision === target.revision)
    .map((segment) => ({
      id: segment.id,
      revision: target.revision + 1,
      sequence: segment.sequence,
      startMs: segment.startMs,
      endMs: segment.endMs,
      text: segment.id === target.id ? input.text : segment.text,
      speakerLabel: segment.speakerLabel,
    }));
}
