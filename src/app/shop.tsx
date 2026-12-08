import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { ScreenScaffold } from '@/components/layout/screen-scaffold';
import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import { useResponsive } from '@/hooks/use-responsive';
import { useRewards } from '@/hooks/use-rewards';

export default function ShopScreen() {
  const { rewards, requests, gold, loading, error, request } = useRewards();
  const { isPhone } = useResponsive();

  return (
    <ScreenScaffold>
      <Text style={styles.heading}>[ REWARDS SHOP ]</Text>
      <Text style={styles.subheading}>Spend Gold on real-world rewards.</Text>

      <View style={styles.goldCard}>
        <Text style={styles.goldLabel}>AVAILABLE GOLD</Text>
        <Text style={styles.goldValue}>{gold}</Text>
      </View>

      {loading && (
        <View style={styles.centerBox}>
          <ActivityIndicator color={SystemColors.glow} />
          <Text style={styles.systemMsg}>[ Opening shop... ]</Text>
        </View>
      )}

      {!loading && error && <Text style={styles.errorMsg}>[ ERROR ] {error}</Text>}

      {!loading && !error && (
        <>
          <Text style={styles.section}>CATALOG</Text>
          {rewards.map((reward) => {
            const alreadyRequested = requests.some(
              (item) => item.rewardId === reward.id && item.status === 'requested'
            );
            const canAfford = gold >= reward.goldCost;
            const disabled = alreadyRequested || !canAfford;

            return (
              <View key={reward.id} style={[styles.card, isPhone && styles.cardPhone]}>
                <View style={styles.cardTop}>
                  <Text style={styles.cardTitle}>{reward.title}</Text>
                  <Text style={styles.cardCost}>{reward.goldCost} G</Text>
                </View>
                <Pressable
                  disabled={disabled}
                  onPress={() => request(reward.id)}
                  style={({ pressed }) => [
                    styles.btn,
                    disabled && styles.btnDisabled,
                    pressed && !disabled && styles.pressed,
                  ]}>
                  <Text style={[styles.btnText, disabled && styles.btnTextDisabled]}>
                    {alreadyRequested
                      ? 'REQUESTED'
                      : !canAfford
                        ? 'NOT ENOUGH GOLD'
                        : 'REQUEST REWARD'}
                  </Text>
                </Pressable>
              </View>
            );
          })}

          <Text style={styles.section}>YOUR REQUESTS</Text>
          {requests.length === 0 ? (
            <Text style={styles.systemMsg}>[ No reward requests yet ]</Text>
          ) : (
            requests.map((item) => (
              <View key={item.id} style={styles.requestRow}>
                <View style={styles.requestText}>
                  <Text style={styles.cardTitle}>{item.rewardTitle}</Text>
                  <Text style={styles.requestMeta}>{item.createdAt.slice(0, 10)}</Text>
                </View>
                <Text
                  style={[
                    styles.requestStatus,
                    item.status === 'approved' && { color: SystemColors.success },
                    item.status === 'rejected' && { color: SystemColors.danger },
                    item.status === 'requested' && { color: SystemColors.gold },
                  ]}>
                  {item.status.toUpperCase()}
                </Text>
              </View>
            ))
          )}
        </>
      )}
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  heading: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 2,
  },
  subheading: { color: SystemColors.textSecondary, fontSize: 15, lineHeight: 22 },
  goldCard: {
    backgroundColor: SystemColors.panel,
    borderWidth: 1,
    borderColor: SystemColors.gold,
    borderRadius: 12,
    padding: Spacing.three,
    gap: 4,
  },
  goldLabel: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 11,
    letterSpacing: 1.5,
  },
  goldValue: {
    color: SystemColors.gold,
    fontFamily: Fonts.mono,
    fontSize: 28,
    fontWeight: '800',
  },
  section: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 11,
    letterSpacing: 2,
    marginTop: Spacing.one,
  },
  card: {
    backgroundColor: SystemColors.panel,
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 14,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  cardPhone: { padding: Spacing.three },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.two,
  },
  cardTitle: { color: SystemColors.text, fontSize: 16, fontWeight: '600', flex: 1, minWidth: 0 },
  cardCost: {
    color: SystemColors.gold,
    fontFamily: Fonts.mono,
    fontSize: 14,
    fontWeight: '700',
    flexShrink: 0,
  },
  btn: {
    backgroundColor: SystemColors.glow,
    borderRadius: 10,
    minHeight: 44,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnDisabled: {
    backgroundColor: SystemColors.panelElevated,
    borderWidth: 1,
    borderColor: SystemColors.border,
  },
  btnText: {
    color: SystemColors.background,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
  },
  btnTextDisabled: { color: SystemColors.textMuted },
  requestRow: {
    backgroundColor: SystemColors.panel,
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 12,
    padding: Spacing.three,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  requestText: { flex: 1, minWidth: 0 },
  requestMeta: { color: SystemColors.textMuted, fontFamily: Fonts.mono, fontSize: 11, marginTop: 4 },
  requestStatus: { fontFamily: Fonts.mono, fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  centerBox: { minHeight: 120, alignItems: 'center', justifyContent: 'center', gap: 8 },
  systemMsg: { color: SystemColors.textSecondary, fontFamily: Fonts.mono, fontSize: 12 },
  errorMsg: { color: SystemColors.danger, fontFamily: Fonts.mono, fontSize: 12 },
  pressed: { opacity: 0.85 },
});
