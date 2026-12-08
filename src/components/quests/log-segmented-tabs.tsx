import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import type { QuestLogTab } from '@/types/hunter';

const TABS: { key: QuestLogTab; label: string }[] = [
  { key: 'daily', label: 'DAILY' },
  { key: 'boss', label: 'WEEKLY BOSS' },
  { key: 'special', label: 'SPECIAL' },
];

type LogSegmentedTabsProps = {
  active: QuestLogTab;
  onChange: (tab: QuestLogTab) => void;
};

export function LogSegmentedTabs({ active, onChange }: LogSegmentedTabsProps) {
  return (
    <View style={styles.wrap}>
      {TABS.map((tab) => {
        const selected = tab.key === active;
        return (
          <Pressable
            key={tab.key}
            onPress={() => onChange(tab.key)}
            style={[styles.tab, selected && styles.tabActive]}>
            <Text style={[styles.label, selected && styles.labelActive]}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    backgroundColor: SystemColors.panel,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: SystemColors.border,
    padding: 4,
    gap: 4,
  },
  tab: {
    flex: 1,
    paddingVertical: Spacing.two,
    borderRadius: 8,
    alignItems: 'center',
  },
  tabActive: {
    backgroundColor: SystemColors.glowSoft,
    borderWidth: 1,
    borderColor: SystemColors.glow,
  },
  label: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  labelActive: {
    color: SystemColors.glow,
  },
});
