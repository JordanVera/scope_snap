import { useSyncExternalStore } from "react";

type SyncFeedback = { busy: boolean; message: string | null };
const idle: SyncFeedback = { busy: false, message: null };
const feedback = new Map<string, SyncFeedback>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSyncFeedback(key: string) {
  return useSyncExternalStore(
    subscribe,
    () => feedback.get(key) ?? idle,
    () => idle,
  );
}

export async function observeSync(key: string, run: () => Promise<string>) {
  if (feedback.get(key)?.busy) return;
  const set = (next: SyncFeedback) => {
    feedback.set(key, next);
    for (const listener of listeners) listener();
  };
  set({ busy: true, message: feedback.get(key)?.message ?? null });
  let message: string;
  try {
    message = await run();
  } catch {
    message = "Sync couldn’t start. Saved files stay on this phone.";
  }
  set({ busy: false, message });
}
