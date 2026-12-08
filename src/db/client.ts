import * as SQLite from 'expo-sqlite';

import { migrateDb } from '@/db/migrate';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = SQLite.openDatabaseAsync('hunter.db');
  }

  const db = await dbPromise;
  await migrateDb(db);
  return db;
}
