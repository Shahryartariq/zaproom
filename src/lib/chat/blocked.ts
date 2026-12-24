import { announce, readStored, subscribeStored, writeStored } from "@/lib/storage";

/** People this browser has blocked in the text chat. Kept on the device; nobody is told. */
export const BLOCKED_KEY = "zaproom:blocked";
const KEEP = 500;

export function parseBlocked(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string").slice(-KEEP) : [];
  } catch {
    return [];
  }
}

export function setBlocked(identity: string, blocked: boolean): void {
  const others = parseBlocked(readStored(BLOCKED_KEY)).filter((x) => x !== identity);
  writeStored(BLOCKED_KEY, JSON.stringify((blocked ? [...others, identity] : others).slice(-KEEP)));
  announce(BLOCKED_KEY);
}

export const subscribeBlocked = (cb: () => void) => subscribeStored(BLOCKED_KEY, cb);
export const readBlocked = () => readStored(BLOCKED_KEY);
