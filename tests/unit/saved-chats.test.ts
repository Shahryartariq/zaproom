import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BLOCKED_KEY, parseBlocked, setBlocked } from "@/lib/chat/blocked";
import { LOUNGE_CHATS, clearSavedChats, loadSaved, onChatsCleared, saveChats } from "@/lib/chat/saved";
import { GROUP, chatReducer, dmKey, emptyState, type ChatMessage } from "@/lib/chat/state";
import { readStored, removeStored, writeStored } from "@/lib/storage";

const sara = { identity: "u_sara", name: "Sara", color: "mint" };
const line = (id: string): ChatMessage => ({ id, from: "u_sara", name: "Sara", color: "mint", text: `text ${id}`, at: 1_000, mine: false });
const withDm = () => chatReducer(emptyState(), { type: "message", key: dmKey("u_sara"), peer: sara, focused: true, message: line("m1") });

// No localStorage in Node, so this also covers the in-memory fallback.
beforeEach(() => vi.stubGlobal("window", new EventTarget()));
afterEach(() => {
  removeStored("");
  vi.unstubAllGlobals();
});

describe("saved chats", () => {
  it("come back for the same identity only", () => {
    saveChats(LOUNGE_CHATS, "me", withDm());
    expect(loadSaved(LOUNGE_CHATS, "me").convos[dmKey("u_sara")]?.messages[0]?.text).toBe("text m1");
    expect(loadSaved(LOUNGE_CHATS, "someone-else")).toEqual(emptyState());
    expect(loadSaved(undefined, "me")).toEqual(emptyState());
  });

  it("damaged data never stops the chat from opening, and good conversations survive", () => {
    const good = withDm().convos[dmKey("u_sara")];
    const convos = {
      [dmKey("u_sara")]: good,
      [dmKey("no-messages")]: { key: dmKey("no-messages"), unread: 0, lastAt: 0 },
      [dmKey("bad-message")]: { key: dmKey("bad-message"), messages: [{ id: 5 }], unread: 0, lastAt: 0 },
      [dmKey("wrong-key")]: { ...good, key: dmKey("other") },
      [GROUP]: { key: GROUP, messages: [line("old")], unread: 9, lastAt: 5 },
    };
    writeStored(LOUNGE_CHATS, JSON.stringify({ identity: "me", state: { convos, active: dmKey("gone") } }));
    const loaded = loadSaved(LOUNGE_CHATS, "me");
    expect(Object.keys(loaded.convos).sort()).toEqual([dmKey("u_sara"), GROUP]);
    expect(loaded.convos[GROUP]?.messages).toEqual([]);
    expect(loaded.active).toBe(GROUP);
    for (const raw of ["{", "null", "[]", '"text"', '{"identity":"me"}', '{"identity":"me","state":{"convos":null}}']) {
      writeStored(LOUNGE_CHATS, raw);
      expect(loadSaved(LOUNGE_CHATS, "me"), raw).toEqual(emptyState());
    }
  });

  it("leave nothing behind once there are no private chats", () => {
    saveChats(LOUNGE_CHATS, "me", withDm());
    saveChats(LOUNGE_CHATS, "me", chatReducer(withDm(), { type: "clear" }));
    expect(readStored(LOUNGE_CHATS)).toBeNull();
  });

  it("deleting them tells the open chat; saving doesn't", () => {
    const cleared = vi.fn();
    const stop = onChatsCleared(LOUNGE_CHATS, cleared);
    saveChats(LOUNGE_CHATS, "me", withDm());
    window.dispatchEvent(Object.assign(new Event("storage"), { key: LOUNGE_CHATS }));
    expect(cleared).not.toHaveBeenCalled();
    clearSavedChats();
    expect(readStored(LOUNGE_CHATS)).toBeNull();
    expect(cleared).toHaveBeenCalledTimes(1);
    stop();
  });
});

describe("blocked people", () => {
  it("are added once, removed, and capped", () => {
    setBlocked("a", true);
    setBlocked("b", true);
    setBlocked("a", true);
    expect(parseBlocked(readStored(BLOCKED_KEY))).toEqual(["b", "a"]);
    setBlocked("b", false);
    expect(parseBlocked(readStored(BLOCKED_KEY))).toEqual(["a"]);
    for (let i = 0; i < 510; i++) setBlocked(`p${i}`, true);
    expect(parseBlocked(readStored(BLOCKED_KEY))).toHaveLength(500);
  });

  it("ignores damaged data", () => {
    expect([null, "{", "{}", "null", '["a",1,null]'].map(parseBlocked)).toEqual([[], [], [], [], ["a"]]);
  });
});
