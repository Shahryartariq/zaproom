import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { announce, readStored, removeStored, subscribeStored, writeStored } from "@/lib/storage";
import { parseChoice } from "@/lib/theme";

function fakeStorage() {
  const store: Record<string, unknown> = {};
  Object.defineProperties(store, {
    getItem: { value: (k: string) => (Object.hasOwn(store, k) && k !== "getItem" ? store[k] : null) },
    setItem: { value: (k: string, v: string) => void (store[k] = v), configurable: true },
    removeItem: { value: (k: string) => void delete store[k] },
  });
  return store as unknown as Storage;
}

beforeEach(() => vi.stubGlobal("localStorage", fakeStorage()));
afterEach(() => {
  removeStored("");
  vi.unstubAllGlobals();
});

describe("stored values", () => {
  it("reads back what was written, and removes by prefix", () => {
    writeStored("zaproom:chat:lounge", "1");
    writeStored("zaproom:profile", "2");
    expect(readStored("zaproom:chat:lounge")).toBe("1");
    removeStored("zaproom:chat:");
    expect(readStored("zaproom:chat:lounge")).toBeNull();
    expect(readStored("zaproom:profile")).toBe("2");
  });

  it("keeps values in memory when storage is full, until it accepts them again", () => {
    const setItem = localStorage.setItem;
    let full = true;
    Object.defineProperty(localStorage, "setItem", {
      value: (k: string, v: string) => {
        if (full) throw new DOMException("full", "QuotaExceededError");
        setItem.call(localStorage, k, v);
      },
    });
    writeStored("k", "in memory");
    expect(localStorage.getItem("k")).toBeNull();
    expect(readStored("k")).toBe("in memory");
    full = false;
    writeStored("k", "on disk");
    expect(localStorage.getItem("k")).toBe("on disk");
    expect(readStored("k")).toBe("on disk");
  });

  it("works when even touching localStorage throws", () => {
    vi.stubGlobal("localStorage", undefined);
    expect(readStored("name")).toBeNull();
    writeStored("name", "Pat");
    expect(readStored("name")).toBe("Pat");
    removeStored("name");
    expect(readStored("name")).toBeNull();
  });
});

describe("subscribeStored", () => {
  it("hears this tab and other tabs, for its own key only", () => {
    const target = new EventTarget();
    vi.stubGlobal("window", target);
    const cb = vi.fn();
    const stop = subscribeStored("a", cb);
    announce("a");
    announce("b");
    const from = (key: string | null) => target.dispatchEvent(Object.assign(new Event("storage"), { key }));
    from("a");
    from("b");
    from(null); // Another tab cleared everything.
    expect(cb).toHaveBeenCalledTimes(3);
    stop();
    announce("a");
    from("a");
    expect(cb).toHaveBeenCalledTimes(3);
  });
});

it("parseChoice falls back to dark for anything unknown", () => {
  expect(["light", "system", "dark", "purple", null, undefined].map((v) => parseChoice(v))).toEqual(["light", "system", "dark", "dark", "dark", "dark"]);
});
