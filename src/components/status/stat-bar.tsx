import { StyleSheet, Text, View } from 'react-native';

import { FillBar } from '@/components/motion/fill-bar';
import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import { useResponsive } from '@/hooks/use-responsive';

type StatBarProps = {
  label: string;
  value: number;
  color: string;
  max?: number;
};

export function StatBar({ label, value, color, max = 100 }: StatBarProps) {
  const { isPhone } = useResponsive();
  const percent = Math.max(0, Math.min(100, (value / max) * 100));

  return (
    <View style={styles.row} data-reveal="">
      <Text style={[styles.label, { color }, isPhone && styles.labelPhone]} numberOfLines={1}>
        {label}
      </Text>
      <FillBar percent={percent} color={color} height={isPhone ? 7 : 8} style={styles.bar} />
      <Text style={[styles.value, isPhone && styles.valuePhone]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  label: {
    width: 92,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
  },
  labelPhone: {
    width: 56,
    fontSize: 11,
    letterSpacing: 0.5,
  },
  bar: {
    flex: 1,
    minWidth: 0,
  },
  value: {
    width: 28,
    textAlign: 'right',
    color: SystemColors.text,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '600',
  },
  valuePhone: {
    width: 24,
    fontSize: 11,
  },
});
