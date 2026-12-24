import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROOM, SECRET, claims, get, live, liveKitMock, newVisitor, nextHeadersMock, post, resetLive, useLiveKitEnv } from "./helpers";

vi.mock("next/headers", () => nextHeadersMock());
vi.mock("next/server", async (real) => ({ ...(await real<typeof import("next/server")>()), after: () => {} }));
vi.mock("@/lib/livekit.server", async (real) => liveKitMock(await real<typeof import("@/lib/livekit.server")>()));

const lobby = await import("@/app/api/rooms/route");
const room = await import("@/app/api/rooms/[id]/route");
const token = await import("@/app/api/token/route");
const chat = await import("@/app/api/chat/token/route");
const queue = await import("@/app/api/strangers/queue/route");
const match = await import("@/app/api/strangers/match/route");
const track = await import("@/app/api/t/route");
const { signTicket } = await import("@/lib/ticket");

const me = { name: "Sara Ahmed", color: "mint" };
const meta = { v: 1 as const, title: "Standup", topic: "Daily", visibility: "public" as const, kind: "video" as const, createdAt: 1 };
const DEVICE = "d".repeat(43);
const A = "st_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "st_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  useLiveKitEnv();
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  newVisitor();
  resetLive();
});

describe("every route that takes a POST", () => {
  const routes: [string, (r: Request) => Promise<Response>, unknown][] = [
    ["/api/rooms", lobby.POST, { title: "Standup", visibility: "public", kind: "video" }],
    ["/api/token", token.POST, { roomId: ROOM, ...me }],
    ["/api/chat/token", chat.POST, { ...me, device: DEVICE }],
    ["/api/strangers/queue", queue.POST, me],
    ["/api/strangers/match", match.POST, { ticket: "x" }],
  ];

  it.each(routes)("%s refuses other sites, wrong types, broken JSON and huge bodies", async (path, POST, body) => {
    expect((await POST(post(path, body, { "sec-fetch-site": "cross-site" }))).status).toBe(403);
    expect((await POST(post(path, body, { origin: "https://evil.example" }))).status).toBe(403);
    expect((await POST(post(path, body, { "content-type": "text/plain" }))).status).toBe(415);
    expect((await POST(post(path, "{nope"))).status).toBe(400);
    expect((await POST(post(path, "null"))).status).toBe(400);
    // Request objects carry no Content-Length, like a chunked upload: the size still counts.
    const huge = await POST(post(path, { ...(body as object), padding: "x".repeat(100_000) }));
    expect(huge.status).toBe(413);
  });

  it.each(routes)("%s says so when calls aren't configured", async (path, POST, body) => {
    delete process.env.LIVEKIT_API_SECRET;
    const res = await POST(post(path, body));
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: string }).error).toMatch(/switched on/);
  });
});

describe("rooms", () => {
  it("creates a room, finds it, and hands out a pass for it", async () => {
    const res = await lobby.POST(post("/api/rooms", { title: "  Late   night lofi ", visibility: "private", kind: "voice" }));
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const found = await room.GET(get(`/api/rooms/${id}`), params(id));
    expect(await found.json()).toEqual({ id, title: "Late night lofi", topic: "", kind: "voice", visibility: "private", count: 0 });

    const pass = await token.POST(post("/api/token", { roomId: id, ...me }));
    const c = claims(((await pass.json()) as { token: string }).token);
    expect(c.video).toMatchObject({ room: id, canPublish: true, canSubscribe: true });
    expect(c.video.canPublishSources).not.toContain("camera");
    expect(c.name).toBe("Sara Ahmed");
  });

  it("refuses bad details with a sentence to show", async () => {
    const bad = async (body: object) => {
      const res = await lobby.POST(post("/api/rooms", body));
      return [res.status, ((await res.json()) as { error: string }).error];
    };
    expect(await bad({ title: "x", visibility: "public", kind: "video" })).toEqual([400, "Give the room a name of at least 2 characters."]);
    expect(await bad({ title: "<script>", visibility: "public", kind: "video" })).toEqual([400, expect.stringMatching(/simple punctuation/)]);
    expect((await bad({ title: "Fine", visibility: "stranger", kind: "video" }))[0]).toBe(400);
    expect(live.rooms.size).toBe(0);
  });

  it("limits how many rooms one address can open", async () => {
    const make = () => lobby.POST(post("/api/rooms", { title: "Again", visibility: "public", kind: "text" }));
    const codes = [];
    for (let i = 0; i < 7; i++) codes.push((await make()).status);
    expect(codes).toEqual([201, 201, 201, 201, 201, 201, 429]);
    expect((await make()).headers.get("retry-after")).toMatch(/^\d+$/);
  });

  it("never reveals stranger rooms, unknown rooms or odd ids", async () => {
    live.rooms.set("s-0123456789abcdef", { meta: { ...meta, visibility: "stranger" }, count: 1 });
    for (const id of ["s-0123456789abcdef", "abc-defg-hjk", "zaproom-lounge", "../admin"]) {
      expect((await room.GET(get(`/api/rooms/${id}`), params(id))).status, id).toBe(404);
    }
    expect((await token.POST(post("/api/token", { roomId: "s-0123456789abcdef", ...me }))).status).toBe(404);
    expect((await token.POST(post("/api/token", { roomId: "zaproom-lounge", ...me }))).status).toBe(400);
  });

  it("turns people away from a full room", async () => {
    live.rooms.set(ROOM, { meta, count: 12 });
    const res = await token.POST(post("/api/token", { roomId: ROOM, ...me }));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toMatch(/full \(12 people\)/);
  });

  it("answers 502 with a plain sentence when LiveKit is down", async () => {
    live.down = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const answers = await Promise.all([
      room.GET(get(`/api/rooms/${ROOM}`), params(ROOM)),
      token.POST(post("/api/token", { roomId: ROOM, ...me })),
      chat.POST(post("/api/chat/token", { ...me, device: DEVICE })),
      queue.POST(post("/api/strangers/queue", me)),
      lobby.POST(post("/api/rooms", { title: "Standup", visibility: "public", kind: "video" })),
    ]);
    for (const res of answers) {
      expect(res.status).toBe(502);
      expect(((await res.json()) as { error: string }).error).toMatch(/Try again in a moment/);
    }
  });

  it("lets a whole office watch the lobby and wait in line from one address", async () => {
    // 15 people behind one address: the lobby refreshes every 5 s for each of them.
    for (let i = 0; i < 180; i++) expect((await lobby.GET(get("/api/rooms"))).status).toBe(200);
  });
});

describe("passes", () => {
  it("run out within minutes, so someone removed can't use an old one for hours", async () => {
    live.rooms.set(ROOM, { meta, count: 0 });
    const res = await token.POST(post("/api/token", { roomId: ROOM, ...me }));
    const c = claims(((await res.json()) as { token: string }).token);
    expect(c.exp - Date.now() / 1000).toBeLessThanOrEqual(15 * 60);
    expect(c.exp - Date.now() / 1000).toBeGreaterThan(5 * 60);
  });

  it("the global chat knows a browser again, and its pass can't publish audio or video", async () => {
    const join = async (device: string) => (await (await chat.POST(post("/api/chat/token", { ...me, device }))).json()) as { token: string; identity: string };
    const first = await join(DEVICE);
    expect((await join(DEVICE)).identity).toBe(first.identity);
    expect((await join("e".repeat(43))).identity).not.toBe(first.identity);
    expect(claims(first.token).video).toMatchObject({ canPublish: false, canPublishData: true });
    expect((await chat.POST(post("/api/chat/token", { ...me, device: "short" }))).status).toBe(400);
  });
});

describe("strangers", () => {
  const wait = (identity: string, joinedAtMs: number, name = "Guest One") => live.queue.push({ identity, joinedAtMs, name, color: "sky" });
  const ask = (identity: string) => match.POST(post("/api/strangers/match", { ticket: signTicket(identity, SECRET) }));

  it("a place in line can only listen", async () => {
    const res = (await (await queue.POST(post("/api/strangers/queue", me))).json()) as { token: string; ticket: string };
    expect(claims(res.token).video).toMatchObject({ canPublish: false, canPublishData: false, canSubscribe: false });
    expect(res.ticket).toBeTruthy();
  });

  it("pairs two people into the same private room", async () => {
    wait(A, 1);
    expect(await (await ask(A)).json()).toMatchObject({ status: "waiting" });
    wait(B, 2);
    const a = (await (await ask(A)).json()) as { status: string; roomId?: string };
    const b = (await (await ask(B)).json()) as { status: string; roomId?: string };
    const matched = [a, b].filter((x) => x.status === "matched");
    expect(matched.length).toBeGreaterThan(0);
    expect(live.rooms.size).toBe(1);
    // Whoever asked too early gets the same room next time.
    const again = (await (await ask(A)).json()) as { roomId: string; token: string };
    expect(again.roomId).toBe([...live.rooms.keys()][0]);
    expect(claims(again.token).video.room).toBe(again.roomId);
  });

  it("refuses a forged or missing ticket", async () => {
    expect((await match.POST(post("/api/strangers/match", { ticket: `${A}.99999999999.forged` }))).status).toBe(401);
    expect((await match.POST(post("/api/strangers/match", {}))).status).toBe(400);
  });

  it("keeps answering several people who wait behind one address", async () => {
    // Four people asking every 1.5 s is 160 requests a minute.
    for (let i = 0; i < 160; i++) expect((await ask(A)).status).toBe(200);
  });
});

describe("the visitor log", () => {
  it("does nothing without a database", async () => {
    expect((await track.POST(post("/api/t", { type: "view", path: "/" }))).status).toBe(204);
  });
});
