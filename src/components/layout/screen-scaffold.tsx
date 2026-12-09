import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BottomTabInset, MaxContentWidth } from '@/constants/theme';
import { useResponsive } from '@/hooks/use-responsive';

type ScreenScaffoldProps = {
  children: ReactNode;
  scroll?: boolean;
  /** Enable when the screen has TextInputs (Admin PIN / forms). */
  keyboardAware?: boolean;
};

/** Consistent mobile-safe padding + max width for every screen. */
export function ScreenScaffold({
  children,
  scroll = true,
  keyboardAware = false,
}: ScreenScaffoldProps) {
  const { contentPaddingX, contentPaddingTop, sectionGap } = useResponsive();

  const contentStyle = {
    ...styles.content,
    paddingHorizontal: contentPaddingX,
    paddingTop: contentPaddingTop,
    paddingBottom: BottomTabInset + 16,
    gap: sectionGap,
  };

  const body = scroll ? (
    <ScrollView
      contentContainerStyle={contentStyle}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag">
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.flex, contentStyle]}>{children}</View>
  );

  return (
    <View style={styles.root}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        {keyboardAware ? (
          <KeyboardAvoidingView
            style={styles.flex}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}>
            {body}
          </KeyboardAvoidingView>
        ) : (
          body
        )}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  safe: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  content: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
});
