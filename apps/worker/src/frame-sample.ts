export const visitFrameCap = 24;

function clampOffset(offsetMs: number, durationMs: number): number {
  if (durationMs <= 0) {
    return Math.max(0, Math.floor(offsetMs));
  }
  return Math.min(Math.max(0, Math.floor(offsetMs)), Math.max(0, durationMs - 1));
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
    for (let index = 0; index < remaining; index += 1) {
      const offset = Math.round(((durationMs - 1) * index) / (remaining - 1));
      samples.push(clampOffset(offset, durationMs));
    }
  }
  return [...new Set([...bookmarks, ...samples])].sort((left, right) => left - right).slice(0, cap);
}
