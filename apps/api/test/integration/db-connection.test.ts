import { afterAll, describe, expect, it } from "vitest";
import { pool, withTransaction } from "../../src/shared/db";

// A pooler restart or failover drops connections at any moment. An unhandled "error" event would end the API process;
// vitest reports one as a failed run.
afterAll(async () => {
  await pool.end();
});

const settle = () => new Promise((r) => setTimeout(r, 200));

describe("dropped database connections", () => {
  it("survives losing an idle connection", async () => {
    const idle = await pool.connect();
    const { pid } = (await idle.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!;
    const other = await pool.connect();
    idle.release();
    await other.query("SELECT pg_terminate_backend($1)", [pid]);
    await settle();
    other.release();
    expect((await pool.query("SELECT 1 AS ok")).rows).toEqual([{ ok: 1 }]);
  });

  it("fails the transaction that lost its connection and drops that connection", async () => {
    let pid = 0;
    await expect(
      withTransaction(async (tx) => {
        pid = (await tx.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
        await pool.query("SELECT pg_terminate_backend($1)", [pid]);
        // Nothing is running on the connection when it dies.
        await settle();
        await tx.query("SELECT 1");
      }),
    ).rejects.toThrow();
    const pids = await Promise.all(
      Array.from({ length: 6 }, async () => (await pool.query<{ pid: number }>("SELECT pg_backend_pid() AS pid, pg_sleep(0.05)")).rows[0]!.pid),
    );
    expect(pids).not.toContain(pid);
  });

  it("keeps the original error when a transaction is rolled back", async () => {
    await expect(
      withTransaction(async () => {
        throw new Error("original");
      }),
    ).rejects.toThrow("original");
  });
});
