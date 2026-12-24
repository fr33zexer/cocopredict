import { describe, expect, it } from "vitest";
import { getSql } from "@/server/db/client";

// Regression test for the EXEC-01 hang: with postgres.js default pipelining, concurrent queries on
// the single runtime connection never returned behind the Supabase transaction pooler.
describe("runtime database client (app_runtime via transaction pooler)", () => {
  it("answers concurrent queries on its single connection", async () => {
    const sql = getSql();
    const guard = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("concurrent queries hung")), 25_000));
    const work = Promise.all([
      sql.unsafe<{ n: number }[]>(`select count(*)::int as n from app.datasets`),
      sql.unsafe<{ n: number }[]>(`select count(*)::int as n from app.datasets where visibility = 'public'`),
      sql.unsafe<{ u: string }[]>(`select current_user as u`),
    ]);
    const [all, pub, who] = await Promise.race([work, guard]);
    expect(all[0]!.n).toBeGreaterThanOrEqual(pub[0]!.n);
    expect(who[0]!.u).toBe("app_runtime");
    await sql.end({ timeout: 5 });
  });

  it("connects through the transaction pooler port", () => {
    expect(new URL(process.env.DATABASE_URL!).port).toBe("6543");
  });
});
