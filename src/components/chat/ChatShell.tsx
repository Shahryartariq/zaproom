"use client";

import { useConnectionState } from "@livekit/components-react";
import { ConnectionState } from "livekit-client";
import { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from "react";
import { MAX_TEXT } from "@/lib/chat/protocol";
import { isEmojiOnly } from "@/lib/emoji";
import { GROUP, dmKey, dmList, isDm, peerOf, type ChatMessage, type Conversation, type Person } from "@/lib/chat/state";
import { Avatar } from "../Avatar";
import { Icon } from "../Icon";
import { useSettings } from "../settings/useSettings";
import { EmojiPicker, useEmojiInsert } from "./EmojiPicker";
import { useFitHeight } from "./fitHeight";
import { sendsOnKey } from "./sendsOnKey";
import { useStickToBottom } from "./useStickToBottom";
import type { ChatEngine } from "./useChatEngine";

type Props = {
  chat: ChatEngine;
  groupName: string;
  groupHint: string;
  /** Extra buttons for the conversation header (Leave, for text rooms). */
  headerExtra?: React.ReactNode;
};

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "short", day: "numeric" });

function dayLabel(at: number): string {
  const d = new Date(at);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return dayFmt.format(d);
}

function preview(c: Conversation | undefined, blocked: ReadonlySet<string>): string {
  const last = c?.messages.findLast((m) => !blocked.has(m.from));
  if (!last) return "";
  return `${last.mine ? "You: " : ""}${last.text}`.replace(/\s+/g, " ");
}

export function ChatShell({ chat, groupName, groupHint, headerExtra }: Props) {
  const id = useId();
  const { state, online, onlineIds, blocked, open, listOpen, setListOpen } = chat;
  const [query, setQuery] = useState("");
  const q = useDeferredValue(query.trim().toLowerCase());
  const connection = useConnectionState();

  const dms = dmList(state);
  const group = state.convos[GROUP];
  const match = (name: string) => !q || name.toLowerCase().includes(q);
  const dmPeers = new Set(dms.map((c) => peerOf(c.key)));
  const shownDms = dms.filter((c) => match(c.peer?.name ?? ""));
  const shownOnline = online.filter((p) => match(p.name));
  const nothing = q !== "" && !match(groupName) && !shownDms.length && !shownOnline.length;

  function choose(key: string) {
    open(key);
    setListOpen(false);
  }

  return (
    <div className={listOpen ? "chat-app list-open" : "chat-app convo-open"}>
      <aside className="chat-side" aria-label="Conversations">
        <div className="chat-side-head">
          <label className="sr-only" htmlFor={`${id}-search`}>
            Search people and chats
          </label>
          <input
            id={`${id}-search`}
            className="input search"
            type="search"
            placeholder="Search people and chats"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <nav className="chat-lists" aria-label="Chats">
          <ul className="convo-list">
            {match(groupName) ? (
              <ConvoItem
                active={state.active === GROUP}
                onClick={() => choose(GROUP)}
                avatar={
                  <span className="group-avatar" aria-hidden="true">
                    <Icon name="people" />
                  </span>
                }
                title={groupName}
                subtitle={chat.typingNames(GROUP)[0] ? `${chat.typingNames(GROUP)[0]} is typing…` : preview(group, blocked) || groupHint}
                typing={chat.typingNames(GROUP).length > 0}
                time={group?.lastAt}
                unread={group?.unread ?? 0}
              />
            ) : null}
          </ul>

          {shownDms.length > 0 ? (
            <>
              <h2 className="list-title">Direct messages</h2>
              <ul className="convo-list">
                {shownDms.map((c) => {
                  const peer = c.peer;
                  const typing = chat.typingNames(c.key).length > 0;
                  return (
                    <ConvoItem
                      key={c.key}
                      active={state.active === c.key}
                      onClick={() => choose(c.key)}
                      avatar={<PersonAvatar person={peer} online={onlineIds.has(peerOf(c.key))} />}
                      title={peer?.name ?? "Someone"}
                      subtitle={blocked.has(peerOf(c.key)) ? "Blocked" : typing ? "typing…" : preview(c, blocked)}
                      typing={typing}
                      time={c.lastAt}
                      unread={c.unread}
                    />
                  );
                })}
              </ul>
            </>
          ) : null}

          <p className="sr-only" role="status">
            {nothing ? `Nobody matches ${query.trim()}.` : ""}
          </p>
          {nothing ? (
            <p className="list-empty" aria-hidden="true">
              Nobody matches “{query.trim()}”.
            </p>
          ) : null}
          <h2 className="list-title">
            Online now <span className="count-pill">{online.length}</span>
          </h2>
          {online.length === 0 ? (
            <p className="list-empty">Nobody else is here yet. Share the link and say hi when they arrive.</p>
          ) : (
            <ul className="people-list">
              {shownOnline.map((p) => (
                <li key={p.identity}>
                  <button className="person-btn" onClick={() => choose(dmKey(p.identity))} aria-label={`Message ${p.name}`}>
                    <PersonAvatar person={p} online />
                    <span className="person-name">{p.name}</span>
                    {blocked.has(p.identity) ? (
                      <span className="hint">Blocked</span>
                    ) : dmPeers.has(p.identity) ? null : (
                      <span className="hint">Say hi</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </nav>
        {connection !== ConnectionState.Connected ? (
          <p className="conn-banner" role="status">
            {connection === ConnectionState.Reconnecting ? "Reconnecting…" : "Connecting…"}
          </p>
        ) : null}
      </aside>

      <Conversation
        chat={chat}
        groupName={groupName}
        groupHint={groupHint}
        onBack={() => setListOpen(true)}
        headerExtra={headerExtra}
      />
    </div>
  );
}

function PersonAvatar({ person, online }: { person?: Person; online: boolean }) {
  return (
    <span className="avatar-wrap">
      <Avatar name={person?.name ?? "?"} color={person?.color} size="s" />
      {online ? <span className="online-dot" aria-hidden="true" /> : null}
    </span>
  );
}

function ConvoItem(props: {
  active: boolean;
  onClick: () => void;
  avatar: React.ReactNode;
  title: string;
  subtitle: string;
  typing: boolean;
  time?: number;
  unread: number;
}) {
  return (
    <li>
      <button
        className={props.active ? "convo-item active" : "convo-item"}
        onClick={props.onClick}
        aria-current={props.active ? "true" : undefined}
      >
        {props.avatar}
        <span className="convo-text">
          <span className="convo-top">
            <strong>{props.title}</strong>
            {props.time ? <time>{timeFmt.format(props.time)}</time> : null}
          </span>
          <span className="convo-bottom">
            <span className={props.typing ? "convo-sub typing" : "convo-sub"}>{props.subtitle}</span>
            {props.unread ? (
              <span className="unread" aria-label={`${props.unread} unread`}>
                {props.unread > 99 ? "99+" : props.unread}
              </span>
            ) : null}
          </span>
        </span>
      </button>
    </li>
  );
}

function Conversation({
  chat,
  groupName,
  groupHint,
  onBack,
  headerExtra,
}: {
  chat: ChatEngine;
  groupName: string;
  groupHint: string;
  onBack: () => void;
  headerExtra?: React.ReactNode;
}) {
  const { state, online, onlineIds, blocked, setBlocked, send, sendTyping, error, setError } = chat;
  const [settings] = useSettings();
  const listRef = useRef<HTMLOListElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const key = state.active;
  const convo = state.convos[key];
  const messages = useMemo(() => (convo?.messages ?? []).filter((m) => !blocked.has(m.from)), [convo, blocked]);
  // One draft for each conversation: words meant for one person never end up in the group.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const text = drafts[key] ?? "";
  const setText = useCallback((next: string) => setDrafts((d) => ({ ...d, [key]: next })), [key]);
  const dm = isDm(key);
  const peer = dm ? (online.find((p) => p.identity === peerOf(key)) ?? convo?.peer) : undefined;
  const peerOnline = dm && onlineIds.has(peerOf(key));
  const isBlocked = dm && blocked.has(peerOf(key));
  const closed = dm && (!peerOnline || isBlocked);
  const typing = chat.typingNames(key);
  const insertEmoji = useEmojiInsert(inputRef, text, setText, MAX_TEXT);
  function addEmoji(emoji: string) {
    insertEmoji(emoji);
    if (error) setError(null);
    sendTyping();
  }

  // The list is a new element for each conversation, so it always opens at its newest message.
  const newest = messages.at(-1)?.id;
  const { follow, onScroll } = useStickToBottom(listRef, newest, key, typing.length);
  useFitHeight(inputRef, text);

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, [key]);

  async function submit() {
    const sent = text;
    if (!(await send(sent))) return;
    // Only this conversation's draft, and not if more was typed while it was sending.
    setDrafts((d) => (d[key] === sent ? { ...d, [key]: "" } : d));
    follow();
  }

  const status = dm
    ? isBlocked
      ? "blocked"
      : typing.length
      ? "typing…"
      : peerOnline
        ? "online"
        : "offline"
    : typing.length
      ? `${typing.slice(0, 2).join(", ")} ${typing.length > 1 ? "are" : "is"} typing…`
      : `${online.length + 1} online`;

  return (
    <section className="chat-main" aria-label={dm ? `Chat with ${peer?.name ?? "someone"}` : groupName}>
      <header className="chat-head">
        <button className="btn ghost back" onClick={onBack} aria-label="Back to chats">
          <Icon name="back" />
        </button>
        {dm ? (
          <PersonAvatar person={peer} online={Boolean(peerOnline)} />
        ) : (
          <span className="group-avatar" aria-hidden="true">
            <Icon name="people" />
          </span>
        )}
        <div className="chat-title">
          <h1>{dm ? (peer?.name ?? "Someone") : groupName}</h1>
          <p className={typing.length ? "typing" : undefined} aria-live="polite">
            {status}
          </p>
        </div>
        <span className="spacer" />
        {dm ? (
          <button className="btn ghost small" onClick={() => setBlocked(peerOf(key), !isBlocked)}>
            {isBlocked ? "Unblock" : "Block"}
          </button>
        ) : null}
        {headerExtra}
      </header>

      <ol
        key={key}
        className="chat-messages"
        data-dm={dm || undefined}
        ref={listRef}
        aria-label="Messages"
        aria-live="polite"
        onScroll={onScroll}
      >
        {messages.length === 0 ? (
          <li className="chat-empty-state">
            {dm ? (
              <>
                <strong>Say hi to {peer?.name ?? "them"}</strong>
                <span>Only the two of you see these messages. They&apos;re kept on your devices, never on a server.</span>
              </>
            ) : (
              <>
                <strong>{groupHint}</strong>
                <span>Everyone here sees these messages. Messages sent before you arrived aren&apos;t shown.</span>
              </>
            )}
          </li>
        ) : (
          messages.map((m, i) => <Bubble key={`${m.from}-${m.id}`} m={m} prev={messages[i - 1]} dm={dm} />)
        )}
        {typing.length ? (
          <li className="typing-row" aria-hidden="true">
            <span className="dots">
              <i />
              <i />
              <i />
            </span>
          </li>
        ) : null}
      </ol>

      {isBlocked ? (
        <p className="chat-note" role="status">
          You blocked {peer?.name ?? "them"} on this device. Their messages are hidden everywhere in the chat, and they aren&apos;t told.
        </p>
      ) : dm && !peerOnline ? (
        <p className="chat-note" role="status">
          {peer?.name ?? "They"} went offline. You can read your chat, but new messages can&apos;t be delivered until they&apos;re back.
        </p>
      ) : null}
      {error ? (
        <p className="form-error chat-error" role="alert">
          {error}
        </p>
      ) : null}

      <form
        className="chat-composer"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <EmojiPicker onPick={addEmoji} disabled={closed} />
        <label className="sr-only" htmlFor="chat-text">
          Message
        </label>
        <textarea
          id="chat-text"
          ref={inputRef}
          className="input"
          rows={1}
          value={text}
          maxLength={MAX_TEXT}
          disabled={closed}
          placeholder={dm ? `Message ${peer?.name ?? ""}` : `Message ${groupName}`}
          onChange={(e) => {
            setText(e.target.value);
            if (error) setError(null);
            if (e.target.value) sendTyping();
          }}
          onKeyDown={(e) => {
            if (!sendsOnKey(e, settings.enterToSend)) return;
            e.preventDefault();
            void submit();
          }}
        />
        <button className="btn primary send" type="submit" disabled={!text.trim() || closed} aria-label="Send message">
          <Icon name="send" />
        </button>
      </form>
    </section>
  );
}

function Bubble({ m, prev, dm }: { m: ChatMessage; prev?: ChatMessage; dm: boolean }) {
  const newDay = !prev || new Date(prev.at).toDateString() !== new Date(m.at).toDateString();
  const grouped = !newDay && prev && !prev.system && prev.from === m.from && m.at - prev.at < 120_000;
  return (
    <>
      {newDay ? (
        <li className="day-divider">
          <span>{dayLabel(m.at)}</span>
        </li>
      ) : null}
      {m.system ? (
        <li className="system-line">{m.text}</li>
      ) : (
        <li className={["bubble-row", m.mine ? "mine" : "theirs", grouped ? "grouped" : ""].join(" ").trim()}>
          {!m.mine && !dm && !grouped ? <Avatar name={m.name} color={m.color} size="xs" /> : null}
          <div className="bubble">
            {!m.mine && !dm && !grouped ? <span className={`bubble-name c-${m.color}`}>{m.name}</span> : null}
            <p className={isEmojiOnly(m.text) ? "big-emoji" : undefined}>{m.text}</p>
            <span className="bubble-meta">
              <time dateTime={new Date(m.at).toISOString()}>{timeFmt.format(m.at)}</time>
              {m.mine && dm ? (
                <span className={m.seen ? "ticks seen" : "ticks"} role="img" aria-label={m.seen ? "Seen" : "Sent"}>
                  {m.seen ? "✓✓" : "✓"}
                </span>
              ) : null}
            </span>
          </div>
        </li>
      )}
    </>
  );
}
