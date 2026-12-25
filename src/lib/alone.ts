/**
 * Whether your match has really left. While LiveKit rebuilds a dropped connection it
 * empties the list of people for a moment; that isn't someone hanging up.
 */
export function everyoneLeft(call: { hadCompany: boolean; people: number; connected: boolean }): boolean {
  return call.hadCompany && call.connected && call.people === 1;
}

/** How long to wait before believing it, so people can reappear right after a reconnect. */
export const LEFT_AFTER_MS = 1200;
