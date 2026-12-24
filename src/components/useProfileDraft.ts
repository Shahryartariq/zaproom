"use client";

import { useState } from "react";
import { profileSchema, type AvatarColorId, type Profile } from "@/lib/profile";
import { useProfile } from "./ProfileProvider";

const START_COLOR: AvatarColorId = "tangerine";

/** Editable copy of the saved name and colour. `commit()` validates and saves it. */
export function useProfileDraft() {
  const { profile, ready, save, suggestedColor } = useProfile();
  const [name, setName] = useState("");
  const [color, setColor] = useState<AvatarColorId>(START_COLOR);
  const [error, setError] = useState<string | null>(null);
  // What the draft was last filled from, so later changes elsewhere (Settings) can flow
  // in without overwriting anything the person is typing here.
  const [loadedFrom, setLoadedFrom] = useState<{ name: string; color: AvatarColorId } | null>(null);
  const saved = ready ? { name: profile?.name ?? "", color: profile?.color ?? suggestedColor } : null;
  if (saved && (!loadedFrom || loadedFrom.name !== saved.name || loadedFrom.color !== saved.color)) {
    const from = loadedFrom ?? { name: "", color: START_COLOR };
    const untouched = name === from.name && color === from.color;
    setLoadedFrom(saved);
    // The first time, each is filled in on its own: a name typed while the page was still
    // loading is kept, and still gets a colour.
    if (untouched || (!loadedFrom && name === from.name)) setName(saved.name);
    if (untouched || (!loadedFrom && color === from.color)) setColor(saved.color);
  }

  function commit(): Profile | null {
    const parsed = profileSchema.safeParse({ name, color });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check your name.");
      return null;
    }
    setError(null);
    save(parsed.data);
    return parsed.data;
  }

  return {
    name,
    color,
    error,
    ready,
    setName: (v: string) => {
      setName(v);
      if (error) setError(null);
    },
    setColor,
    commit,
  };
}
