"use client";

import { useId, useSyncExternalStore } from "react";
import { writeStored } from "@/lib/storage";
import { THEME_KEY, applyTheme, parseChoice, type ThemeChoice } from "@/lib/theme";
import { Icon } from "./Icon";

const OPTIONS: { value: ThemeChoice; label: string; icon: "sun" | "moon" | "system" }[] = [
  { value: "light", label: "Light", icon: "sun" },
  { value: "dark", label: "Dark", icon: "moon" },
  { value: "system", label: "Match device", icon: "system" },
];

function readChoice(): ThemeChoice {
  return parseChoice(document.documentElement.dataset.choice);
}

/** The head script and applyTheme() write data-choice on <html>; watch it. */
function subscribeChoice(cb: () => void) {
  const observer = new MutationObserver(cb);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-choice"] });
  return () => observer.disconnect();
}

export function ThemeSwitch() {
  const id = useId();
  const choice = useSyncExternalStore(subscribeChoice, readChoice, () => null);

  function pick(next: ThemeChoice) {
    applyTheme(next);
    writeStored(THEME_KEY, next);
  }

  return (
    <div className="theme-switch" role="radiogroup" aria-label="Theme">
      {OPTIONS.map((o) => (
        <span key={o.value}>
          <input
            type="radio"
            id={`${id}-${o.value}`}
            name={`${id}-theme`}
            value={o.value}
            checked={choice === o.value}
            onChange={() => pick(o.value)}
          />
          <label htmlFor={`${id}-${o.value}`} title={o.label}>
            <Icon name={o.icon} />
            <span className="sr-only">{o.label}</span>
          </label>
        </span>
      ))}
    </div>
  );
}
