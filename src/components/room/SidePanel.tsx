"use client";

import { useChat, useParticipants, useIsSpeaking } from "@livekit/components-react";
import { Track, type Participant } from "livekit-client";
import { useId, useRef, useState } from "react";
import { countMessage } from "@/lib/activity";
import { SEND_LIMIT, SenderLimit, TOO_FAST } from "@/lib/chat/flood";
import { isEmojiOnly } from "@/lib/emoji";
import { Avatar } from "../Avatar";
import { EmojiPicker, useEmojiInsert } from "../chat/EmojiPicker";
import { sendsOnKey } from "../chat/sendsOnKey";
import { useFitHeight } from "../chat/fitHeight";
import { useStickToBottom } from "../chat/useStickToBottom";
import { Icon } from "../Icon";
import { useSettings } from "../settings/useSettings";

export type PanelTab = "chat" | "people";
type ChatApi = ReturnType<typeof useChat>;

export function SidePanel({
  tab,
  onTab,
  onClose,
  chat,
  draft,
  onDraft,
}: {
  tab: PanelTab;
  onTab: (t: PanelTab) => void;
  onClose: () => void;
  chat: ChatApi;
  draft: string;
  onDraft: (text: string) => void;
}) {
  const id = useId();
  const participants = useParticipants();
  const tabs = useRef<HTMLDivElement>(null);
  const labels: Record<PanelTab, string> = { chat: "Chat", people: `People (${participants.length})` };

  /** Arrow keys move between tabs, as in any tab list. */
  function onTabKey(e: React.KeyboardEvent) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const next = tab === "chat" ? "people" : "chat";
    onTab(next);
    tabs.current?.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
  }

  return (
    <aside className="panel-side" aria-label="Chat and people">
      <div className="tabs">
        <div role="tablist" aria-label="Chat and people" ref={tabs} onKeyDown={onTabKey}>
          {(["chat", "people"] as const).map((t) => (
            <button
              key={t}
              role="tab"
              id={`${id}-${t}`}
              data-tab={t}
              aria-selected={tab === t}
              aria-controls={`${id}-panel`}
              tabIndex={tab === t ? 0 : -1}
              onClick={() => onTab(t)}
            >
              {labels[t]}
            </button>
          ))}
        </div>
        <button className="btn ghost close" onClick={onClose} aria-label="Close panel">
          <Icon name="close" />
        </button>
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${tab}`} className="chat">
        {tab === "chat" ? (
          <Chat chat={chat} text={draft} setText={onDraft} />
        ) : (
          <ul className="people">
            {participants.map((p) => (
              <Person key={p.identity} p={p} />
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}

function Person({ p }: { p: Participant }) {
  const speaking = useIsSpeaking(p);
  const mic = p.getTrackPublication(Track.Source.Microphone);
  const cam = p.getTrackPublication(Track.Source.Camera);
  return (
    <li>
      <Avatar name={p.name || "Guest"} color={p.attributes?.color} size="s" speaking={speaking} />
      <span>{p.name || "Guest"}</span>
      {p.isLocal ? <em>you</em> : null}
      <Icon name={mic && !mic.isMuted ? "mic" : "micOff"} label={mic && !mic.isMuted ? "Mic on" : "Muted"} />
      <Icon name={cam && !cam.isMuted ? "cam" : "camOff"} label={cam && !cam.isMuted ? "Camera on" : "Camera off"} />
    </li>
  );
}

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

const MAX_TEXT = 1000;
/** Outside the component: closing and opening the panel doesn't start the count again. */
const sending = new SenderLimit(SEND_LIMIT.max, SEND_LIMIT.windowMs);

function Chat({ chat, text, setText }: { chat: ChatApi; text: string; setText: (text: string) => void }) {
  const [settings] = useSettings();
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const addEmoji = useEmojiInsert(inputRef, text, setText, MAX_TEXT);
  const { chatMessages, send, isSending } = chat;

  const { follow, onScroll } = useStickToBottom(listRef, chatMessages.length);
  useFitHeight(inputRef, text);

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    const message = text.trim();
    if (!message) return;
    if (message.length > MAX_TEXT) return setError("Keep messages under 1,000 characters.");
    if (!sending.allow("me")) return setError(TOO_FAST);
    try {
      await send(message);
      countMessage();
      setText("");
      setError(null);
      follow();
    } catch {
      setError("Message didn't send. Check your connection and try again.");
    }
  }

  return (
    <>
      <ol className="messages" ref={listRef} onScroll={onScroll} aria-live="polite" aria-label="Messages">
        {chatMessages.length === 0 ? (
          <li className="chat-empty">Messages are seen by everyone in the room and disappear when it closes.</li>
        ) : (
          chatMessages.map((m, i) => {
            const prev = chatMessages[i - 1];
            const sameAuthor = prev && prev.from?.identity === m.from?.identity && m.timestamp - prev.timestamp < 120_000;
            const name = m.from?.isLocal ? "You" : m.from?.name || "Someone";
            if (sameAuthor) {
              return (
                <li key={m.id} className="msg cont">
                  <p className={isEmojiOnly(m.message) ? "big-emoji" : undefined}>{m.message}</p>
                </li>
              );
            }
            return (
              <li key={m.id} className="msg">
                <Avatar name={m.from?.name || "?"} color={m.from?.attributes?.color} size="s" />
                <header>
                  <strong>{name}</strong>
                  <time dateTime={new Date(m.timestamp).toISOString()}>{timeFmt.format(m.timestamp)}</time>
                </header>
                <p className={isEmojiOnly(m.message) ? "big-emoji" : undefined}>{m.message}</p>
              </li>
            );
          })
        )}
      </ol>
      <form className="composer" onSubmit={submit}>
        <EmojiPicker onPick={addEmoji} />
        <label className="sr-only" htmlFor="chat-input">
          Message
        </label>
        <textarea
          id="chat-input"
          ref={inputRef}
          className="input"
          rows={1}
          value={text}
          maxLength={MAX_TEXT}
          placeholder="Write a message"
          onChange={(e) => {
            setText(e.target.value);
            if (error) setError(null);
          }}
          onKeyDown={(e) => {
            if (!sendsOnKey(e, settings.enterToSend)) return;
            e.preventDefault();
            void submit();
          }}
          aria-describedby={error ? "chat-error" : undefined}
        />
        <button className="btn primary" type="submit" disabled={isSending || !text.trim()} aria-label="Send message">
          <Icon name="send" />
        </button>
      </form>
      {error ? (
        <p className="form-error" id="chat-error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}
