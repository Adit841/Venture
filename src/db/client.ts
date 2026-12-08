import * as SQLite from 'expo-sqlite';

import { migrateDb } from '@/db/migrate';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('hunter.db');
      await migrateDb(db);
      return db;
    })();
  }

  return dbPromise;
}
