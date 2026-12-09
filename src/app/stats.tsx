import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { ScreenScaffold } from '@/components/layout/screen-scaffold';
import { SimpleBarChart } from '@/components/stats/simple-bar-chart';
import { STAT_KEYS, STAT_LABELS, type StatKey } from '@/constants/game';
import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import { useProgress } from '@/hooks/use-progress';
import { useResponsive } from '@/hooks/use-responsive';

const STAT_COLORS: Record<StatKey, string> = {
  str: SystemColors.str,
  agi: SystemColors.agi,
  vit: SystemColors.vit,
  int: SystemColors.int,
  discipline: SystemColors.discipline,
};

export default function StatsScreen() {
  const { snapshot, loading, error } = useProgress();
  const { isPhone } = useResponsive();
  const [metric, setMetric] = useState<StatKey>('str');

  return (
    <ScreenScaffold>
      <Text style={styles.heading}>[ STATS & PROGRESS ]</Text>
      <Text style={styles.subheading}>Growth curves, records, and weekly rate.</Text>

      {loading && (
        <View style={styles.centerBox}>
          <ActivityIndicator color={SystemColors.glow} />
          <Text style={styles.systemMsg}>[ Analyzing hunter data... ]</Text>
        </View>
      )}

      {!loading && error && <Text style={styles.errorMsg}>[ ERROR ] {error}</Text>}

      {!loading && !error && snapshot && (
        <>
          <View style={[styles.metricsRow, isPhone && styles.metricsRowPhone]}>
            <View style={[styles.metricCard, isPhone && styles.metricCardPhone]}>
              <Text style={styles.metricLabel}>TOTAL XP</Text>
              <Text style={[styles.metricValue, isPhone && styles.metricValuePhone]}>
                {snapshot.totalXpEarned}
              </Text>
            </View>
            <View style={[styles.metricCard, isPhone && styles.metricCardPhone]}>
              <Text style={styles.metricLabel}>WEEK RATE</Text>
              <Text style={[styles.metricValue, isPhone && styles.metricValuePhone]}>
                {snapshot.weeklyCompletionRate}%
              </Text>
            </View>
            <View style={[styles.metricCard, isPhone && styles.metricCardPhone]}>
              <Text style={styles.metricLabel}>STREAK</Text>
              <Text style={[styles.metricValue, isPhone && styles.metricValuePhone]}>
                {snapshot.hunter.streak}d
              </Text>
            </View>
          </View>

          <View style={[styles.panel, isPhone && styles.panelPhone]}>
            <Text style={styles.panelTitle}>CURRENT STAT LEVELS</Text>
            <View style={styles.metricTabs}>
              {STAT_KEYS.map((key) => (
                <Pressable
                  key={key}
                  onPress={() => setMetric(key)}
                  style={[styles.metricTab, metric === key && styles.metricTabActive]}>
                  <Text
                    style={[styles.metricTabText, metric === key && { color: STAT_COLORS[key] }]}>
                    {isPhone && key === 'discipline' ? 'DISC' : STAT_LABELS[key]}
                  </Text>
                </Pressable>
              ))}
            </View>
            <SimpleBarChart
              data={snapshot.statHistory}
              metric={metric}
              color={STAT_COLORS[metric]}
            />
          </View>

          <View style={[styles.panel, isPhone && styles.panelPhone]}>
            <Text style={styles.panelTitle}>PERSONAL BESTS</Text>
            {snapshot.personalBests.length === 0 ? (
              <Text style={styles.systemMsg}>[ No records yet ]</Text>
            ) : (
              snapshot.personalBests.map((pb) => (
                <View key={pb.exercise} style={styles.pbRow}>
                  <View style={styles.pbText}>
                    <Text style={styles.pbTitle}>{pb.exercise}</Text>
                    <Text style={styles.pbDate}>{pb.date}</Text>
                  </View>
                  <Text style={styles.pbValue}>
                    {pb.value} {pb.unit}
                  </Text>
                </View>
              ))
            )}
          </View>

          <View style={[styles.panel, isPhone && styles.panelPhone]}>
            <Text style={styles.panelTitle}>CURRENT STATS</Text>
            {STAT_KEYS.map((key) => (
              <View key={key} style={styles.statRow}>
                <Text style={[styles.statLabel, { color: STAT_COLORS[key] }]}>
                  {STAT_LABELS[key]}
                </Text>
                <Text style={styles.statValue}>{snapshot.stats[key]}</Text>
              </View>
            ))}
          </View>
        </>
      )}
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  heading: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 2,
  },
  subheading: { color: SystemColors.textSecondary, fontSize: 15, lineHeight: 22 },
  centerBox: { minHeight: 140, alignItems: 'center', justifyContent: 'center', gap: 8 },
  systemMsg: { color: SystemColors.textSecondary, fontFamily: Fonts.mono, fontSize: 12 },
  errorMsg: {
    color: SystemColors.danger,
    fontFamily: Fonts.mono,
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
    paddingHorizontal: Spacing.two,
  },
  metricsRow: { flexDirection: 'row', gap: Spacing.two },
  metricsRowPhone: { gap: 8 },
  metricCard: {
    flex: 1,
    minWidth: 0,
    backgroundColor: SystemColors.panel,
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 12,
    padding: Spacing.three,
    gap: 4,
  },
  metricCardPhone: { padding: Spacing.two },
  metricLabel: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 9,
    letterSpacing: 0.8,
  },
  metricValue: {
    color: SystemColors.text,
    fontFamily: Fonts.mono,
    fontSize: 18,
    fontWeight: '700',
  },
  metricValuePhone: { fontSize: 15 },
  panel: {
    backgroundColor: SystemColors.panel,
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 16,
    padding: Spacing.four,
    gap: Spacing.three,
  },
  panelPhone: { padding: Spacing.three, borderRadius: 14 },
  panelTitle: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 11,
    letterSpacing: 2,
  },
  metricTabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  metricTab: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: SystemColors.panelElevated,
  },
  metricTabActive: {
    borderWidth: 1,
    borderColor: SystemColors.border,
  },
  metricTabText: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
  },
  pbRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: SystemColors.border,
  },
  pbText: { flex: 1, minWidth: 0 },
  pbTitle: { color: SystemColors.text, fontSize: 15, fontWeight: '600' },
  pbDate: { color: SystemColors.textMuted, fontFamily: Fonts.mono, fontSize: 11, marginTop: 2 },
  pbValue: { color: SystemColors.gold, fontFamily: Fonts.mono, fontSize: 14, fontWeight: '700' },
  statRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  statLabel: { fontFamily: Fonts.mono, fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  statValue: { color: SystemColors.text, fontFamily: Fonts.mono, fontSize: 14, fontWeight: '700' },
});
