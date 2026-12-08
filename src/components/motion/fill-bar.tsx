import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { SystemColors } from '@/constants/theme';

type FillBarProps = {
  percent: number;
  color?: string;
  height?: number;
  style?: StyleProp<ViewStyle>;
  trackStyle?: StyleProp<ViewStyle>;
};

export function FillBar({
  percent,
  color = SystemColors.xpFill,
  height = 8,
  style,
  trackStyle,
}: FillBarProps) {
  const clamped = Math.max(0, Math.min(100, percent));

  return (
    <View style={[styles.track, { height }, trackStyle, style]}>
      <View style={[styles.fill, { width: `${clamped}%`, backgroundColor: color, height }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    borderRadius: 999,
    backgroundColor: SystemColors.xpTrack,
    overflow: 'hidden',
    width: '100%',
  },
  fill: {
    borderRadius: 999,
  },
});
