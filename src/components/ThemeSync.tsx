"use client";

import { useEffect } from "react";
import { THEME_KEY, applyTheme, parseChoice } from "@/lib/theme";

/**
 * Keeps the theme right while the page is open: "Match device" follows the device, and a
 * choice made in another tab applies here too. On every page, not only while Settings is open.
 */
export function ThemeSync() {
  useEffect(() => {
    const choice = () => parseChoice(document.documentElement.dataset.choice);
    // The head script runs before the theme-color tag exists, so set that now.
    applyTheme(choice());
    const media = matchMedia("(prefers-color-scheme: dark)");
    const onDevice = () => {
      if (choice() === "system") applyTheme("system");
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_KEY) applyTheme(parseChoice(e.newValue));
    };
    media.addEventListener("change", onDevice);
    window.addEventListener("storage", onStorage);
    return () => {
      media.removeEventListener("change", onDevice);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return null;
}
