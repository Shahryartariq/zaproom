import { vi } from "vitest";
import type { QueueEntry } from "@/lib/pairing";
import type { RoomMeta } from "@/lib/rooms";

/**
 * Calls the real route handlers in-process. Only what lies outside the app is replaced:
 * Next's request context, and LiveKit's REST API (a small in-memory stand-in).
 */
export const SECRET = ["integration", "tests", "only"].join("-");
export const ROOM = "k7f-2qxm-9zd";

export const request = { headers: new Headers(), cookies: new Map<string, string>() };

export const live = {
  rooms: new Map<string, { meta: RoomMeta; count: number }>(),
  queue: [] as (QueueEntry & { name: string; color: string })[],
  removed: [] as string[],
  down: false,
};

function up() {
  if (live.down) throw new Error("LiveKit is down (simulated)");
}

export function nextHeadersMock() {
  return {
    headers: async () => request.headers,
    cookies: async () => ({
      get: (name: string) => (request.cookies.has(name) ? { name, value: request.cookies.get(name)! } : undefined),
    }),
  };
}

/** Work scheduled for after the response, so tests can wait for it. */
export const later: Promise<unknown>[] = [];
export async function settle() {
  await Promise.all(later.splice(0));
}

export function liveKitMock(real: typeof import("@/lib/livekit.server")): typeof import("@/lib/livekit.server") {
  return {
    ...real,
    createRoom: vi.fn(async (_cfg, id: string, meta: RoomMeta) => {
      up();
      live.rooms.set(id, { meta, count: 0 });
    }),
    getRoom: vi.fn(async (_cfg, id: string) => {
      up();
      return live.rooms.get(id) ?? null;
    }),
    lobbySnapshot: vi.fn(async () => {
      up();
      return { configured: true, rooms: [], online: live.rooms.size, waiting: live.queue.length, chatting: 0 };
    }),
    queueEntries: vi.fn(async () => {
      up();
      const infos = live.queue.map((q) => ({ identity: q.identity, name: q.name, attributes: { color: q.color } }));
      return { entries: live.queue.map(({ identity, joinedAtMs, matchedRoom }) => ({ identity, joinedAtMs, matchedRoom })), infos: infos as never };
    }),
    markMatched: vi.fn(async (_cfg, identity: string, roomId: string) => {
      const entry = live.queue.find((q) => q.identity === identity);
      if (entry) entry.matchedRoom = roomId;
    }),
    ensureQueueRoom: vi.fn(async () => up()),
    ensureLoungeRoom: vi.fn(async () => up()),
    closeRoom: vi.fn(async (_cfg, id: string) => {
      up();
      live.rooms.delete(id);
    }),
    removePerson: vi.fn(async (_cfg, room: string, identity: string) => {
      up();
      live.removed.push(`${room}/${identity}`);
    }),
  };
}

let address = 0;
/** Each test is a different visitor, so the rate limits of one don't touch another. */
export function newVisitor(): void {
  address += 1;
  request.headers = new Headers({ "x-forwarded-for": `198.51.100.${address}`, "user-agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/142.0.0.0" });
  request.cookies.clear();
}

export function resetLive(): void {
  live.rooms.clear();
  live.queue = [];
  live.removed = [];
  live.down = false;
}

const BASE = "http://zaproom.test";

export function get(path: string): Request {
  return new Request(`${BASE}${path}`, { headers: request.headers });
}

export function post(path: string, body: unknown, headers: Record<string, string> = {}): Request {
  const h = new Headers(request.headers);
  h.set("host", "zaproom.test");
  h.set("content-type", "application/json");
  for (const [k, v] of Object.entries(headers)) h.set(k, v);
  return new Request(`${BASE}${path}`, { method: "POST", headers: h, body: typeof body === "string" ? body : JSON.stringify(body) });
}

export function form(path: string, fields: Record<string, string>): Request {
  const h = new Headers(request.headers);
  h.set("host", "zaproom.test");
  return new Request(`${BASE}${path}`, { method: "POST", headers: h, body: new URLSearchParams(fields) });
}

/** The claims inside a LiveKit pass. */
export function claims(token: string) {
  return JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString()) as {
    exp: number;
    nbf: number;
    sub: string;
    name: string;
    video: { room: string; canPublish: boolean; canPublishData: boolean; canSubscribe: boolean; canPublishSources?: string[] };
  };
}

export function useLiveKitEnv(): void {
  process.env.LIVEKIT_URL = "wss://livekit.test";
  process.env.LIVEKIT_API_KEY = "test-key";
  process.env.LIVEKIT_API_SECRET = SECRET;
  // Built from words so secret scanners don't mistake it for a real password.
  process.env.ADMIN_PASSWORD = ["integration", "tests", "admin"].join(" ");
}
