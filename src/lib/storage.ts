/**
 * localStorage that keeps working when the browser blocks it (private windows, strict
 * cookie settings) or it's full: values then live in memory until the page is closed.
 */
const memory = new Map<string, string>();

export function readStored(key: string): string | null {
  const kept = memory.get(key);
  if (kept !== undefined) return kept;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
    memory.delete(key);
  } catch {
    memory.set(key, value);
  }
}

export function removeStored(prefix: string): void {
  for (const key of memory.keys()) if (key.startsWith(prefix)) memory.delete(key);
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(prefix)) localStorage.removeItem(key);
  } catch {
    // Blocked: there was only the copy in memory.
  }
}

type Listener = () => void;
const listeners = new Map<string, Set<Listener>>();

/** Tells every subscriber in this tab that a key changed. Other tabs hear it from the browser. */
export function announce(key: string): void {
  listeners.get(key)?.forEach((l) => l());
}

export function subscribeStored(key: string, cb: Listener): () => void {
  const set = listeners.get(key) ?? new Set<Listener>();
  listeners.set(key, set);
  set.add(cb);
  // `key` is null when another tab clears everything.
  const onStorage = (e: StorageEvent) => (e.key === key || e.key === null) && cb();
  window.addEventListener("storage", onStorage);
  return () => {
    set.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}
