"use client";

import { useCallback, useSyncExternalStore } from "react";
import { DEFAULT_SETTINGS, parseSettings, type Settings } from "@/lib/settings";
import { announce, readStored, subscribeStored, writeStored } from "@/lib/storage";

const KEY = "zaproom:settings";
let cache: { raw: string | null; value: Settings } | null = null;

function read(): Settings {
  const raw = readStored(KEY);
  if (!cache || cache.raw !== raw) cache = { raw, value: parseSettings(raw) };
  return cache.value;
}

const subscribe = (cb: () => void) => subscribeStored(KEY, cb);

/** Settings outside React (event handlers in the chat engine). */
export function currentSettings(): Settings {
  return typeof window === "undefined" ? DEFAULT_SETTINGS : read();
}

export function useSettings(): [Settings, (patch: Partial<Settings>) => void] {
  const settings = useSyncExternalStore(subscribe, read, () => DEFAULT_SETTINGS);
  const update = useCallback((patch: Partial<Settings>) => {
    writeStored(KEY, JSON.stringify({ ...read(), ...patch }));
    announce(KEY);
  }, []);
  return [settings, update];
}
