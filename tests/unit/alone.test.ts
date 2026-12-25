import { describe, expect, it } from "vitest";
import { everyoneLeft } from "@/lib/alone";

describe("everyoneLeft", () => {
  it("is true once your match is gone and you're still connected", () => {
    expect(everyoneLeft({ hadCompany: true, people: 1, connected: true })).toBe(true);
  });
  it("is false while the connection is being rebuilt, before anyone came, and with company", () => {
    expect(everyoneLeft({ hadCompany: true, people: 1, connected: false })).toBe(false);
    expect(everyoneLeft({ hadCompany: false, people: 1, connected: true })).toBe(false);
    expect(everyoneLeft({ hadCompany: true, people: 2, connected: true })).toBe(false);
  });
});
