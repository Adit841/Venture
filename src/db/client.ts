import * as SQLite from 'expo-sqlite';

import { migrateDb } from '@/db/migrate';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
let migrated = false;

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = SQLite.openDatabaseAsync('hunter.db').catch((error) => {
      dbPromise = null;
      throw error;
    });
  }

  const db = await dbPromise;
  if (!migrated) {
    await migrateDb(db);
    migrated = true;
  }
  return db;
}
