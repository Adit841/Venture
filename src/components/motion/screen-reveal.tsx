import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

type ScreenRevealProps = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
};

/** Native passthrough — motion lives in the .web version. */
export function ScreenReveal({ children, style }: ScreenRevealProps) {
  return <View style={style}>{children}</View>;
}
