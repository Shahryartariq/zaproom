/**
 * Packets from people we haven't been told about yet.
 *
 * LiveKit announces people who send no audio or video in batches, up to a few seconds late,
 * so someone's first message can arrive before they do. It waits here until they're announced.
 */
export class EarlyPackets<T> {
  private held: { identity: string; item: T; at: number }[] = [];

  constructor(
    private readonly max: number,
    private readonly ttlMs: number,
  ) {}

  /** Keeps the newest `max` packets, so nobody can fill the memory with them. */
  hold(identity: string, item: T, now = Date.now()): void {
    this.held = this.held.filter((h) => now - h.at < this.ttlMs).slice(-(this.max - 1));
    this.held.push({ identity, item, at: now });
  }

  /** Everything this person sent before they were announced, oldest first. Each packet comes out once. */
  take(identity: string, now = Date.now()): T[] {
    const theirs = this.held.filter((h) => h.identity === identity && now - h.at < this.ttlMs);
    this.held = this.held.filter((h) => h.identity !== identity);
    return theirs.map((h) => h.item);
  }
}
