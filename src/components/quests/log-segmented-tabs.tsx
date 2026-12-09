import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import { useResponsive } from '@/hooks/use-responsive';
import type { QuestLogTab } from '@/types/hunter';

const TABS: { key: QuestLogTab; label: string; short: string }[] = [
  { key: 'daily', label: 'DAILY', short: 'DAILY' },
  { key: 'boss', label: 'WEEKLY BOSS', short: 'BOSS' },
  { key: 'special', label: 'SPECIAL', short: 'SPECIAL' },
];

type LogSegmentedTabsProps = {
  active: QuestLogTab;
  onChange: (tab: QuestLogTab) => void;
};

export function LogSegmentedTabs({ active, onChange }: LogSegmentedTabsProps) {
  const { isPhone } = useResponsive();

  return (
    <View style={styles.wrap}>
      {TABS.map((tab) => {
        const selected = tab.key === active;
        return (
          <Pressable
            key={tab.key}
            onPress={() => onChange(tab.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={`${tab.label} log`}
            style={[styles.tab, selected && styles.tabActive]}>
            <Text
              numberOfLines={1}
              style={[styles.label, selected && styles.labelActive, isPhone && styles.labelPhone]}>
              {isPhone ? tab.short : tab.label}
            </Text>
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
    minWidth: 0,
    minHeight: 40,
    paddingVertical: Spacing.two,
    paddingHorizontal: 4,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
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
    textAlign: 'center',
  },
  labelPhone: {
    fontSize: 10,
    letterSpacing: 0.4,
  },
  labelActive: {
    color: SystemColors.glow,
  },
});
