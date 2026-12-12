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

  if (isPhone) {
    return (
      <View style={styles.stack} data-reveal="">
        <View style={styles.stackHeader}>
          <Text style={[styles.stackLabel, { color }]}>{label}</Text>
          <Text style={styles.stackValue}>{value}</Text>
        </View>
        <FillBar percent={percent} color={color} height={5} style={styles.stackBar} />
      </View>
    );
  }

  return (
    <View style={styles.row} data-reveal="">
      <Text style={[styles.label, { color }]}>{label}</Text>
      <FillBar percent={percent} color={color} height={7} style={styles.bar} />
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: 6,
  },
  stackHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  stackLabel: {
    flexShrink: 1,
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  stackValue: {
    color: SystemColors.text,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '700',
  },
  stackBar: {
    width: '100%',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  label: {
    width: 124,
    flexShrink: 0,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  bar: {
    flex: 1,
    minWidth: 0,
    maxWidth: 220,
  },
  value: {
    width: 28,
    textAlign: 'right',
    color: SystemColors.text,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '600',
  },
});
