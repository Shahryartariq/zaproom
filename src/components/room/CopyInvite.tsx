"use client";

import { useState, useSyncExternalStore } from "react";
import { Icon } from "../Icon";

const noop = () => () => {};
/** Phones and tablets have a share sheet people know; on a desktop, copying the link is quicker. */
const canShare = () => typeof navigator.share === "function" && matchMedia("(pointer: coarse)").matches;

/** Opens the phone's share sheet with the invite link. Nothing on devices without one. */
export function ShareInvite({ roomId, title }: { roomId: string; title: string }) {
  const available = useSyncExternalStore(noop, canShare, () => false);
  if (!available) return null;
  return (
    <button
      type="button"
      className="btn"
      onClick={() => {
        // Closing the share sheet rejects; that's not an error.
        navigator.share({ title: `${title} on Zaproom`, url: `${location.origin}/r/${roomId}` }).catch(() => {});
      }}
    >
      Share
    </button>
  );
}

export function CopyInvite({ roomId }: { roomId: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    const url = `${location.origin}/r/${roomId}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      window.prompt("Copy this link", url);
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <button type="button" className="btn ghost" onClick={copy} aria-live="polite">
      <Icon name={copied ? "check" : "link"} />
      <span className="text">{copied ? "Link copied" : "Copy invite link"}</span>
    </button>
  );
}
