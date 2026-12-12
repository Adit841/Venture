import * as SQLite from 'expo-sqlite';

import {
  ensurePhase2Schema,
  ensureStatsSchema,
  hasPhase2Schema,
  hasStatsSchema,
  migrateDb,
} from '@/db/migrate';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function isSchemaHealthy(db: SQLite.SQLiteDatabase): Promise<boolean> {
  return (await hasPhase2Schema(db)) && (await hasStatsSchema(db));
}

async function openMigratedDatabase(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync('hunter.db');

  try {
    await migrateDb(db);
    if (await isSchemaHealthy(db)) {
      return db;
    }
  } catch {
    // Fall through to wipe — covers stuck legacy DBs (e.g. `int` column,
    // user_version 0 with tables already present, partial DDL).
  }

  // Schema still broken after migrate (common on stuck web/OPFS DBs,
  // or legacy `int` stats column that failed to rename).
  // Wipe once and rebuild from migrations so the app can boot.
  try {
    await db.closeAsync();
  } catch {
    // Already closed / unusable.
  }
  await SQLite.deleteDatabaseAsync('hunter.db');

  const fresh = await SQLite.openDatabaseAsync('hunter.db');
  await migrateDb(fresh);
  await ensureStatsSchema(fresh);
  await ensurePhase2Schema(fresh);

  if (!(await isSchemaHealthy(fresh))) {
    throw new Error('Database schema missing required columns after reset');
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
