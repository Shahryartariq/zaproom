import { describe, expect, it, vi } from "vitest";
import { deviceProblem, isDeviceError, openMedia, previewProblem } from "@/lib/media";

const track = (kind: string) => ({ kind }) as MediaStreamTrack;
const stream = (...kinds: string[]) => ({ getTracks: () => kinds.map(track) }) as unknown as MediaStream;
const both = { audio: true, video: true };

/** A browser where some devices fail: any request that includes a bad one is refused whole. */
function browser(bad: { audio?: string; video?: string }) {
  return vi.fn(async (c: MediaStreamConstraints) => {
    const name = (c.video && bad.video) || (c.audio && bad.audio);
    if (name) throw new DOMException("no", name);
    return stream(...(c.audio ? ["audio"] : []), ...(c.video ? ["video"] : []));
  });
}
const never = async () => null;

describe("openMedia", () => {
  it("asks once when everything works", async () => {
    const get = browser({});
    const r = await openMedia(get, both, never);
    expect(r.tracks.map((t) => t.kind)).toEqual(["audio", "video"]);
    expect(r.failed).toEqual({});
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("keeps the device that works when the other is missing or busy", async () => {
    const noCamera = await openMedia(browser({ video: "NotFoundError" }), both, never);
    expect(noCamera.tracks.map((t) => t.kind)).toEqual(["audio"]);
    expect(noCamera.failed).toEqual({ video: "NotFoundError" });
    const busyMic = await openMedia(browser({ audio: "NotReadableError" }), both, never);
    expect(busyMic.tracks.map((t) => t.kind)).toEqual(["video"]);
    expect(busyMic.failed).toEqual({ audio: "NotReadableError" });
  });

  it("doesn't ask again after someone says no", async () => {
    const get = browser({ audio: "NotAllowedError", video: "NotAllowedError" });
    const r = await openMedia(get, both, async () => "prompt");
    expect(get).toHaveBeenCalledTimes(1);
    expect(r).toEqual({ tracks: [], failed: { audio: "NotAllowedError", video: "NotAllowedError" } });
  });

  it("still opens the microphone when only the camera is blocked", async () => {
    const r = await openMedia(browser({ video: "NotAllowedError" }), both, async (k) => (k === "video" ? "denied" : "prompt"));
    expect(r.tracks.map((t) => t.kind)).toEqual(["audio"]);
    expect(r.failed).toEqual({ video: "NotAllowedError" });
  });

  it("reports a single device without retrying it", async () => {
    const get = browser({ audio: "NotFoundError" });
    expect((await openMedia(get, { audio: true, video: false }, never)).failed).toEqual({ audio: "NotFoundError" });
    expect(get).toHaveBeenCalledTimes(1);
  });
});

describe("messages", () => {
  it("names the device that has the problem", () => {
    expect(previewProblem({}, true)).toBeNull();
    expect(previewProblem({ video: "NotFoundError" }, true)).toBe("No camera was found. You can still join with your microphone.");
    expect(previewProblem({ audio: "NotReadableError" }, true)).toMatch(/^Your microphone is busy/);
    expect(previewProblem({ video: "NotAllowedError" }, true)).toMatch(/^Your camera is blocked/);
    expect(previewProblem({ audio: "NotFoundError", video: "NotFoundError" }, false)).toMatch(/^No camera or microphone found/);
    expect(previewProblem({ audio: "NotFoundError", video: "NotAllowedError" }, false)).toMatch(/blocked/);
    // A voice room never asks for a camera, so don't suggest one.
    expect(previewProblem({ audio: "NotAllowedError" }, false)).toBe("Your microphone is blocked. Allow it in your browser's site settings, or join and listen.");
    expect(deviceProblem({ name: "OverconstrainedError" })).toBe("No camera or microphone was found.");
    expect(deviceProblem(undefined)).toMatch(/couldn't start/);
  });

  it("tells a device problem from a connection problem", () => {
    expect(isDeviceError(new DOMException("", "NotAllowedError"))).toBe(true);
    expect(isDeviceError(new DOMException("", "NotFoundError"))).toBe(true);
    expect(isDeviceError(new Error("could not establish pc connection"))).toBe(false);
    expect(isDeviceError(undefined)).toBe(false);
  });
});
