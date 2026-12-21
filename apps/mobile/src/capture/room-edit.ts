/**
 * Editing a proposed room list on the phone. The AI proposes rooms; a person fixes them before
 * anything is saved. Every function returns a new list and leaves its input alone. Nothing here
 * calls the network or a model.
 */
export type TimeRange = { startMs: number; endMs: number };

export type EditableRoom = {
  id: string;
  name: string;
  ranges: TimeRange[];
  needsReview: boolean;
  announcedByVoice: boolean;
  confidence: number;
  announcement: string | null;
  thumbnailUrl: string | null;
};

export function mergeRanges(ranges: readonly TimeRange[]): TimeRange[] {
  const sorted = [...ranges].sort((left, right) => left.startMs - right.startMs || left.endMs - right.endMs);
  const merged: TimeRange[] = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last && range.startMs <= last.endMs) {
      last.endMs = Math.max(last.endMs, range.endMs);
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

export function roomDurationMs(room: Pick<EditableRoom, "ranges">): number {
  return room.ranges.reduce((total, range) => total + Math.max(0, range.endMs - range.startMs), 0);
}

/** 83000 becomes "1:23". Tabular digits come from the screen, not from here. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

export function renameRoom(rooms: readonly EditableRoom[], id: string, name: string): EditableRoom[] {
  return rooms.map((room) => (room.id === id ? { ...room, name } : room));
}

export function removeRoom(rooms: readonly EditableRoom[], id: string): EditableRoom[] {
  return rooms.filter((room) => room.id !== id);
}

/** A room added by hand has no video time. Its scope comes from notes and photos tied to it. */
export function addRoom(rooms: readonly EditableRoom[], id: string, name: string): EditableRoom[] {
  const label = name.trim();
  if (!label) {
    return [...rooms];
  }
  return [
    ...rooms,
    {
      id,
      name: label,
      ranges: [],
      needsReview: false,
      announcedByVoice: false,
      confidence: 100,
      announcement: null,
      thumbnailUrl: null,
    },
  ];
}

/** Folds a room into the room above it. The room above keeps its name and thumbnail. */
export function mergeIntoPrevious(rooms: readonly EditableRoom[], id: string): EditableRoom[] {
  const index = rooms.findIndex((room) => room.id === id);
  if (index < 1) {
    return [...rooms];
  }
  const target = rooms[index - 1];
  const source = rooms[index];
  if (!target || !source) {
    return [...rooms];
  }
  const merged: EditableRoom = {
    ...target,
    ranges: mergeRanges([...target.ranges, ...source.ranges]),
    needsReview: target.needsReview && source.needsReview,
    announcedByVoice: target.announcedByVoice || source.announcedByVoice,
    confidence: Math.max(target.confidence, source.confidence),
  };
  return rooms.flatMap((room, position) => {
    if (position === index - 1) {
      return [merged];
    }
    return position === index ? [] : [room];
  });
}

/** The time a split starts from: the middle of the room's total time. */
export function defaultSplitMs(room: Pick<EditableRoom, "ranges">): number | null {
  const total = roomDurationMs(room);
  if (total < 2000) {
    return null;
  }
  let remaining = total / 2;
  for (const range of room.ranges) {
    const length = range.endMs - range.startMs;
    if (remaining <= length) {
      return Math.round(range.startMs + remaining);
    }
    remaining -= length;
  }
  return null;
}

/** The earliest and latest moment a split can use, so each side keeps at least one second. */
export function splitBounds(room: Pick<EditableRoom, "ranges">): { minMs: number; maxMs: number } | null {
  const first = room.ranges[0];
  const last = room.ranges[room.ranges.length - 1];
  if (!first || !last || roomDurationMs(room) < 2000) {
    return null;
  }
  return { minMs: first.startMs + 1000, maxMs: last.endMs - 1000 };
}

/**
 * Splits a room at a time. Time before the split stays in the room. Time after it moves to a new
 * room placed right after. A split that would leave either side empty changes nothing.
 */
export function splitRoom(
  rooms: readonly EditableRoom[],
  id: string,
  atMs: number,
  newId: string,
  newName: string,
): EditableRoom[] {
  const index = rooms.findIndex((room) => room.id === id);
  const room = rooms[index];
  if (!room) {
    return [...rooms];
  }
  const before: TimeRange[] = [];
  const after: TimeRange[] = [];
  for (const range of room.ranges) {
    if (range.endMs <= atMs) {
      before.push(range);
    } else if (range.startMs >= atMs) {
      after.push(range);
    } else {
      before.push({ startMs: range.startMs, endMs: atMs });
      after.push({ startMs: atMs, endMs: range.endMs });
    }
  }
  if (before.length === 0 || after.length === 0) {
    return [...rooms];
  }
  const created: EditableRoom = {
    id: newId,
    name: newName,
    ranges: after,
    needsReview: true,
    announcedByVoice: false,
    confidence: 100,
    announcement: null,
    thumbnailUrl: null,
  };
  return rooms.flatMap((item, position) =>
    position === index ? [{ ...item, ranges: before }, created] : [item],
  );
}

function nameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^the /, "");
}

/** What stops a list from being confirmed. The server checks the same things. */
export function roomListIssue(rooms: readonly EditableRoom[]): string | null {
  const seen = new Set<string>();
  for (const room of rooms) {
    const key = nameKey(room.name);
    if (!key) {
      return "Give every room a name.";
    }
    if (seen.has(key)) {
      return `“${room.name.trim()}” is listed twice. Merge those rooms or rename one.`;
    }
    seen.add(key);
  }
  return null;
}

export function toConfirmInput(rooms: readonly EditableRoom[]): {
  id: string;
  name: string;
  ranges: TimeRange[];
}[] {
  return rooms.map((room) => ({
    id: room.id,
    name: room.name.trim(),
    ranges: mergeRanges(room.ranges),
  }));
}
