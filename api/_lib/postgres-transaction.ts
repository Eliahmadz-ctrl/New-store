import type { Pool } from "pg";
import type { CheckoutDatabase } from "./postgres-checkout.js";

// A failed COMMIT can have succeeded on the server. The caller must not report
// a definite failure or generate a new retry key; the customer must retry the
// same request key or contact the store.
export class StagedCommitUncertainError extends Error {
  constructor() { super("Could not confirm whether the transaction committed"); }
}

/** READ COMMITTED is required by the checkout retry conflict handling. */
export function stagedCheckoutTransaction(pool: Pool): CheckoutDatabase {
  return {
    async transaction<T>(work: Parameters<CheckoutDatabase["transaction"]>[0]): Promise<T> {
      const client = await pool.connect();
      let begun = false, destroyed = false, committing = false;
      try {
        await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
        begun = true;
        const result = await work({ query: (sql, params) => client.query(sql, params) }) as T;
        committing = true;
        await client.query("COMMIT");
        begun = false;
        return result;
      } catch (error) {
        if (committing) {
          destroyed = true;
          client.release(true);
          throw new StagedCommitUncertainError();
        }
        if (begun) {
          try { await client.query("ROLLBACK"); }
          catch { destroyed = true; client.release(true); }
        }
        throw error;
      } finally {
        if (!destroyed) client.release();
      }
    },
  };
}
