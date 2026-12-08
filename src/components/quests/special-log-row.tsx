import { StyleSheet, Text, View } from 'react-native';

import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import type { SpecialQuestAttempt } from '@/types/hunter';

type SpecialLogRowProps = {
  attempt: SpecialQuestAttempt;
};

export function SpecialLogRow({ attempt }: SpecialLogRowProps) {
  const cleared = attempt.status === 'completed' || attempt.status === 'approved';

  return (
    <View style={[styles.row, cleared && styles.rowCleared]}>
      <View style={styles.top}>
        <Text style={styles.badge}>SPECIAL</Text>
        <Text style={[styles.status, cleared && styles.statusCleared]}>
          {attempt.status.toUpperCase()}
        </Text>
      </View>
      <Text style={styles.title}>{attempt.title}</Text>
      {attempt.description ? <Text style={styles.desc}>{attempt.description}</Text> : null}
      <Text style={styles.meta}>
        {attempt.completedAt
          ? `Cleared ${attempt.completedAt.slice(0, 10)}`
          : `Started ${attempt.createdAt.slice(0, 10)}`}
        {attempt.rewardsClaimed ? ' · Rewards claimed' : ''}
      </Text>
      <Text style={styles.reward}>
        +{attempt.xp} XP · +{attempt.gold} G
      </Text>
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
  rowCleared: {
    borderColor: SystemColors.success,
  },
  top: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  badge: {
    color: SystemColors.int,
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  status: {
    color: SystemColors.gold,
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  statusCleared: {
    color: SystemColors.success,
  },
  title: {
    color: SystemColors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  desc: {
    color: SystemColors.textSecondary,
    fontSize: 13,
  },
  meta: {
    color: SystemColors.textSecondary,
    fontFamily: Fonts.mono,
    fontSize: 11,
  },
  reward: {
    color: SystemColors.gold,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '700',
  },
});
