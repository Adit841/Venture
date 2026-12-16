import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import type {
  RecoverClockRollbackResult,
  ResolveRolloverGapResult,
  RolloverFreezeState,
  RolloverGapDecision,
} from '@/game/daily-rollover-engine';

type GapPreview = {
  deviceDate: string;
  daysAffected: number;
  holdSince: string;
  cursor: string | null;
};

type DateReviewPanelProps = {
  freeze: RolloverFreezeState | null;
  gapPreview: GapPreview | null;
  busy: boolean;
  error: string | null;
  onResolveGap: (input: {
    decision: RolloverGapDecision;
    pin: string;
    deviceDateConfirmed: boolean;
  }) => Promise<ResolveRolloverGapResult>;
  onRecoverRollback: (input: {
    pin: string;
    deviceDateConfirmed: boolean;
  }) => Promise<RecoverClockRollbackResult>;
};

function decisionLabel(decision: RolloverGapDecision): string {
  if (decision === 'missed') return 'Count as missed';
  if (decision === 'excused') return 'Excuse';
  return 'Date was wrong';
}

function decisionBlurb(decision: RolloverGapDecision): string {
  if (decision === 'missed') {
    return 'Close each held day normally. Incomplete days fail and break the streak.';
  }
  if (decision === 'excused') {
    return 'Incomplete days become excused (streak-neutral). Days already fully cleared stay successful.';
  }
  return 'Write no outcomes and keep the last session cursor. Only works when the device date is plausible again.';
}

export function DateReviewPanel({
  freeze,
  gapPreview,
  busy,
  error,
  onResolveGap,
  onRecoverRollback,
}: DateReviewPanelProps) {
  const [pin, setPin] = useState('');
  const [confirmed, setConfirmed] = useState(false);

  const deviceDate = freeze?.deviceDate ?? gapPreview?.deviceDate ?? '—';
  const daysAffected = gapPreview?.daysAffected ?? freeze?.daysAffected ?? 0;
  const holdSince = gapPreview?.holdSince ?? freeze?.holdSince;
  const cursor = freeze?.cursor ?? gapPreview?.cursor;

  const runGapDecision = (decision: RolloverGapDecision) => {
    if (busy) return;
    if (!confirmed) {
      Alert.alert(
        'Confirm the date first',
        'Check the device date and days affected, then tick Confirm before continuing.'
      );
      return;
    }
    if (!pin.trim()) {
      Alert.alert('PIN required', 'Re-enter your Admin PIN to apply this decision.');
      return;
    }

    Alert.alert(
      decisionLabel(decision),
      `Device date: ${deviceDate}\nDays affected: ${daysAffected}\n\n${decisionBlurb(decision)}\n\nContinue?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm',
          style: decision === 'missed' ? 'destructive' : 'default',
          onPress: () => {
            void (async () => {
              const result = await onResolveGap({
                decision,
                pin,
                deviceDateConfirmed: true,
              });
              if (result.ok) {
                setPin('');
                setConfirmed(false);
                Alert.alert('Saved', `${decisionLabel(decision)} applied.`);
              }
            })();
          },
        },
      ]
    );
  };

  const runRollbackRecover = () => {
    if (busy) return;
    if (!confirmed) {
      Alert.alert(
        'Confirm the date first',
        'Check the device date, then tick Confirm before recovering.'
      );
      return;
    }
    if (!pin.trim()) {
      Alert.alert('PIN required', 'Re-enter your Admin PIN to recover.');
      return;
    }

    Alert.alert(
      'Recover from wrong date?',
      `Device date: ${deviceDate}\nLast session cursor: ${cursor ?? '—'}\n\nThis moves the cursor back to today, removes outcomes after today, and keeps earlier closed days. Continue?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Recover',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              const result = await onRecoverRollback({
                pin,
                deviceDateConfirmed: true,
              });
              if (result.ok) {
                setPin('');
                setConfirmed(false);
                Alert.alert('Recovered', 'Cursor moved to today’s device date.');
              }
            })();
          },
        },
      ]
    );
  };

  return (
    <View style={styles.list}>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Device calendar review</Text>
        <Text style={styles.cardDesc}>
          Parents resolve large date jumps and clock mistakes here. Hunter play stays frozen until
          this is clear.
        </Text>

        <View style={styles.summaryBox}>
          <Text style={styles.summaryLabel}>DEVICE DATE</Text>
          <Text style={styles.summaryValue}>{deviceDate}</Text>
          <Text style={styles.summaryLabel}>LAST SESSION CURSOR</Text>
          <Text style={styles.summaryValue}>{cursor ?? '—'}</Text>
          {holdSince ? (
            <>
              <Text style={styles.summaryLabel}>HOLD SINCE</Text>
              <Text style={styles.summaryValue}>{holdSince}</Text>
            </>
          ) : null}
          {freeze?.freezeReason === 'gap_hold' || daysAffected > 0 ? (
            <>
              <Text style={styles.summaryLabel}>DAYS AFFECTED</Text>
              <Text style={styles.summaryValue}>{daysAffected}</Text>
            </>
          ) : null}
          <Text style={styles.summaryLabel}>STATUS</Text>
          <Text style={styles.summaryValue}>
            {freeze?.freezeReason === 'clock_rollback'
              ? 'Clock rollback freeze'
              : freeze?.freezeReason === 'gap_hold'
                ? 'Gap hold — parent review required'
                : 'No freeze'}
          </Text>
        </View>

        <Text style={styles.hint}>Re-enter Admin PIN for this action</Text>
        <TextInput
          value={pin}
          onChangeText={setPin}
          secureTextEntry
          keyboardType="number-pad"
          maxLength={6}
          placeholder="PIN"
          placeholderTextColor={SystemColors.textMuted}
          style={styles.pinInput}
          editable={!busy}
          accessibilityLabel="Confirm Admin PIN for date action"
        />

        <Pressable
          disabled={busy}
          onPress={() => setConfirmed((prev) => !prev)}
          style={[styles.confirmRow, confirmed && styles.confirmRowOn]}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: confirmed }}>
          <Text style={styles.confirmCheck}>{confirmed ? '✓' : '○'}</Text>
          <Text style={styles.confirmText}>
            I confirm this device date
            {freeze?.freezeReason === 'gap_hold' || daysAffected > 0
              ? ` and ${daysAffected} day(s) affected`
              : ''}
            .
          </Text>
        </Pressable>

        {error ? <Text style={styles.errorMsg}>{error}</Text> : null}
        {busy ? (
          <View style={styles.busyRow}>
            <ActivityIndicator color={SystemColors.glow} />
            <Text style={styles.hint}>Working…</Text>
          </View>
        ) : null}
      </View>

      {freeze?.freezeReason === 'gap_hold' ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Gap hold options</Text>
          <Text style={styles.cardDesc}>
            Show the hunter the device date above, then choose one option. Buttons stay off while an
            action runs.
          </Text>

          <Pressable
            disabled={busy}
            style={({ pressed }) => [
              styles.dangerBtn,
              busy && styles.btnDisabled,
              pressed && !busy && styles.pressed,
            ]}
            onPress={() => runGapDecision('missed')}>
            <Text style={styles.dangerBtnText}>COUNT AS MISSED</Text>
          </Pressable>
          <Text style={styles.optionHint}>{decisionBlurb('missed')}</Text>

          <Pressable
            disabled={busy}
            style={({ pressed }) => [
              styles.primaryBtn,
              busy && styles.btnDisabled,
              pressed && !busy && styles.pressed,
            ]}
            onPress={() => runGapDecision('excused')}>
            <Text style={styles.primaryBtnText}>EXCUSE DAYS</Text>
          </Pressable>
          <Text style={styles.optionHint}>{decisionBlurb('excused')}</Text>

          <Pressable
            disabled={busy}
            style={({ pressed }) => [
              styles.secondaryBtn,
              busy && styles.btnDisabled,
              pressed && !busy && styles.pressed,
            ]}
            onPress={() => runGapDecision('date_was_wrong')}>
            <Text style={styles.secondaryBtnText}>DATE WAS WRONG</Text>
          </Pressable>
          <Text style={styles.optionHint}>{decisionBlurb('date_was_wrong')}</Text>
        </View>
      ) : null}

      {freeze?.freezeReason === 'clock_rollback' ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Rollback recovery</Text>
          <Text style={styles.cardDesc}>
            Use when the phone date jumped backward. After PIN + confirmation, the cursor moves to
            today’s device date and future phantom outcomes are removed.
          </Text>
          <Pressable
            disabled={busy}
            style={({ pressed }) => [
              styles.dangerBtn,
              busy && styles.btnDisabled,
              pressed && !busy && styles.pressed,
            ]}
            onPress={runRollbackRecover}>
            <Text style={styles.dangerBtnText}>RECOVER TO DEVICE DATE</Text>
          </Pressable>
        </View>
      ) : null}

      {freeze?.freezeReason == null ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>All clear</Text>
          <Text style={styles.cardDesc}>
            No gap hold or clock rollback freeze is active. Hunter play can continue normally.
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: Spacing.three },
  card: {
    backgroundColor: SystemColors.panel,
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 12,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  cardTitle: {
    color: SystemColors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  cardDesc: {
    color: SystemColors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  summaryBox: {
    backgroundColor: SystemColors.panelElevated,
    borderRadius: 10,
    padding: Spacing.three,
    gap: 4,
  },
  summaryLabel: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.2,
    marginTop: Spacing.one,
  },
  summaryValue: {
    color: SystemColors.text,
    fontFamily: Fonts.mono,
    fontSize: 13,
  },
  hint: {
    color: SystemColors.textMuted,
    fontSize: 12,
  },
  optionHint: {
    color: SystemColors.textMuted,
    fontSize: 12,
    lineHeight: 17,
    marginBottom: Spacing.one,
  },
  pinInput: {
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 10,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    color: SystemColors.text,
    fontFamily: Fonts.mono,
    fontSize: 16,
    letterSpacing: 4,
  },
  confirmRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 10,
    padding: Spacing.two,
  },
  confirmRowOn: {
    borderColor: SystemColors.success,
    backgroundColor: SystemColors.glowSoft,
  },
  confirmCheck: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 14,
    fontWeight: '700',
    width: 18,
  },
  confirmText: {
    flex: 1,
    color: SystemColors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  errorMsg: {
    color: SystemColors.danger,
    fontSize: 13,
    lineHeight: 18,
  },
  busyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  primaryBtn: {
    backgroundColor: SystemColors.glow,
    borderRadius: 10,
    paddingVertical: Spacing.two + 2,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: SystemColors.background,
    fontFamily: Fonts.mono,
    fontWeight: '700',
    fontSize: 12,
    letterSpacing: 1,
  },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 10,
    paddingVertical: Spacing.two + 2,
    alignItems: 'center',
  },
  secondaryBtnText: {
    color: SystemColors.text,
    fontFamily: Fonts.mono,
    fontWeight: '700',
    fontSize: 12,
    letterSpacing: 1,
  },
  dangerBtn: {
    backgroundColor: SystemColors.danger,
    borderRadius: 10,
    paddingVertical: Spacing.two + 2,
    alignItems: 'center',
  },
  dangerBtnText: {
    color: SystemColors.text,
    fontFamily: Fonts.mono,
    fontWeight: '700',
    fontSize: 12,
    letterSpacing: 1,
  },
  btnDisabled: {
    opacity: 0.45,
  },
  pressed: {
    opacity: 0.85,
  },
});
