import { useEffect, useRef } from "react";

/**
 * Keeps a message list at its newest message as more arrive, unless the person scrolled
 * up to read. `follow()` goes back to following after sending. A new list element (give the
 * list a `key` for each conversation) always starts at its newest message.
 */
export function useStickToBottom<T extends HTMLElement>(ref: React.RefObject<T | null>, ...changes: unknown[]) {
  const stick = useRef(true);
  const last = useRef<T | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (el !== last.current) stick.current = true;
    last.current = el;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the caller lists what moves the bottom.
  }, changes);
  return {
    follow: () => {
      stick.current = true;
    },
    onScroll: (e: React.UIEvent<T>) => {
      const el = e.currentTarget;
      stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    },
  };
}
