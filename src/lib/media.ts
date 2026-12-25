/** Cameras and microphones: opening them for the preview, and saying what went wrong. */

type Kind = "audio" | "video";
type GetUserMedia = (constraints: MediaStreamConstraints) => Promise<MediaStream>;
/** What the browser would do if asked now, or null when it can't say. */
type AskPermission = (kind: Kind) => Promise<PermissionState | null>;

const errorName = (e: unknown) => (e instanceof Error || e instanceof DOMException ? e.name : "UnknownError");

export type OpenedMedia = {
  /** The tracks that opened. */
  tracks: MediaStreamTrack[];
  /** The error name for each device that didn't. */
  failed: Partial<Record<Kind, string>>;
};

/**
 * Opens a microphone and camera together. Browsers refuse the whole request when either
 * one is missing, blocked or busy, so on failure each is tried alone and whatever works is kept.
 */
export async function openMedia(get: GetUserMedia, wanted: MediaStreamConstraints, permission: AskPermission): Promise<OpenedMedia> {
  const kinds = (["audio", "video"] as const).filter((k) => wanted[k]);
  try {
    const stream = await get(wanted);
    return { tracks: stream.getTracks(), failed: {} };
  } catch (e) {
    const name = errorName(e);
    const failed: OpenedMedia["failed"] = Object.fromEntries(kinds.map((k) => [k, name]));
    if (kinds.length < 2) return { tracks: [], failed };

    let retry: Kind[] = [...kinds];
    if (name === "NotAllowedError") {
      // Someone who just said no shouldn't be asked twice more: only try a device the
      // browser already allows, or one that was never the problem.
      const [audio, video] = await Promise.all([permission("audio"), permission("video")]);
      retry = [];
      if (audio === "granted" || (audio === "prompt" && video === "denied")) retry.push("audio");
      if (video === "granted" || (video === "prompt" && audio === "denied")) retry.push("video");
    }
    const tracks: MediaStreamTrack[] = [];
    for (const kind of retry) {
      try {
        tracks.push(...(await get({ [kind]: wanted[kind] })).getTracks());
        delete failed[kind];
      } catch (again) {
        failed[kind] = errorName(again);
      }
    }
    return { tracks, failed };
  }
}

export async function devicePermission(kind: Kind): Promise<PermissionState | null> {
  try {
    const status = await navigator.permissions.query({ name: (kind === "audio" ? "microphone" : "camera") as PermissionName });
    return status.state;
  } catch {
    return null; // Not supported here.
  }
}

const BLOCKED = new Set(["NotAllowedError", "SecurityError"]);
const MISSING = new Set(["NotFoundError", "OverconstrainedError"]);
const BUSY = new Set(["NotReadableError", "AbortError"]);

/** True for errors about a camera or microphone rather than the connection. */
export function isDeviceError(e: { name?: string } | null | undefined): boolean {
  const name = e?.name ?? "";
  return BLOCKED.has(name) || MISSING.has(name) || BUSY.has(name) || name === "DeviceUnsupportedError";
}

/** What to say on the join screen, or null when everything opened. `rest`: did the other device open? */
export function previewProblem(failed: OpenedMedia["failed"], rest: boolean): string | null {
  const { audio, video } = failed;
  if (!audio && !video) return null;
  if (audio && video) {
    if (BLOCKED.has(audio) || BLOCKED.has(video)) return "Camera and microphone are blocked. Allow them in your browser's site settings, or join and listen.";
    if (MISSING.has(audio) && MISSING.has(video)) return "No camera or microphone found. You can still join, listen and chat.";
    return "Your camera or microphone is busy in another app. Close it there, or join without it.";
  }
  const thing = video ? "camera" : "microphone";
  const without = !rest ? "join and listen" : video ? "join with your microphone" : "join with your camera";
  const name = video ?? audio ?? "";
  if (BLOCKED.has(name)) return `Your ${thing} is blocked. Allow it in your browser's site settings, or ${without}.`;
  if (MISSING.has(name)) return `No ${thing} was found. You can still ${without}.`;
  return `Your ${thing} is busy in another app. Close it there, or ${without}.`;
}

/** What to say when the camera or microphone can't start during a call. */
export function deviceProblem(error: { name?: string } | undefined): string {
  const name = error?.name ?? "";
  if (BLOCKED.has(name)) return "Your camera or microphone is blocked. Allow it in your browser's site settings.";
  if (BUSY.has(name)) return "Your camera or microphone is busy in another app.";
  if (MISSING.has(name)) return "No camera or microphone was found.";
  return "Your camera or microphone couldn't start.";
}
