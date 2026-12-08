import * as SQLite from 'expo-sqlite';

import { ensurePhase2Schema, hasPhase2Schema, migrateDb } from '@/db/migrate';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function openMigratedDatabase(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync('hunter.db');
  await migrateDb(db);

  if (await hasPhase2Schema(db)) {
    return db;
  }

  // Schema still broken after migrate (common on stuck web/OPFS DBs).
  // Wipe once and rebuild from migrations so the app can boot.
  await db.closeAsync();
  await SQLite.deleteDatabaseAsync('hunter.db');

  const fresh = await SQLite.openDatabaseAsync('hunter.db');
  await migrateDb(fresh);
  await ensurePhase2Schema(fresh);

  if (!(await hasPhase2Schema(fresh))) {
    throw new Error('Database schema missing last_rollover_date after reset');
  }

  return fresh;
}

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = openMigratedDatabase().catch((error) => {
      dbPromise = null;
      throw error;
    });
  }

  return dbPromise;
}
