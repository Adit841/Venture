import { StyleSheet, Text, View } from 'react-native';

import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import type { WeeklyBoss } from '@/types/hunter';

type BossLogRowProps = {
  boss: WeeklyBoss;
};

export function BossLogRow({ boss }: BossLogRowProps) {
  const cleared = boss.lifecycle === 'completed' || boss.rewardsClaimed;

  return (
    <View style={[styles.row, cleared && styles.rowCleared]}>
      <View style={styles.top}>
        <Text style={styles.badge}>WEEKLY BOSS</Text>
        <Text style={[styles.status, cleared && styles.statusCleared]}>
          {boss.lifecycle === 'awaiting_approval'
            ? 'AWAITING APPROVAL'
            : boss.lifecycle.toUpperCase()}
        </Text>
      </View>
      <Text style={styles.title}>{boss.title}</Text>
      {boss.description ? <Text style={styles.desc}>{boss.description}</Text> : null}
      <Text style={styles.meta}>
        {boss.startDate} → {boss.endDate} · {boss.objectivesCompleted}/{boss.objectivesTotal}{' '}
        objectives ({boss.progressPercent}%)
      </Text>
      <Text style={styles.reward}>
        +{boss.xp} XP · +{boss.gold} G
        {boss.requiresApproval ? ' · Approval' : ''}
        {boss.rewardsClaimed ? ' · Claimed' : ''}
      </Text>
      {boss.objectives.slice(0, 3).map((objective) => (
        <Text key={objective.id} style={styles.objectiveLine}>
          · {objective.title} — {objective.status}
        </Text>
      ))}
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
    color: SystemColors.danger,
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
  objectiveLine: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 10,
  },
});
