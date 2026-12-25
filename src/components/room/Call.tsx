"use client";

import {
  LiveKitRoom,
  RoomAudioRenderer,
  useAudioPlayback,
  useChat,
  useConnectionState,
  useParticipants,
  useRoomContext,
  useTracks,
} from "@livekit/components-react";
import { ConnectionState, DisconnectReason, RoomEvent, Track, type Participant } from "livekit-client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../Icon";
import { notify } from "../settings/notify";
import { ControlBar } from "./ControlBar";
import { CopyInvite } from "./CopyInvite";
import { Reactions, useReactions } from "./Reactions";
import { LEFT_AFTER_MS, everyoneLeft } from "@/lib/alone";
import { limitBySender } from "@/lib/chat/flood";
import { CALL_CONNECT_FAILED } from "@/lib/fetch-json";
import { deviceProblem, isDeviceError } from "@/lib/media";
import { SidePanel, type PanelTab } from "./SidePanel";
import { Tile } from "./Tile";
import type { Connection, MediaChoices, RoomInfo } from "./types";

type Props = {
  info: RoomInfo;
  conn: Connection;
  media: MediaChoices;
  onLeave: (reason: string) => void;
  /** Extra controls for the top bar (the stranger screen's Next button). */
  topExtra?: React.ReactNode;
  /** Called when everyone else has left (strangers: your match hung up). */
  onAlone?: (why: "left" | "no-show") => void;
  /** Strangers: give up if nobody else arrives within this time. */
  noShowMs?: number;
};

export function Call({ info, conn, media, onLeave, topExtra, onAlone, noShowMs }: Props) {
  const leftOnPurpose = useRef(false);
  const connected = useRef(false);
  const ended = useRef(false);
  const end = (reason: string) => {
    if (ended.current) return;
    ended.current = true;
    onLeave(reason);
  };
  const voice = info.kind === "voice";

  const roomOptions = useMemo(
    () => ({
      adaptiveStream: true,
      dynacast: true,
      videoCaptureDefaults: { resolution: { width: 1280, height: 720, frameRate: 30 } },
      audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    }),
    [],
  );

  // Stable objects: LiveKitRoom re-applies capture options when these change.
  const audio = useMemo(
    () => (media.audio ? (media.audioDeviceId ? { deviceId: media.audioDeviceId } : true) : false),
    [media.audio, media.audioDeviceId],
  );
  const video = useMemo(
    () => (!voice && media.video ? (media.videoDeviceId ? { deviceId: media.videoDeviceId } : true) : false),
    [voice, media.video, media.videoDeviceId],
  );

  return (
    <LiveKitRoom
      className="call"
      serverUrl={conn.url}
      token={conn.token}
      connect
      audio={audio}
      video={video}
      options={roomOptions}
      onConnected={() => (connected.current = true)}
      onDisconnected={(reason) => {
        if (leftOnPurpose.current) return end("You can rejoin while the room is open.");
        end(disconnectMessage(reason));
      }}
      onError={(e) => {
        if (/client initiated/i.test(e.message)) return;
        // A blocked or missing microphone or camera has its own notice; the call goes on without it.
        if (isDeviceError(e)) return;
        console.error("[call]", e);
        // The call never connected: explain instead of showing "Connecting…" forever.
        if (!connected.current) end(CALL_CONNECT_FAILED);
      }}
    >
      <CallInner
        info={info}
        topExtra={topExtra}
        onAlone={onAlone}
        noShowMs={noShowMs}
        markLeaving={() => (leftOnPurpose.current = true)}
      />
      <RoomAudioRenderer />
    </LiveKitRoom>
  );
}

function disconnectMessage(reason?: DisconnectReason): string {
  switch (reason) {
    case DisconnectReason.ROOM_DELETED:
      return "The room closed.";
    case DisconnectReason.PARTICIPANT_REMOVED:
      return "You were removed from the room.";
    case DisconnectReason.DUPLICATE_IDENTITY:
      return "You joined this room from another tab.";
    case DisconnectReason.ROOM_CLOSED:
      return "The room closed.";
    default:
      return "The connection dropped. Check your internet and rejoin.";
  }
}

function CallInner({
  info,
  topExtra,
  onAlone,
  noShowMs,
  markLeaving,
}: {
  info: RoomInfo;
  topExtra?: React.ReactNode;
  onAlone?: (why: "left" | "no-show") => void;
  noShowMs?: number;
  markLeaving: () => void;
}) {
  const room = useRoomContext();
  const state = useConnectionState();
  const participants = useParticipants();
  const { canPlayAudio, startAudio } = useAudioPlayback();
  const [panel, setPanel] = useState<PanelTab | null>(null);
  const toasts = useCallToasts();
  const reactions = useReactions();
  const rawChat = useChat();
  // Drop messages from anyone sending far faster than a person can type.
  const me = room.localParticipant.identity;
  const shown = useMemo(() => limitBySender(rawChat.chatMessages, me), [rawChat.chatMessages, me]);
  const chat = useMemo(() => ({ ...rawChat, chatMessages: shown }), [rawChat, shown]);
  // Kept here so a half-written message survives closing the panel.
  const [draft, setDraft] = useState("");
  const unread = useUnread(chat.chatMessages, panel === "chat", me);
  useChatSound(chat.chatMessages, panel === "chat", me, info.title);

  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false },
  );
  const screens = tracks.filter((t) => t.source === Track.Source.ScreenShare);
  const cameras = tracks.filter((t) => t.source === Track.Source.Camera);

  // Strangers: when your match leaves, the call is over.
  const hadCompany = useRef(false);
  const alone = useRef(onAlone);
  useEffect(() => {
    alone.current = onAlone;
  });
  useEffect(() => {
    if (participants.length > 1) hadCompany.current = true;
    const connected = state === ConnectionState.Connected;
    if (!everyoneLeft({ hadCompany: hadCompany.current, people: participants.length, connected })) return;
    const timer = setTimeout(() => alone.current?.("left"), LEFT_AFTER_MS);
    return () => clearTimeout(timer);
  }, [participants.length, state]);
  useEffect(() => {
    if (!noShowMs) return;
    const timer = setTimeout(() => {
      if (!hadCompany.current) alone.current?.("no-show");
    }, noShowMs);
    return () => clearTimeout(timer);
  }, [noShowMs]);

  function leave() {
    markLeaving();
    void room.disconnect();
  }

  const stranger = info.visibility === "stranger";

  return (
    <>
      <div className="call-top">
        <h1>{stranger ? "Meet a stranger" : info.title}</h1>
        <span className="chip">
          <Icon name="people" />
          {participants.length}
        </span>
        {state === ConnectionState.Reconnecting ? (
          <span className="chip" role="status">
            Reconnecting…
          </span>
        ) : state === ConnectionState.Connecting ? (
          <span className="chip" role="status">
            Connecting…
          </span>
        ) : null}
        <span className="spacer" />
        {!stranger ? <CopyInvite roomId={info.id} /> : null}
        {topExtra}
      </div>

      <div className={panel ? "call-body with-panel" : "call-body"}>
        <section className={screens.length ? "stage has-screen" : "stage"} aria-label="People in the call">
          {screens.length ? (
            <div className="screens">
              {screens.map((t) => (
                <Tile key={`${t.participant.identity}-screen`} trackRef={t} screen />
              ))}
            </div>
          ) : null}
          <div className="grid" data-count={Math.min(cameras.length, 6)} data-many={cameras.length > 6 || undefined}>
            {cameras.map((t) => (
              <Tile key={`${t.participant.identity}-cam`} trackRef={t} />
            ))}
          </div>
          {stranger && participants.length === 1 && state === ConnectionState.Connected ? (
            <p className="chip waiting-chip" role="status">
              Waiting for your match to connect…
            </p>
          ) : null}
          <Reactions items={reactions.items} />
        </section>
        {panel ? <SidePanel tab={panel} onTab={setPanel} onClose={() => setPanel(null)} chat={chat} draft={draft} onDraft={setDraft} /> : null}
      </div>

      <ControlBar
        voice={info.kind === "voice"}
        panel={panel}
        onPanel={(tab) => setPanel((cur) => (cur === tab ? null : tab))}
        unread={unread}
        onReact={reactions.send}
        onLeave={leave}
        leaveLabel={stranger ? "End" : "Leave"}
      />

      <div className="toast-stack">
        <div className="toasts" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className="toast">
              {t.text}
            </div>
          ))}
        </div>
        {!canPlayAudio ? (
          <button className="btn primary" onClick={() => void startAudio()}>
            Tap to hear the room
          </button>
        ) : null}
      </div>
    </>
  );
}

/** Join and leave notices, plus camera and microphone problems. */
function useCallToasts() {
  const room = useRoomContext();
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  useEffect(() => {
    let n = 0;
    const push = (text: string, ms = 3500) => {
      const id = ++n;
      setToasts((t) => [...t.filter((x) => x.text !== text).slice(-2), { id, text }]);
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), ms);
    };
    const joined = (p: Participant) => push(`${p.name || "Someone"} joined`);
    const left = (p: Participant) => push(`${p.name || "Someone"} left`);
    const device = (e: Error) => push(deviceProblem(e), 7000);
    room
      .on(RoomEvent.ParticipantConnected, joined)
      .on(RoomEvent.ParticipantDisconnected, left)
      .on(RoomEvent.MediaDevicesError, device);
    return () => {
      room
        .off(RoomEvent.ParticipantConnected, joined)
        .off(RoomEvent.ParticipantDisconnected, left)
        .off(RoomEvent.MediaDevicesError, device);
    };
  }, [room]);
  return toasts;
}

function useUnread(messages: { id: string; from?: Participant }[], open: boolean, me: string): number {
  const [seen, setSeen] = useState(0);
  const total = messages.length;
  // Adjusting state during render: everything is read while the chat is open.
  if (open && seen !== total) setSeen(total);
  if (open) return 0;
  return messages.slice(seen).filter((m) => m.from?.identity !== me).length;
}

/** Plays the notification sound for chat messages that arrive while chat is closed. */
function useChatSound(messages: { id: string; message: string; from?: Participant }[], open: boolean, me: string, room: string) {
  const seen = useRef(messages.length);
  useEffect(() => {
    const fresh = messages.slice(seen.current);
    seen.current = messages.length;
    const last = fresh.filter((m) => m.from?.identity !== me).at(-1);
    if (!last) return;
    notify({
      kind: "call",
      watching: open && document.visibilityState === "visible",
      title: `${last.from?.name || "Someone"} in ${room}`,
      body: last.message,
      tag: `call-${room}`,
    });
  }, [messages, open, me, room]);
}
