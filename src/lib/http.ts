import "server-only";
import { NextResponse } from "next/server";
import type * as z from "@/lib/zod";
import { clientKey, type RateLimiter } from "./rate-limit";

export function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export function error(status: number, message: string, headers: Record<string, string> = {}) {
  return json({ error: message }, status, headers);
}

export const NOT_CONFIGURED = "Calls aren't switched on for this site yet. The owner needs to add LiveKit keys.";

/** Returns a 429 response, or null when the request may continue. */
export function limited(limiter: RateLimiter, req: Request, scope: string) {
  const wait = limiter.check(`${scope}:${clientKey(req.headers)}`);
  return wait ? error(429, `Too many requests. Try again in ${wait} seconds.`, { "Retry-After": String(wait) }) : null;
}

const MAX_BODY = 4096;

/** The body as text, or null once it passes the limit. Counts what arrives; Content-Length can be missing or wrong. */
async function readLimited(req: Request): Promise<string | null> {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_BODY) {
      await reader.cancel().catch(() => {});
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** Parses a small JSON body with a schema. Returns the data or an error response. */
export async function readBody<S extends z.ZodMiniType>(
  req: Request,
  schema: S,
): Promise<{ data: z.output<S> } | { response: NextResponse }> {
  const type = req.headers.get("content-type") ?? "";
  if (!type.includes("application/json")) return { response: error(415, "Send JSON.") };
  let raw: unknown;
  try {
    const text = await readLimited(req);
    if (text === null) return { response: error(413, "Request is too large.") };
    raw = JSON.parse(text);
  } catch {
    return { response: error(400, "Request body isn't valid JSON.") };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return { response: error(400, parsed.error.issues[0]?.message ?? "Check the form and try again.") };
  }
  return { data: parsed.data };
}

/**
 * Blocks cross-site requests. Modern browsers say where a request came from in
 * Sec-Fetch-Site; older ones still send Origin on every POST.
 */
export function sameOrigin(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === (req.headers.get("x-forwarded-host") ?? req.headers.get("host"));
  } catch {
    return false;
  }
}
