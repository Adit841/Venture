import { useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BossLogRow } from '@/components/quests/boss-log-row';
import { LogSegmentedTabs } from '@/components/quests/log-segmented-tabs';
import { QuestLogRow } from '@/components/quests/quest-log-row';
import { BottomTabInset, Fonts, MaxContentWidth, Spacing, SystemColors } from '@/constants/theme';
import { useQuestLog } from '@/hooks/use-quest-log';
import type { QuestLogTab } from '@/types/hunter';

export default function QuestLogScreen() {
  const { entries, bosses, loading, error } = useQuestLog();
  const [tab, setTab] = useState<QuestLogTab>('daily');

  const dailyEntries = useMemo(
    () => entries.filter((entry) => entry.status !== 'pending'),
    [entries]
  );

  return (
    <View style={styles.root}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}>
          <Text style={styles.heading}>[ QUEST LOG ]</Text>
          <Text style={styles.subheading}>History of cleared, missed, and boss trials.</Text>

          <LogSegmentedTabs active={tab} onChange={setTab} />

          {loading && (
            <View style={styles.centerBox}>
              <ActivityIndicator color={SystemColors.glow} />
              <Text style={styles.systemMsg}>[ Syncing quest archive... ]</Text>
            </View>
          )}

          {!loading && error && (
            <View style={styles.centerBox}>
              <Text style={styles.errorMsg}>[ ERROR ] {error}</Text>
            </View>
          )}

          {!loading && !error && tab === 'daily' && (
            <View style={styles.list}>
              {dailyEntries.length === 0 ? (
                <Text style={styles.empty}>[ No daily history yet ]</Text>
              ) : (
                dailyEntries.map((entry) => <QuestLogRow key={entry.id} entry={entry} />)
              )}
            </View>
          )}

          {!loading && !error && tab === 'boss' && (
            <View style={styles.list}>
              {bosses.length === 0 ? (
                <Text style={styles.empty}>[ No weekly boss records ]</Text>
              ) : (
                bosses.map((boss) => <BossLogRow key={boss.id} boss={boss} />)
              )}
            </View>
          )}

          {!loading && !error && tab === 'special' && (
            <View style={styles.centerBox}>
              <Text style={styles.empty}>[ Special quests unlock later ]</Text>
              <Text style={styles.systemMsg}>UI shell ready. Content comes in a future chunk.</Text>
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: SystemColors.background,
  },
  safe: {
    flex: 1,
  },
  content: {
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.four,
    maxWidth: MaxContentWidth,
    width: '100%',
    alignSelf: 'center',
    gap: Spacing.three,
  },
  heading: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 2,
  },
  subheading: {
    color: SystemColors.textSecondary,
    fontSize: 16,
    marginBottom: Spacing.one,
  },
  list: {
    gap: Spacing.two,
  },
  centerBox: {
    minHeight: 160,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  empty: {
    color: SystemColors.textSecondary,
    fontFamily: Fonts.mono,
    fontSize: 12,
    textAlign: 'center',
  },
  systemMsg: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 11,
    textAlign: 'center',
  },
  errorMsg: {
    color: SystemColors.danger,
    fontFamily: Fonts.mono,
    fontSize: 12,
    textAlign: 'center',
  },
});
