import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SECRET, form, get, later, live, liveKitMock, newVisitor, nextHeadersMock, post, request, resetLive, settle, useLiveKitEnv, ROOM } from "./helpers";

vi.mock("next/headers", () => nextHeadersMock());
vi.mock("next/server", async (real) => ({
  ...(await real<typeof import("next/server")>()),
  after: (work: () => Promise<unknown>) => void later.push(work()),
}));
vi.mock("@/lib/livekit.server", async (real) => liveKitMock(await real<typeof import("@/lib/livekit.server")>()));

const url = process.env.TEST_DATABASE_URL;
/** Its own Postgres schema, so this file can run next to the other database tests. */
const SCHEMA = "zr_routes_test";
const suite = url ? describe : describe.skip;

const { db, closeDb } = await import("@/lib/db");
const { signTicket } = await import("@/lib/ticket");
const { ADMIN_COOKIE, createSession } = await import("@/lib/admin-auth");
const token = await import("@/app/api/token/route");
const chat = await import("@/app/api/chat/token/route");
const rooms = await import("@/app/api/rooms/route");
const queue = await import("@/app/api/strangers/queue/route");
const match = await import("@/app/api/strangers/match/route");
const track = await import("@/app/api/t/route");
const adminRooms = await import("@/app/api/admin/rooms/route");
const adminVisitors = await import("@/app/api/admin/visitors/route");
const adminExport = await import("@/app/api/admin/export/route");
const { blockVisitor } = await import("@/lib/visitors.server");

const me = { name: "Sara Ahmed", color: "mint" };
const DEVICE = "d".repeat(43);
const ME = "st_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "st_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const VISITOR = "zr_vid";
const signIn = () => request.cookies.set(ADMIN_COOKIE, createSession());

async function visit(path = "/"): Promise<string> {
  const res = await track.POST(post("/api/t", { type: "view", path }));
  const id = /zr_vid=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")?.[1];
  expect(id).toBeTruthy();
  request.cookies.set(VISITOR, id!);
  return id!;
}

suite("routes with the visitor log", () => {
  let sql: NonNullable<Awaited<ReturnType<typeof db>>>;

  beforeAll(async () => {
    const admin = (await import("postgres")).default(url!, { onnotice: () => {} });
    await admin.unsafe(`drop schema if exists ${SCHEMA} cascade; create schema ${SCHEMA}`);
    await admin.end();
    process.env.DATABASE_URL = `${url}?search_path=${SCHEMA}`;
    sql = (await db())!;
  });
  afterAll(async () => {
    await settle();
    await closeDb();
  });
  beforeEach(() => {
    useLiveKitEnv();
    newVisitor();
    resetLive();
  });

  it("records a visit, its time, and what the person did", async () => {
    const id = await visit("/?utm_source=linkedin");
    live.rooms.set(ROOM, { meta: { v: 1, title: "Standup", topic: "", visibility: "public", kind: "video", createdAt: 1 }, count: 0 });
    expect((await token.POST(post("/api/token", { roomId: ROOM, ...me }))).status).toBe(200);
    await settle();
    const [v] = await sql`select page_views, names, utm_source from zr_visitors where id = ${id}`;
    expect(v).toMatchObject({ page_views: 1, names: ["Sara Ahmed"], utm_source: "linkedin" });
    const events = await sql`select type, room from zr_events where visitor_id = ${id}`;
    expect(events).toMatchObject([{ type: "room_joined", room: ROOM }]);
  });

  it("a path that isn't a valid address is still recorded", async () => {
    const res = await track.POST(post("/api/t", { type: "view", path: "//" }));
    expect(res.status).toBe(200);
  });

  it("someone blocked gets no pass from any door, the stranger line included", async () => {
    const id = await visit();
    // Already waiting in line when the block starts.
    live.queue.push({ identity: ME, joinedAtMs: 1, name: "Sara Ahmed", color: "mint" }, { identity: OTHER, joinedAtMs: 2, name: "Other", color: "sky" });
    await blockVisitor(sql, id, 1, "test");
    live.rooms.set(ROOM, { meta: { v: 1, title: "Standup", topic: "", visibility: "public", kind: "video", createdAt: 1 }, count: 0 });
    const doors = [
      await token.POST(post("/api/token", { roomId: ROOM, ...me })),
      await chat.POST(post("/api/chat/token", { ...me, device: DEVICE })),
      await rooms.POST(post("/api/rooms", { title: "Mine", visibility: "public", kind: "video" })),
      await queue.POST(post("/api/strangers/queue", me)),
      await match.POST(post("/api/strangers/match", { ticket: signTicket(ME, SECRET) })),
    ];
    for (const res of doors) {
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "You can't join right now. Try again later." });
    }
    // And no room was opened for the pair.
    expect([...live.rooms.keys()]).toEqual([ROOM]);
  });

  it("admin actions need a signed-in admin", async () => {
    const id = await visit();
    const tries = [
      await adminExport.GET(get("/api/admin/export?range=7")),
      await adminVisitors.POST(form("/api/admin/visitors", { id, action: "delete", confirm: "delete" })),
      await adminRooms.POST(form("/api/admin/rooms", { action: "close", room: ROOM })),
    ];
    expect(tries.map((r) => r.status)).toEqual([401, 401, 401]);
    request.cookies.set(ADMIN_COOKIE, `${createSession()}x`);
    expect((await adminExport.GET(get("/api/admin/export?range=7"))).status).toBe(401);
    expect(await sql`select 1 from zr_visitors where id = ${id}`).toHaveLength(1);
  });

  it("the admin can block, unblock, export and delete a visitor", async () => {
    const id = await visit();
    signIn();
    const act = async (fields: Record<string, string>) => (await adminVisitors.POST(form("/api/admin/visitors", { id, ...fields }))).headers.get("location");
    expect(await act({ action: "block", hours: "24" })).toContain("done=blocked");
    expect(await act({ action: "block", hours: "9999" })).toContain("error=input");
    expect(await act({ action: "unblock" })).toContain("done=unblocked");
    const csv = await (await adminExport.GET(get("/api/admin/export?range=7"))).text();
    expect(csv).toContain(id);
    expect(csv.split("\r\n")[0]).toContain("id,first_seen");
    expect(await act({ action: "delete" })).toContain("error=confirm");
    expect(await act({ action: "delete", confirm: "delete" })).toContain("done=deleted");
    expect(await sql`select 1 from zr_visitors where id = ${id}`).toHaveLength(0);
  });
});

describe("when the database is down", () => {
  beforeEach(async () => {
    await closeDb();
    useLiveKitEnv();
    newVisitor();
    resetLive();
    vi.spyOn(console, "error").mockImplementation(() => {});
    // Nothing listens here: connections are refused at once.
    process.env.DATABASE_URL = "postgres://postgres@127.0.0.1:1/none?connect_timeout=1";
  });
  afterAll(() => closeDb());

  it("people can still join, and the admin gets an answer instead of a crash", async () => {
    live.rooms.set(ROOM, { meta: { v: 1, title: "Standup", topic: "", visibility: "public", kind: "video", createdAt: 1 }, count: 0 });
    expect((await token.POST(post("/api/token", { roomId: ROOM, ...me }))).status).toBe(200);
    await settle();
    signIn();
    expect((await adminExport.GET(get("/api/admin/export?range=7"))).status).toBe(503);
    const visitor = await adminVisitors.POST(form("/api/admin/visitors", { id: "11111111-1111-4111-8111-111111111111", action: "unblock" }));
    expect(visitor.headers.get("location")).toContain("/admin/visitors?error=database");
    const block = await adminRooms.POST(form("/api/admin/rooms", { action: "block", room: ROOM, identity: "g_1" }));
    expect(block.headers.get("location")).toContain("error=database");
    // Removing someone doesn't need the database.
    const remove = await adminRooms.POST(form("/api/admin/rooms", { action: "remove", room: ROOM, identity: "g_1" }));
    expect(remove.headers.get("location")).toContain("done=removed");
    expect(live.removed).toEqual([`${ROOM}/g_1`]);
  }, 30_000);
});
