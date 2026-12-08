import {
  Tabs,
  TabList,
  TabTrigger,
  TabSlot,
  TabTriggerSlotProps,
  TabListProps,
} from 'expo-router/ui';
import { Pressable, View, StyleSheet, Text } from 'react-native';

import { Fonts, SystemColors } from '@/constants/theme';
import { useResponsive } from '@/hooks/use-responsive';

const TABS = [
  { name: 'status', href: '/', label: 'Status', short: 'Status' },
  { name: 'quests', href: '/quests', label: 'Quests', short: 'Quests' },
  { name: 'log', href: '/log', label: 'Log', short: 'Log' },
  { name: 'stats', href: '/stats', label: 'Stats', short: 'Stats' },
  { name: 'shop', href: '/shop', label: 'Shop', short: 'Shop' },
  { name: 'admin', href: '/admin', label: 'Admin', short: 'Admin' },
] as const;

export default function AppTabs() {
  return (
    <Tabs>
      <TabSlot style={styles.slot} />
      <TabList asChild>
        <CustomTabList>
          {TABS.map((tab) => (
            <TabTrigger key={tab.name} name={tab.name} href={tab.href} asChild>
              <TabButton short={tab.short}>{tab.label}</TabButton>
            </TabTrigger>
          ))}
        </CustomTabList>
      </TabList>
    </Tabs>
  );
}

type TabButtonProps = TabTriggerSlotProps & {
  short?: string;
};

export function TabButton({
  children,
  short,
  isFocused,
  onPress,
  onLongPress,
}: TabButtonProps) {
  const { isPhone } = useResponsive();
  const label = isPhone && short ? short : children;

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [styles.tabPressable, pressed && styles.pressed]}>
      <View style={[styles.tabButtonView, isFocused && styles.tabButtonActive]}>
        <View style={[styles.dot, isFocused && styles.dotActive]} />
        <Text
          numberOfLines={1}
          style={[styles.tabLabel, isFocused && styles.tabLabelActive, isPhone && styles.tabLabelPhone]}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

export function CustomTabList(props: TabListProps) {
  const { isPhone } = useResponsive();

  return (
    <View {...props} style={styles.tabListContainer}>
      <View style={[styles.innerContainer, isPhone && styles.innerContainerPhone]}>
        {!isPhone && <Text style={styles.brandText}>HUNTER</Text>}
        <View style={styles.tabsWrap}>{props.children}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  slot: {
    height: '100%',
  },
  tabListContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    paddingHorizontal: 10,
    paddingBottom: 10,
    paddingTop: 6,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'transparent',
  },
  innerContainer: {
    width: '100%',
    maxWidth: 800,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(11, 21, 36, 0.96)',
    borderWidth: 1,
    borderColor: SystemColors.border,
  },
  innerContainerPhone: {
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderRadius: 16,
  },
  brandText: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    paddingHorizontal: 6,
  },
  tabsWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'space-between',
    gap: 2,
  },
  tabPressable: {
    flex: 1,
    minWidth: 0,
  },
  tabButtonView: {
    minHeight: 44,
    paddingVertical: 6,
    paddingHorizontal: 2,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  tabButtonActive: {
    backgroundColor: SystemColors.glowSoft,
  },
  dot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'transparent',
  },
  dotActive: {
    backgroundColor: SystemColors.glow,
  },
  tabLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: SystemColors.textSecondary,
    textAlign: 'center',
  },
  tabLabelPhone: {
    fontSize: 10,
  },
  tabLabelActive: {
    color: SystemColors.glow,
  },
  pressed: {
    opacity: 0.75,
  },
});
