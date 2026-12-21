import { mergeRanges, roomKey, type TimeRange } from "@scopesnap/ai";

/** True when two rooms hold the same moment. Ranges are checked after merging inside each room. */
export function roomsOverlap(rooms: readonly { ranges: readonly TimeRange[] }[]): boolean {
  const all = rooms
    .flatMap((room) => mergeRanges([...room.ranges]))
    .sort((left, right) => left.startMs - right.startMs);
  return all.some((range, index) => index > 0 && range.startMs < (all[index - 1]?.endMs ?? 0));
}

/** The names in a confirmed list that compare equal, so the person can merge them. */
export function duplicateRoomNames(names: readonly string[]): string[] {
  const seen = new Map<string, string>();
  const duplicates: string[] = [];
  for (const name of names) {
    const key = roomKey(name) || name.trim().toLowerCase();
    if (seen.has(key)) {
      duplicates.push(name);
    } else {
      seen.set(key, name);
    }
  }
  return duplicates;
}
