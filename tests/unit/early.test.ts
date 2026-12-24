import { describe, expect, it } from "vitest";
import { EarlyPackets } from "@/lib/chat/early";

describe("EarlyPackets", () => {
  it("gives a person's packets back once, in order, and leaves other people's", () => {
    const early = new EarlyPackets<string>(10, 1000);
    early.hold("ana", "hi", 0);
    early.hold("bo", "yo", 1);
    early.hold("ana", "you there?", 2);
    expect(early.take("ana", 3)).toEqual(["hi", "you there?"]);
    expect(early.take("ana", 3)).toEqual([]);
    expect(early.take("bo", 3)).toEqual(["yo"]);
  });

  it("forgets old packets and never holds more than the limit", () => {
    const early = new EarlyPackets<number>(3, 1000);
    early.hold("ana", 0, 0);
    expect(early.take("ana", 1000)).toEqual([]);
    for (let i = 1; i <= 10; i++) early.hold("ana", i, 2000);
    expect(early.take("ana", 2000)).toEqual([8, 9, 10]);
  });
});
