import type { Pool } from "pg";
import type { TransactionalDatabase } from "./import-staging-snapshot";

/**
 * A consistent, read-only snapshot for reconciliation. This adapter is not
 * used by the live store, does not import data and does not enable cutover.
 * Callers must keep the source export stable for the duration of the read.
 */
export function readonlyPostgresTransaction(pool: Pool): TransactionalDatabase {
  return {
    async transaction<T>(work: (tx: { query(sql: string, params?: any[]): Promise<{ rows: any[] }> }) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      let begun = false;
      let destroyed = false;
      try {
        await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        begun = true;
        const result = await work({ query: (sql, params) => client.query(sql, params) });
        await client.query("COMMIT");
        begun = false;
        return result;
      } catch (error) {
        if (begun) {
          try { await client.query("ROLLBACK"); } catch { destroyed = true; client.release(true); throw error; }
        }
        throw error;
      } finally {
        // A client whose rollback fails is destroyed instead of reused.
        if (!destroyed) client.release();
      }
    },
  };
}
