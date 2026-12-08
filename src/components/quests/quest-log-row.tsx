import { StyleSheet, Text, View } from 'react-native';

import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import type { QuestCategory, QuestLogEntry, QuestStatus } from '@/types/hunter';

const CATEGORY_COLORS: Record<QuestCategory, string> = {
  physical: SystemColors.str,
  intelligence: SystemColors.int,
  discipline: SystemColors.discipline,
};

const STATUS_COLORS: Record<QuestStatus, string> = {
  pending: SystemColors.textMuted,
  completed: SystemColors.success,
  awaiting_approval: SystemColors.gold,
  approved: SystemColors.success,
  missed: SystemColors.danger,
};

const STATUS_LABELS: Record<QuestStatus, string> = {
  pending: 'PENDING',
  completed: 'CLEARED',
  awaiting_approval: 'AWAITING',
  approved: 'APPROVED',
  missed: 'MISSED',
};

type QuestLogRowProps = {
  entry: QuestLogEntry;
};

export function QuestLogRow({ entry }: QuestLogRowProps) {
  return (
    <View style={styles.row}>
      <View style={styles.top}>
        <Text style={[styles.category, { color: CATEGORY_COLORS[entry.category] }]}>
          {entry.category.toUpperCase()}
        </Text>
        <Text style={[styles.status, { color: STATUS_COLORS[entry.status] }]}>
          {STATUS_LABELS[entry.status]}
        </Text>
      </View>
      <Text style={styles.title}>{entry.title}</Text>
      <View style={styles.meta}>
        <Text style={styles.date}>{entry.date}</Text>
        <Text style={styles.reward}>
          +{entry.xp} XP · +{entry.gold} G
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    backgroundColor: SystemColors.panel,
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 12,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  top: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  category: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  status: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  title: {
    color: SystemColors.text,
    fontSize: 16,
    fontWeight: '600',
  },
  meta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  date: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 11,
  },
  reward: {
    color: SystemColors.gold,
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
  },
});
