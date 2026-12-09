import { useGSAP } from '@gsap/react';
import { gsap } from 'gsap';
import { useRef } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { SystemColors } from '@/constants/theme';

gsap.registerPlugin(useGSAP);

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
  const fillRef = useRef<any>(null);
  const clamped = Math.max(0, Math.min(100, percent));

  useGSAP(
    () => {
      const node = fillRef.current as unknown as HTMLElement | null;
      if (!node) {
        return;
      }

      gsap.fromTo(
        node,
        { width: '0%' },
        {
          width: `${clamped}%`,
          duration: 0.95,
          ease: 'power2.out',
          delay: 0.2,
        }
      );
    },
    { dependencies: [clamped, color] }
  );

  return (
    <View style={[styles.track, { height }, trackStyle, style]}>
      <View
        ref={fillRef}
        style={[styles.fill, { width: '0%', backgroundColor: color, height }]}
      />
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
