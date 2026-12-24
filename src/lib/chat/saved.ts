import * as z from "@/lib/zod";
import { announce, readStored, removeStored, subscribeStored, writeStored } from "@/lib/storage";
import { MAX_TEXT } from "./protocol";
import { GROUP, emptyState, forStorage, isDm, type ChatState } from "./state";

/** Private chats kept on this device, so they're there on the next visit. */

const PREFIX = "zaproom:chat:";
/** The global chat's private conversations. */
export const LOUNGE_CHATS = `${PREFIX}lounge`;

const message = z.object({
  id: z.string(),
  from: z.string(),
  name: z.string(),
  color: z.string(),
  text: z.string().check(z.maxLength(MAX_TEXT)),
  at: z.number(),
  mine: z.boolean(),
  seen: z.optional(z.boolean()),
  system: z.optional(z.boolean()),
});

const conversation = z.object({
  key: z.string(),
  peer: z.optional(z.object({ identity: z.string(), name: z.string(), color: z.string() })),
  messages: z.array(message),
  unread: z.number(),
  lastAt: z.number(),
});

const savedSchema = z.object({
  identity: z.string(),
  state: z.object({ convos: z.record(z.string(), z.unknown()) }),
});

/**
 * The saved chats for this identity. A conversation that can't be read is dropped on its
 * own; it must never stop the chat from opening.
 */
export function loadSaved(storageKey: string | undefined, me: string): ChatState {
  const state = emptyState();
  const raw = storageKey ? readStored(storageKey) : null;
  if (!raw) return state;
  try {
    const saved = savedSchema.safeParse(JSON.parse(raw));
    if (!saved.success || saved.data.identity !== me) return state;
    for (const [key, value] of Object.entries(saved.data.state.convos)) {
      const c = conversation.safeParse(value);
      if (isDm(key) && c.success && c.data.key === key) state.convos[key] = c.data;
    }
  } catch {
    // Not JSON: start fresh.
  }
  return { ...state, active: GROUP };
}

export function saveChats(storageKey: string, me: string, state: ChatState): void {
  const kept = forStorage(state);
  if (Object.keys(kept.convos).some(isDm)) writeStored(storageKey, JSON.stringify({ identity: me, state: kept }));
  else removeStored(storageKey);
}

/** "Delete saved chats" in Settings. An open chat drops its private conversations too, here and in other tabs. */
export function clearSavedChats(): void {
  removeStored(PREFIX);
  announce(LOUNGE_CHATS);
}

/** Calls back when the saved chats were deleted. */
export function onChatsCleared(storageKey: string, cb: () => void): () => void {
  return subscribeStored(storageKey, () => {
    if (readStored(storageKey) === null) cb();
  });
}
