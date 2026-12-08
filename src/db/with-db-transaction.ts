import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Serialize web fallback transactions in-process.
 * expo-sqlite's `withTransactionAsync` is not exclusive on web, so concurrent
 * JS callers can otherwise interleave BEGIN/COMMIT work on the same DB.
 */
let webFallbackChain: Promise<void> = Promise.resolve();

/**
 * Run work in a SQLite transaction.
 *
 * Uses `withExclusiveTransactionAsync` on native (serialized writers).
 * Falls back to `withTransactionAsync` on web, where exclusive txns are unsupported,
 * with an in-process queue so same-app concurrent calls still serialize.
 */
export async function withDbTransaction(
  db: SQLiteDatabase,
  task: (txn: SQLiteDatabase) => Promise<void>
): Promise<void> {
  if (typeof db.withExclusiveTransactionAsync === 'function') {
    try {
      await db.withExclusiveTransactionAsync(task);
      return;
    } catch (error) {
      const isWebUnsupported =
        error instanceof Error &&
        error.message.includes('withExclusiveTransactionAsync is not supported on web');
      if (!isWebUnsupported) {
        throw error;
      }
    }
  }

  const run = async () => {
    await db.withTransactionAsync(async () => {
      await task(db);
    });
  };

  const queued = webFallbackChain.then(run, run);
  webFallbackChain = queued.then(
    () => undefined,
    () => undefined
  );
  await queued;
}
