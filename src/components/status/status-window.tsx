import { StyleSheet, Text, View } from 'react-native';

import { StatBar } from '@/components/status/stat-bar';
import { XpBar } from '@/components/status/xp-bar';
import { STAT_LABELS, type StatKey } from '@/constants/game';
import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import { useResponsive } from '@/hooks/use-responsive';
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
  const { isPhone } = useResponsive();
  const { hunter, stats, todayCompleted, todayTotal, xpToNextLevel } = snapshot;
  const questRatio = todayTotal > 0 ? todayCompleted / todayTotal : 0;

  return (
    <View style={[styles.frame, isPhone && styles.framePhone]} data-reveal="">
      <Text style={[styles.systemTag, isPhone && styles.systemTagPhone]}>[ STATUS WINDOW ]</Text>

      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={[styles.name, isPhone && styles.namePhone]} numberOfLines={1}>
            {hunter.name}
          </Text>
          <Text style={styles.title} numberOfLines={1}>
            {hunter.title}
          </Text>
        </View>
        <View style={[styles.rankBadge, isPhone && styles.rankBadgePhone]}>
          <Text style={styles.rankLabel}>RANK</Text>
          <Text style={[styles.rankValue, isPhone && styles.rankValuePhone]}>{hunter.rank}</Text>
        </View>
      </View>

      <View style={styles.levelRow}>
        <Text style={[styles.level, isPhone && styles.levelPhone]}>LV. {hunter.level}</Text>
        <Text style={styles.gold}>GOLD {hunter.gold}</Text>
      </View>

      <XpBar xp={hunter.xp} xpToNextLevel={xpToNextLevel} level={hunter.level} />

      <View style={styles.section}>
        <Text style={styles.sectionLabel}>STATS</Text>
        <View style={styles.stats}>
          {(Object.keys(STAT_LABELS) as StatKey[]).map((key) => (
            <StatBar
              key={key}
              label={isPhone && key === 'discipline' ? 'DISC' : STAT_LABELS[key]}
              value={stats[key]}
              color={STAT_COLORS[key]}
            />
          ))}
        </View>
      </View>

      <View style={styles.footerRow}>
        <View style={[styles.metricCard, isPhone && styles.metricCardPhone]}>
          <Text style={styles.metricLabel}>TODAY</Text>
          <Text style={[styles.metricValue, isPhone && styles.metricValuePhone]}>
            {todayCompleted}/{todayTotal}
          </Text>
          <View style={styles.miniTrack}>
            <View style={[styles.miniFill, { width: `${questRatio * 100}%` }]} />
          </View>
        </View>
        <View style={[styles.metricCard, isPhone && styles.metricCardPhone]}>
          <Text style={styles.metricLabel}>STREAK</Text>
          <Text style={[styles.metricValue, isPhone && styles.metricValuePhone]}>
            {hunter.streak}d
          </Text>
          <Text style={styles.metricHint}>best {hunter.longestStreak}d</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    backgroundColor: 'rgba(11, 21, 36, 0.82)',
    borderColor: SystemColors.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: Spacing.four,
    gap: Spacing.three,
    shadowColor: SystemColors.glow,
    shadowOpacity: 0.35,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 0 },
    elevation: 8,
  },
  framePhone: {
    padding: Spacing.three,
    borderRadius: 14,
    gap: Spacing.two,
  },
  systemTag: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 2,
    textAlign: 'center',
  },
  systemTagPhone: {
    fontSize: 11,
    letterSpacing: 1.5,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.two,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  name: {
    color: SystemColors.text,
    fontSize: 28,
    fontWeight: '700',
  },
  namePhone: {
    fontSize: 22,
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
    flexShrink: 0,
  },
  rankBadgePhone: {
    width: 58,
    height: 58,
    borderRadius: 10,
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
  rankValuePhone: {
    fontSize: 22,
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
  levelPhone: {
    fontSize: 16,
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
    minWidth: 0,
    backgroundColor: SystemColors.panelElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: SystemColors.border,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  metricCardPhone: {
    padding: Spacing.two,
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
  metricValuePhone: {
    fontSize: 18,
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
