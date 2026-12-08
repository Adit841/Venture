import type { SQLiteDatabase } from 'expo-sqlite';

import { xpRequiredForLevel } from '@/constants/game';
import type { Hunter, Rank, Stats, StatusSnapshot } from '@/types/hunter';

type HunterRow = {
  id: number;
  name: string;
  level: number;
  xp: number;
  gold: number;
  rank: Rank;
  title: string;
  streak: number;
  longest_streak: number;
  shields: number;
};

type StatsRow = {
  hunter_id: number;
  str: number;
  agi: number;
  vit: number;
  intel: number;
  discipline: number;
};

function mapHunter(row: HunterRow): Hunter {
  return {
    id: row.id,
    name: row.name,
    level: row.level,
    xp: row.xp,
    gold: row.gold,
    rank: row.rank,
    title: row.title,
    streak: row.streak,
    longestStreak: row.longest_streak,
    shields: row.shields,
  };
}

function mapStats(row: StatsRow): Stats {
  return {
    hunterId: row.hunter_id,
    str: row.str,
    agi: row.agi,
    vit: row.vit,
    int: row.intel,
    discipline: row.discipline,
  };
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function getStatusSnapshot(db: SQLiteDatabase): Promise<StatusSnapshot | null> {
  const hunterRow = await db.getFirstAsync<HunterRow>('SELECT * FROM hunter WHERE id = 1');
  const statsRow = await db.getFirstAsync<StatsRow>('SELECT * FROM stats WHERE hunter_id = 1');

  if (!hunterRow || !statsRow) {
    return null;
  }

  const date = todayIsoDate();
  const counts = await db.getFirstAsync<{ total: number; completed: number }>(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN status IN ('completed', 'approved') THEN 1 ELSE 0 END) AS completed
     FROM quest_instance
     WHERE date = ?`,
    date
  );

  const hunter = mapHunter(hunterRow);

  return {
    hunter,
    stats: mapStats(statsRow),
    todayCompleted: counts?.completed ?? 0,
    todayTotal: counts?.total ?? 0,
    xpToNextLevel: xpRequiredForLevel(hunter.level),
  };
}
