"use client";

import { useEffectEvent, useLayoutEffect, useRef } from "react";

/**
 * Keeps what someone enters while the page's scripts are still loading. The fields are on
 * screen before React is, and React would put them back to their starting values.
 * Give the ref to a text input, or to an element around a group of radio buttons.
 */
export function useTypedEarly<T extends HTMLElement>(value: string, onChange: (value: string) => void) {
  const ref = useRef<T>(null);
  const take = useEffectEvent(() => {
    const el = ref.current;
    const input = el instanceof HTMLInputElement ? el : el?.querySelector<HTMLInputElement>("input:checked");
    if (input && input.value !== value) onChange(input.value);
  });
  // Layout effect: before the saved name is filled in.
  useLayoutEffect(() => take(), []);
  return ref;
}
