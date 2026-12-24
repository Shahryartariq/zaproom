"use client";

import { useParticipants, useRoomContext } from "@livekit/components-react";
import { countMessage } from "@/lib/activity";
import { parseBlocked, readBlocked, setBlocked, subscribeBlocked } from "@/lib/chat/blocked";
import { EarlyPackets } from "@/lib/chat/early";
import { MESSAGE_LIMIT, SEND_LIMIT, SIGNAL_LIMIT, SenderLimit, TOO_FAST } from "@/lib/chat/flood";
import { loadSaved, onChatsCleared, saveChats } from "@/lib/chat/saved";
import { RoomEvent, type Participant, type RemoteParticipant } from "livekit-client";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { CHAT_TOPIC, TYPING_TOPIC, decodePacket, encodePacket, newMessageId, prepareText } from "@/lib/chat/protocol";
import {
  GROUP,
  chatReducer,
  dmKey,
  isDm,
  lastIncomingId,
  peerOf,
  sameDms,
  type ChatMessage,
  type Person,
} from "@/lib/chat/state";
import { notify } from "../settings/notify";

type Options = {
  /** Where direct messages are kept on this device; omit to keep nothing. */
  storageKey?: string;
  groupName: string;
  /** Show "Sara joined" lines in the group (text rooms, not the busy global chat). */
  announceJoins: boolean;
};

const TYPING_MS = 4000;
const SAVE_EVERY_MS = 400;

const visibleStore = {
  subscribe(cb: () => void) {
    document.addEventListener("visibilitychange", cb);
    window.addEventListener("focus", cb);
    window.addEventListener("blur", cb);
    return () => {
      document.removeEventListener("visibilitychange", cb);
      window.removeEventListener("focus", cb);
      window.removeEventListener("blur", cb);
    };
  },
  get: () => document.visibilityState === "visible",
};

/** Phones show either the list or the conversation (the same width as in globals.css). */
const narrowStore = {
  query: "(max-width: 760px)",
  subscribe(cb: () => void) {
    const media = matchMedia(narrowStore.query);
    media.addEventListener("change", cb);
    return () => media.removeEventListener("change", cb);
  },
  get: () => matchMedia(narrowStore.query).matches,
};

/** How many messages from people not announced yet are held, and for how long. */
const EARLY_MAX = 50;
const EARLY_MS = 20_000;

export function toPerson(p: Participant): Person {
  return { identity: p.identity, name: p.name || "Guest", color: p.attributes?.color ?? "lilac" };
}

export function useChatEngine({ storageKey, groupName, announceJoins }: Options) {
  const room = useRoomContext();
  const me = room.localParticipant.identity;
  const [state, dispatch] = useReducer(chatReducer, undefined, () => loadSaved(storageKey, me));
  const participants = useParticipants();
  const tabVisible = useSyncExternalStore(visibleStore.subscribe, visibleStore.get, () => true);
  const narrow = useSyncExternalStore(narrowStore.subscribe, narrowStore.get, () => false);
  // On phones the list and the conversation take turns filling the screen. While the list
  // is up, the open conversation isn't being read.
  const [listOpen, setListOpen] = useState(true);
  const visible = tabVisible && !(narrow && listOpen);
  const blockedRaw = useSyncExternalStore(subscribeBlocked, readBlocked, () => null);
  const blocked = useMemo(() => new Set(parseBlocked(blockedRaw)), [blockedRaw]);
  const [typing, setTyping] = useState<Record<string, Record<string, number>>>({});
  const [error, setError] = useState<string | null>(null);

  // Handlers registered once read the latest view through refs (updated after render).
  const view = useRef({ active: state.active, visible, groupName, blocked });
  useEffect(() => {
    view.current = { active: state.active, visible, groupName, blocked };
  }, [state.active, visible, groupName, blocked]);

  const online = useMemo(
    () =>
      participants
        .filter((p) => !p.isLocal)
        .map(toPerson)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [participants],
  );
  const onlineIds = useMemo(() => new Set(online.map((p) => p.identity)), [online]);

  // Incoming packets.
  useEffect(() => {
    const flood = new SenderLimit(MESSAGE_LIMIT.max, MESSAGE_LIMIT.windowMs);
    const signals = new SenderLimit(SIGNAL_LIMIT.max, SIGNAL_LIMIT.windowMs);
    const early = new EarlyPackets<{ payload: Uint8Array; topic?: string }>(EARLY_MAX, EARLY_MS);
    const onData = (
      payload: Uint8Array,
      from?: RemoteParticipant,
      _kind?: unknown,
      topic?: string,
      _encryption?: unknown,
      identity?: string,
    ) => {
      if (!from) {
        // The server sets the identity, so it can be trusted before we've met its owner.
        if (identity && topic === CHAT_TOPIC) early.hold(identity, { payload, topic });
        return;
      }
      if (view.current.blocked.has(from.identity)) return;
      const packet = decodePacket(payload);
      if (!packet) return;

      // Read at arrival time: the identity is fixed for this connection.
      const self = room.localParticipant.identity;
      if (topic === TYPING_TOPIC && packet.t === "typing") {
        if (packet.to && packet.to !== self) return;
        if (!signals.allow(from.identity)) return;
        const key = packet.to ? dmKey(from.identity) : GROUP;
        setTyping((t) => ({ ...t, [key]: { ...t[key], [from.identity]: Date.now() + TYPING_MS } }));
        return;
      }
      if (topic !== CHAT_TOPIC) return;

      if (packet.t === "msg") {
        if (packet.to && packet.to !== self) return;
        if (!flood.allow(from.identity)) return;
        const key = packet.to ? dmKey(from.identity) : GROUP;
        const person = toPerson(from);
        const message: ChatMessage = {
          id: packet.id,
          from: from.identity,
          name: person.name,
          color: person.color,
          text: packet.text,
          at: Date.now(),
          mine: false,
        };
        const watching = view.current.visible && view.current.active === key;
        dispatch({ type: "message", key, message, peer: packet.to ? person : undefined, focused: view.current.visible });
        setTyping((t) => {
          if (!t[key]?.[from.identity]) return t;
          const rest = { ...t[key] };
          delete rest[from.identity];
          return { ...t, [key]: rest };
        });
        notify({
          kind: packet.to ? "direct" : "group",
          watching,
          title: packet.to ? person.name : `${person.name} in ${view.current.groupName}`,
          body: packet.text,
          tag: key,
        });
      } else if (packet.t === "seen") {
        if (!signals.allow(from.identity)) return;
        dispatch({ type: "seen", key: dmKey(from.identity), upTo: packet.upTo });
      }
    };
    // After the other listeners, so "Sara joined" comes before what Sara said.
    const met = (p: RemoteParticipant) =>
      queueMicrotask(() => early.take(p.identity).forEach(({ payload, topic }) => onData(payload, p, undefined, topic)));
    room.on(RoomEvent.DataReceived, onData).on(RoomEvent.ParticipantConnected, met);
    return () => {
      room.off(RoomEvent.DataReceived, onData).off(RoomEvent.ParticipantConnected, met);
    };
  }, [room]);

  // "Sara joined" / "Sara left" lines.
  useEffect(() => {
    if (!announceJoins) return;
    const line = (p: Participant, verb: string) =>
      dispatch({
        type: "message",
        key: GROUP,
        focused: true,
        message: {
          id: `sys-${verb}-${p.identity.slice(-8)}-${Date.now()}`.slice(0, 40),
          from: "system",
          name: "",
          color: "lilac",
          text: `${p.name || "Someone"} ${verb}`,
          at: Date.now(),
          mine: false,
          system: true,
        },
      });
    const joined = (p: Participant) => line(p, "joined");
    const left = (p: Participant) => line(p, "left");
    room.on(RoomEvent.ParticipantConnected, joined).on(RoomEvent.ParticipantDisconnected, left);
    return () => {
      room.off(RoomEvent.ParticipantConnected, joined).off(RoomEvent.ParticipantDisconnected, left);
    };
  }, [room, announceJoins]);

  // Expire typing indicators.
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setTyping((t) => {
        let changed = false;
        const next: typeof t = {};
        for (const [key, who] of Object.entries(t)) {
          const live = Object.fromEntries(Object.entries(who).filter(([, until]) => until > now));
          if (Object.keys(live).length !== Object.keys(who).length) changed = true;
          if (Object.keys(live).length) next[key] = live;
        }
        return changed ? next : t;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Opening a conversation (or coming back to the tab) marks it read.
  useEffect(() => {
    if (visible) dispatch({ type: "read", key: state.active });
  }, [visible, state.active]);

  // "Seen" receipts for direct messages you're looking at.
  const lastSeenSent = useRef<Record<string, string>>({});
  const activeConvo = state.convos[state.active];
  const newestIncoming = lastIncomingId(activeConvo);
  useEffect(() => {
    if (!visible || !isDm(state.active) || !newestIncoming) return;
    const peer = peerOf(state.active);
    if (lastSeenSent.current[peer] === newestIncoming || !onlineIds.has(peer) || blocked.has(peer)) return;
    lastSeenSent.current[peer] = newestIncoming;
    void room.localParticipant
      .publishData(encodePacket({ t: "seen", upTo: newestIncoming }), {
        reliable: true,
        topic: CHAT_TOPIC,
        destinationIdentities: [peer],
      })
      .catch(() => {});
  }, [visible, state.active, newestIncoming, onlineIds, blocked, room]);

  // Keep direct messages on this device (the global chat isn't saved). Written at most every
  // 400 ms, only when a direct message changed, and at once when the page is closed.
  const latest = useRef(state);
  const written = useRef(state);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const save = useCallback(() => {
    clearTimeout(saveTimer.current);
    saveTimer.current = undefined;
    if (!storageKey || !me || sameDms(written.current, latest.current)) return;
    written.current = latest.current;
    saveChats(storageKey, me, latest.current);
  }, [storageKey, me]);
  useEffect(() => {
    latest.current = state;
    if (storageKey && !saveTimer.current && !sameDms(written.current, state)) saveTimer.current = setTimeout(save, SAVE_EVERY_MS);
  }, [state, storageKey, save]);
  useEffect(() => {
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [save]);

  // "Delete saved chats" in Settings, or in another tab.
  useEffect(() => {
    if (!storageKey) return;
    return onChatsCleared(storageKey, () => dispatch({ type: "clear" }));
  }, [storageKey]);

  const [sending] = useState(() => new SenderLimit(SEND_LIMIT.max, SEND_LIMIT.windowMs));
  const send = useCallback(
    async (raw: string): Promise<boolean> => {
      const prepared = prepareText(raw);
      if ("error" in prepared) {
        setError(prepared.error);
        return false;
      }
      const now = Date.now();
      const key = state.active;
      const to = isDm(key) ? peerOf(key) : undefined;
      if (to && !onlineIds.has(to)) {
        setError("They're offline, so this message can't be delivered.");
        return false;
      }
      if (!sending.allow("me", now)) {
        setError(TOO_FAST);
        return false;
      }
      const id = newMessageId();
      try {
        await room.localParticipant.publishData(encodePacket({ t: "msg", id, text: prepared.text, to }), {
          reliable: true,
          topic: CHAT_TOPIC,
          destinationIdentities: to ? [to] : undefined,
        });
      } catch {
        setError("Message didn't send. Check your connection and try again.");
        return false;
      }
      countMessage();
      const meP = toPerson(room.localParticipant);
      dispatch({
        type: "message",
        key,
        focused: true,
        message: { id, from: me, name: meP.name, color: meP.color, text: prepared.text, at: now, mine: true, seen: false },
      });
      setError(null);
      return true;
    },
    [room, me, state.active, onlineIds, sending],
  );

  // Per conversation, so typing in the group doesn't silence a private chat right after.
  const lastTypingSent = useRef<Record<string, number>>({});
  const sendTyping = useCallback(() => {
    const now = Date.now();
    const key = state.active;
    if (now - (lastTypingSent.current[key] ?? 0) < 2500) return;
    lastTypingSent.current[key] = now;
    const to = isDm(key) ? peerOf(key) : undefined;
    if (to && !onlineIds.has(to)) return;
    void room.localParticipant
      // Reliable: a few bytes every 2.5 s at most, and lossy delivery can be skipped
      // entirely on some networks.
      .publishData(encodePacket({ t: "typing", to }), {
        reliable: true,
        topic: TYPING_TOPIC,
        destinationIdentities: to ? [to] : undefined,
      })
      .catch(() => {});
  }, [room, state.active, onlineIds]);

  const open = useCallback(
    (key: string) => {
      const peer = isDm(key) ? (online.find((p) => p.identity === peerOf(key)) ?? state.convos[key]?.peer) : undefined;
      dispatch({ type: "open", key, peer });
      setError(null);
    },
    [online, state.convos],
  );

  const typingNames = useCallback(
    (key: string): string[] => {
      const who = typing[key];
      if (!who) return [];
      return Object.keys(who)
        .map((id) => online.find((p) => p.identity === id)?.name)
        .filter((n): n is string => Boolean(n));
    },
    [typing, online],
  );

  return {
    me,
    state,
    online,
    onlineIds,
    blocked,
    setBlocked,
    listOpen,
    setListOpen,
    send,
    sendTyping,
    open,
    typingNames,
    error,
    setError,
  };
}

export type ChatEngine = ReturnType<typeof useChatEngine>;
