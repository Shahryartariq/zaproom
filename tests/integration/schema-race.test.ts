import { afterAll, describe, expect, it, vi } from "vitest";

const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite("creating the tables", () => {
  const schemas: string[] = [];
  afterAll(async () => {
    const admin = (await import("postgres")).default(url!, { onnotice: () => {} });
    for (const s of schemas) await admin.unsafe(`drop schema if exists ${s} cascade`);
    await admin.end();
  });

  it("works when several server instances start on an empty database at the same moment", async () => {
    const admin = (await import("postgres")).default(url!, { onnotice: () => {} });
    for (let round = 0; round < 5; round++) {
      const schema = `zr_race_${round}`;
      schemas.push(schema);
      await admin.unsafe(`drop schema if exists ${schema} cascade; create schema ${schema}`);
      process.env.DATABASE_URL = `${url}?search_path=${schema}`;
      // A fresh copy of the module is what a new server instance has.
      const instances = [];
      for (let i = 0; i < 8; i++) {
        vi.resetModules();
        instances.push(await import("@/lib/db"));
      }
      const results = await Promise.allSettled(instances.map((m) => m.db()));
      await Promise.all(instances.map((m) => m.closeDb()));
      expect(results.filter((r) => r.status === "rejected").map((r) => String((r as PromiseRejectedResult).reason))).toEqual([]);
    }
    await admin.end();
  }, 60_000);
});
