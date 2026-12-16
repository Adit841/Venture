import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useState } from 'react';

import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import type { RankTrialUiStatus, StatusSnapshot } from '@/types/hunter';

const STATUS_COPY: Record<RankTrialUiStatus, string> = {
  locked: 'LOCKED',
  eligible: 'ELIGIBLE',
  submitted: 'SUBMITTED',
  rejected: 'REJECTED — RETRY',
  max: 'MAX RANK',
};

type RankProgressCardProps = {
  rankProgress: StatusSnapshot['rankProgress'];
  currentRank: string;
  level: number;
  submitting?: boolean;
  /** When true, trial submit stays off (system freeze). */
  actionsDisabled?: boolean;
  onSubmitTrial?: (input: { note?: string }) => Promise<unknown>;
};

export function RankProgressCard({
  rankProgress,
  currentRank,
  level,
  submitting,
  actionsDisabled = false,
  onSubmitTrial,
}: RankProgressCardProps) {
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const {
    nextRank,
    nextMinLevel,
    trialUiStatus,
    instructions,
    trialType,
    benchmarkValue,
    benchmarkUnit,
    rejectionReason,
  } = rankProgress;

  const canSubmit =
    (trialUiStatus === 'eligible' || trialUiStatus === 'rejected') &&
    Boolean(onSubmitTrial) &&
    !submitting &&
    !busy &&
    !actionsDisabled;

  return (
    <View style={styles.card}>
      <Text style={styles.heading}>RANK ADVANCEMENT</Text>
      <Text style={styles.sub}>
        Level grows from quests. Rank only rises after a parent-approved trial.
      </Text>

      <View style={styles.row}>
        <View style={styles.pill}>
          <Text style={styles.pillLabel}>CURRENT</Text>
          <Text style={styles.pillValue}>{currentRank}</Text>
        </View>
        <Text style={styles.arrow}>→</Text>
        <View style={styles.pill}>
          <Text style={styles.pillLabel}>NEXT</Text>
          <Text style={styles.pillValue}>{nextRank ?? '—'}</Text>
        </View>
        <View style={[styles.statusPill, STATUS_STYLES[trialUiStatus]]}>
          <Text style={styles.statusText}>{STATUS_COPY[trialUiStatus]}</Text>
        </View>
      </View>

      {nextRank && nextMinLevel != null && (
        <Text style={styles.meta}>
          Required level for Rank {nextRank}: {nextMinLevel} (you are LV. {level})
        </Text>
      )}

      {trialUiStatus === 'locked' && nextMinLevel != null && level < nextMinLevel && (
        <Text style={styles.hint}>
          Keep training. Reach level {nextMinLevel} to unlock the Rank {nextRank} trial.
        </Text>
      )}

      {trialUiStatus === 'max' && (
        <Text style={styles.hint}>You hold the highest rank. Keep clearing daily quests.</Text>
      )}

      {instructions && trialUiStatus !== 'locked' && trialUiStatus !== 'max' && (
        <View style={styles.trialBox}>
          <Text style={styles.trialLabel}>TRIAL</Text>
          {trialType && (
            <Text style={styles.meta}>
              Type: {trialType.toUpperCase()}
              {benchmarkValue != null
                ? ` · Target ${benchmarkValue}${benchmarkUnit ? ` ${benchmarkUnit}` : ''}`
                : ''}
            </Text>
          )}
          <Text style={styles.instructions}>{instructions}</Text>
        </View>
      )}

      {trialUiStatus === 'rejected' && rejectionReason ? (
        <Text style={styles.reject}>Parent note: {rejectionReason}</Text>
      ) : null}

      {trialUiStatus === 'submitted' && (
        <Text style={styles.hint}>Waiting for parent review. Rank stays {currentRank}.</Text>
      )}

      {actionsDisabled &&
        (trialUiStatus === 'eligible' || trialUiStatus === 'rejected') && (
          <Text style={styles.hint}>
            System frozen — rank trials unlock again after a parent clears the date review in Admin.
          </Text>
        )}

      {canSubmit && (
        <View style={styles.submitBlock}>
          <TextInput
            value={note}
            onChangeText={setNote}
            maxLength={1000}
            placeholder="Optional note for your parent"
            placeholderTextColor={SystemColors.textMuted}
            style={styles.noteInput}
            editable={!busy}
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Pressable
            disabled={busy}
            onPress={() => {
              if (!onSubmitTrial || busy) return;
              setBusy(true);
              setError(null);
              void onSubmitTrial({ note: note.trim() || undefined })
                .then((result) => {
                  const failed =
                    result != null &&
                    typeof result === 'object' &&
                    'ok' in result &&
                    (result as { ok: boolean }).ok === false;
                  if (failed) {
                    setError(
                      String((result as { message?: string }).message ?? 'Could not submit trial.')
                    );
                  } else {
                    setNote('');
                  }
                })
                .finally(() => setBusy(false));
            }}
            style={({ pressed }) => [
              styles.submitBtn,
              busy && styles.submitBtnDisabled,
              pressed && !busy && styles.pressed,
            ]}>
            {busy ? (
              <ActivityIndicator color={SystemColors.background} />
            ) : (
              <Text style={styles.submitBtnText}>SUBMIT RANK TRIAL</Text>
            )}
          </Pressable>
        </View>
      )}
    </View>
  );
}

const STATUS_STYLES: Record<RankTrialUiStatus, object> = {
  locked: {
    borderColor: SystemColors.border,
    backgroundColor: SystemColors.panelElevated,
  },
  eligible: {
    borderColor: SystemColors.success,
    backgroundColor: 'rgba(61, 220, 151, 0.12)',
  },
  submitted: {
    borderColor: SystemColors.gold,
    backgroundColor: 'rgba(240, 193, 74, 0.12)',
  },
  rejected: {
    borderColor: SystemColors.danger,
    backgroundColor: 'rgba(255, 92, 122, 0.12)',
  },
  max: {
    borderColor: SystemColors.glow,
    backgroundColor: SystemColors.glowSoft,
  },
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: SystemColors.panel,
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 14,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  heading: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  sub: {
    color: SystemColors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  pill: {
    backgroundColor: SystemColors.panelElevated,
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    minWidth: 64,
    alignItems: 'center',
  },
  pillLabel: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 9,
    letterSpacing: 1,
  },
  pillValue: {
    color: SystemColors.text,
    fontFamily: Fonts.mono,
    fontSize: 18,
    fontWeight: '800',
  },
  arrow: {
    color: SystemColors.textMuted,
    fontSize: 16,
  },
  statusPill: {
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
  },
  statusText: {
    color: SystemColors.text,
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  meta: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 11,
  },
  hint: {
    color: SystemColors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  trialBox: {
    backgroundColor: SystemColors.panelElevated,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: SystemColors.border,
    padding: Spacing.three,
    gap: 6,
  },
  trialLabel: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 10,
    letterSpacing: 1.5,
  },
  instructions: {
    color: SystemColors.text,
    fontSize: 14,
    lineHeight: 20,
  },
  reject: {
    color: SystemColors.danger,
    fontSize: 13,
    lineHeight: 18,
  },
  submitBlock: {
    gap: 8,
  },
  noteInput: {
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 10,
    minHeight: 44,
    paddingHorizontal: Spacing.three,
    paddingVertical: 10,
    color: SystemColors.text,
    backgroundColor: SystemColors.panelElevated,
  },
  submitBtn: {
    backgroundColor: SystemColors.glow,
    borderRadius: 10,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtnDisabled: {
    opacity: 0.5,
  },
  submitBtnText: {
    color: SystemColors.background,
    fontFamily: Fonts.mono,
    fontWeight: '800',
    letterSpacing: 1,
  },
  error: {
    color: SystemColors.danger,
    fontFamily: Fonts.mono,
    fontSize: 12,
  },
  pressed: {
    opacity: 0.85,
  },
});
