export const visitFrameCap = 24;
/** Keep samples away from the last instant, which often has no decodable frame. */
export const frameTailMarginMs = 250;

/** The latest offset that still sits inside the video. */
export function lastSafeOffsetMs(durationMs: number): number {
  const duration = Math.max(0, Math.floor(durationMs));
  if (duration <= 0) {
    return 0;
  }
  return Math.max(0, duration - Math.min(frameTailMarginMs, duration));
}

function clampOffset(offsetMs: number, durationMs: number): number {
  const offset = Math.max(0, Math.floor(offsetMs));
  if (durationMs <= 0) {
    return offset;
  }
  return Math.min(offset, lastSafeOffsetMs(durationMs));
}

/**
 * The planned time, then earlier nearby times. A seek that lands past the last
 * decodable frame can try again without failing the whole visit.
 */
export function frameFallbackOffsets(offsetMs: number, durationMs: number): number[] {
  const start = clampOffset(offsetMs, durationMs);
  const unique: number[] = [];
  for (const candidate of [start, start - 250, start - 500, 0]) {
    const clamped = clampOffset(candidate, durationMs);
    if (!unique.includes(clamped)) {
      unique.push(clamped);
    }
  }
  return unique;
}

/** Bookmark times stay. Remaining slots are filled with even samples across the visit. */
export function planFrameOffsets(input: {
  durationMs: number;
  bookmarkOffsets: readonly number[];
  cap?: number;
}): number[] {
  const cap = input.cap ?? visitFrameCap;
  const durationMs = Math.max(0, Math.floor(input.durationMs));
  const bookmarks = [
    ...new Set(input.bookmarkOffsets.map((offset) => clampOffset(offset, durationMs || offset + 1))),
  ].sort((left, right) => left - right);
  if (bookmarks.length >= cap) {
    return bookmarks.slice(0, cap);
  }
  const remaining = cap - bookmarks.length;
  const samples: number[] = [];
  if (durationMs <= 0) {
    if (bookmarks.length === 0) {
      samples.push(0);
    }
  } else if (remaining === 1) {
    samples.push(0);
  } else {
    const endMs = lastSafeOffsetMs(durationMs);
    for (let index = 0; index < remaining; index += 1) {
      const offset = Math.round((endMs * index) / (remaining - 1));
      samples.push(clampOffset(offset, durationMs));
    }
  }
  return [...new Set([...bookmarks, ...samples])].sort((left, right) => left - right).slice(0, cap);
}
