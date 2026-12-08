import { StyleSheet, Text, View } from 'react-native';

import { StatBar } from '@/components/status/stat-bar';
import { XpBar } from '@/components/status/xp-bar';
import { STAT_LABELS, type StatKey } from '@/constants/game';
import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import type { StatusSnapshot } from '@/types/hunter';

const STAT_COLORS: Record<StatKey, string> = {
  str: SystemColors.str,
  agi: SystemColors.agi,
  vit: SystemColors.vit,
  int: SystemColors.int,
  discipline: SystemColors.discipline,
};

type StatusWindowProps = {
  snapshot: StatusSnapshot;
};

export function StatusWindow({ snapshot }: StatusWindowProps) {
  const { hunter, stats, todayCompleted, todayTotal, xpToNextLevel } = snapshot;
  const questRatio = todayTotal > 0 ? todayCompleted / todayTotal : 0;

  return (
    <View style={styles.frame}>
      <Text style={styles.systemTag}>[ STATUS WINDOW ]</Text>

      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.name}>{hunter.name}</Text>
          <Text style={styles.title}>{hunter.title}</Text>
        </View>
        <View style={styles.rankBadge}>
          <Text style={styles.rankLabel}>RANK</Text>
          <Text style={styles.rankValue}>{hunter.rank}</Text>
        </View>
      </View>

      <View style={styles.levelRow}>
        <Text style={styles.level}>LV. {hunter.level}</Text>
        <Text style={styles.gold}>GOLD {hunter.gold}</Text>
      </View>

      <XpBar xp={hunter.xp} xpToNextLevel={xpToNextLevel} level={hunter.level} />

      <View style={styles.section}>
        <Text style={styles.sectionLabel}>STATS</Text>
        <View style={styles.stats}>
          {(Object.keys(STAT_LABELS) as StatKey[]).map((key) => (
            <StatBar
              key={key}
              label={STAT_LABELS[key]}
              value={stats[key]}
              color={STAT_COLORS[key]}
            />
          ))}
        </View>
      </View>

      <View style={styles.footerRow}>
        <View style={styles.metricCard}>
          <Text style={styles.metricLabel}>TODAY</Text>
          <Text style={styles.metricValue}>
            {todayCompleted}/{todayTotal}
          </Text>
          <View style={styles.miniTrack}>
            <View style={[styles.miniFill, { width: `${questRatio * 100}%` }]} />
          </View>
        </View>
        <View style={styles.metricCard}>
          <Text style={styles.metricLabel}>STREAK</Text>
          <Text style={styles.metricValue}>{hunter.streak}d</Text>
          <Text style={styles.metricHint}>best {hunter.longestStreak}d</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    backgroundColor: SystemColors.panel,
    borderColor: SystemColors.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: Spacing.four,
    gap: Spacing.three,
    shadowColor: SystemColors.glow,
    shadowOpacity: 0.25,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 0 },
    elevation: 8,
  },
  systemTag: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 2,
    textAlign: 'center',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.three,
  },
  headerText: {
    flex: 1,
    gap: 4,
  },
  name: {
    color: SystemColors.text,
    fontSize: 28,
    fontWeight: '700',
  },
  title: {
    color: SystemColors.textSecondary,
    fontFamily: Fonts.mono,
    fontSize: 13,
  },
  rankBadge: {
    width: 72,
    height: 72,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: SystemColors.glow,
    backgroundColor: SystemColors.glowSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankLabel: {
    color: SystemColors.textSecondary,
    fontFamily: Fonts.mono,
    fontSize: 10,
    letterSpacing: 1,
  },
  rankValue: {
    color: SystemColors.glow,
    fontSize: 28,
    fontWeight: '800',
  },
  levelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  level: {
    color: SystemColors.text,
    fontFamily: Fonts.mono,
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: 1,
  },
  gold: {
    color: SystemColors.gold,
    fontFamily: Fonts.mono,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 1,
  },
  section: {
    gap: Spacing.two,
  },
  sectionLabel: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 11,
    letterSpacing: 2,
  },
  stats: {
    gap: Spacing.two,
  },
  footerRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  metricCard: {
    flex: 1,
    backgroundColor: SystemColors.panelElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: SystemColors.border,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  metricLabel: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 11,
    letterSpacing: 1,
  },
  metricValue: {
    color: SystemColors.text,
    fontFamily: Fonts.mono,
    fontSize: 22,
    fontWeight: '700',
  },
  metricHint: {
    color: SystemColors.textSecondary,
    fontFamily: Fonts.mono,
    fontSize: 11,
  },
  miniTrack: {
    marginTop: 4,
    height: 6,
    borderRadius: 3,
    backgroundColor: SystemColors.xpTrack,
    overflow: 'hidden',
  },
  miniFill: {
    height: '100%',
    backgroundColor: SystemColors.success,
  },
});
