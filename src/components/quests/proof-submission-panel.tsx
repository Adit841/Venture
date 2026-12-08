import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { ProofPreview } from '@/components/quests/proof-preview';
import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import { validateProofNote } from '@/game/proof-limits';
import { deleteOwnedProofMedia, persistProofMedia } from '@/game/proof-media';
import type { ProofType } from '@/types/hunter';

type DraftMedia = {
  kind: 'photo' | 'video';
  uri: string;
  fileSize?: number | null;
  durationMs?: number | null;
  mimeType?: string | null;
  fileName?: string | null;
  pickerType?: string | null;
};

type ProofSubmissionPanelProps = {
  questId: number;
  proofType: Exclude<ProofType, 'none'>;
  disabled?: boolean;
  onCancel: () => void;
  onSubmit: (proofSubmission: string) => Promise<unknown>;
};

function friendlyPermissionMessage(kind: 'camera' | 'library'): string {
  return kind === 'camera'
    ? 'Camera access is needed to capture proof. You can enable it in Settings.'
    : 'Photo library access is needed to choose proof. You can enable it in Settings.';
}

export function ProofSubmissionPanel({
  questId,
  proofType,
  disabled,
  onCancel,
  onSubmit,
}: ProofSubmissionPanelProps) {
  const [note, setNote] = useState('');
  const [draft, setDraft] = useState<DraftMedia | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const clearDraft = () => {
    setDraft(null);
    setNote('');
    setError(null);
  };

  const pickFromLibrary = async () => {
    setError(null);
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setError(friendlyPermissionMessage('library'));
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: proofType === 'video' ? ['videos'] : ['images'],
      allowsEditing: proofType === 'photo',
      quality: 0.85,
      videoMaxDuration: 60,
    });

    if (result.canceled || !result.assets[0]) {
      return;
    }

    const asset = result.assets[0];
    setDraft({
      kind: proofType === 'video' ? 'video' : 'photo',
      uri: asset.uri,
      fileSize: asset.fileSize,
      durationMs: asset.duration,
      mimeType: asset.mimeType,
      fileName: asset.fileName,
      pickerType: asset.type,
    });
  };

  const captureWithCamera = async () => {
    setError(null);
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      setError(friendlyPermissionMessage('camera'));
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: proofType === 'video' ? ['videos'] : ['images'],
      allowsEditing: proofType === 'photo',
      quality: 0.85,
      videoMaxDuration: 60,
    });

    if (result.canceled || !result.assets[0]) {
      return;
    }

    const asset = result.assets[0];
    setDraft({
      kind: proofType === 'video' ? 'video' : 'photo',
      uri: asset.uri,
      fileSize: asset.fileSize,
      durationMs: asset.duration,
      mimeType: asset.mimeType,
      fileName: asset.fileName,
      pickerType: asset.type,
    });
  };

  const handleSubmit = async () => {
    if (busy || disabled) return;
    setError(null);
    setBusy(true);

    /** Set only after a successful media copy into the owned proof directory. */
    let persistedOwnedUri: string | null = null;

    try {
      let proofSubmission = '';

      if (proofType === 'note') {
        const validated = validateProofNote(note);
        if (!validated.ok) {
          setError(validated.message);
          return;
        }
        proofSubmission = validated.text;
      } else {
        if (!draft) {
          setError(
            proofType === 'photo'
              ? 'Choose or take a photo before submitting.'
              : 'Choose or record a video before submitting.'
          );
          return;
        }

        const persisted = await persistProofMedia({
          questId,
          kind: draft.kind,
          sourceUri: draft.uri,
          fileSize: draft.fileSize,
          durationMs: draft.durationMs,
          mimeType: draft.mimeType,
          fileName: draft.fileName,
          pickerType: draft.pickerType,
        });

        if (!persisted.ok) {
          setError(persisted.message);
          return;
        }
        persistedOwnedUri = persisted.uri;
        proofSubmission = persisted.uri;
      }

      const result = await onSubmit(proofSubmission);
      const failed =
        result != null &&
        typeof result === 'object' &&
        'ok' in result &&
        (result as { ok: boolean }).ok === false;

      if (failed) {
        // Engine did not claim the quest — remove the copy we just wrote.
        if (persistedOwnedUri) {
          await deleteOwnedProofMedia(persistedOwnedUri, proofType);
        }
        const message =
          'message' in (result as object)
            ? String((result as { message?: string }).message ?? '')
            : '';
        setError(message || 'Could not submit proof. Please try again.');
        return;
      }

      setSuccess(true);
    } catch {
      if (persistedOwnedUri) {
        await deleteOwnedProofMedia(persistedOwnedUri, proofType);
      }
      setError('Something went wrong while submitting. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  if (success) {
    return (
      <View style={styles.panel}>
        <Text style={styles.successTitle}>PROOF SUBMITTED</Text>
        <Text style={styles.successBody}>
          Waiting for parent approval. No XP or Gold yet.
        </Text>
      </View>
    );
  }

  const canSubmit =
    !busy &&
    !disabled &&
    (proofType === 'note' ? note.trim().length > 0 : draft != null);

  return (
    <View style={styles.panel}>
      <Text style={styles.title}>SUBMIT PROOF</Text>
      <Text style={styles.hint}>
        {proofType === 'photo' && 'Add a clear photo of your completed quest.'}
        {proofType === 'video' && 'Add a short video (under 60 seconds).'}
        {proofType === 'note' && 'Write a short note explaining what you finished.'}
      </Text>

      {proofType === 'note' ? (
        <TextInput
          value={note}
          onChangeText={setNote}
          multiline
          maxLength={2000}
          placeholder="What did you complete?"
          placeholderTextColor={SystemColors.textMuted}
          style={styles.noteInput}
          editable={!busy && !disabled}
        />
      ) : (
        <>
          <View style={styles.row}>
            <Pressable
              disabled={busy || disabled}
              onPress={() => {
                void pickFromLibrary();
              }}
              style={({ pressed }) => [
                styles.secondaryBtn,
                (busy || disabled) && styles.btnDisabled,
                pressed && !(busy || disabled) && styles.pressed,
              ]}>
              <Text style={styles.secondaryBtnText}>
                {proofType === 'photo' ? 'CHOOSE PHOTO' : 'CHOOSE VIDEO'}
              </Text>
            </Pressable>
            <Pressable
              disabled={busy || disabled}
              onPress={() => {
                void captureWithCamera();
              }}
              style={({ pressed }) => [
                styles.secondaryBtn,
                (busy || disabled) && styles.btnDisabled,
                pressed && !(busy || disabled) && styles.pressed,
              ]}>
              <Text style={styles.secondaryBtnText}>
                {proofType === 'photo' ? 'TAKE PHOTO' : 'RECORD VIDEO'}
              </Text>
            </Pressable>
          </View>

          {draft ? (
            <View style={styles.previewBlock}>
              <ProofPreview
                proofType={proofType}
                proofUri={draft.uri}
                compact
                skipExistsCheck
              />
              <Pressable
                disabled={busy}
                onPress={clearDraft}
                style={({ pressed }) => [styles.replaceBtn, pressed && styles.pressed]}>
                <Text style={styles.replaceBtnText}>REPLACE</Text>
              </Pressable>
            </View>
          ) : (
            <Text style={styles.emptyPreview}>No proof selected yet.</Text>
          )}
        </>
      )}

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <View style={styles.row}>
        <Pressable
          disabled={busy}
          onPress={onCancel}
          style={({ pressed }) => [
            styles.cancelBtn,
            busy && styles.btnDisabled,
            pressed && !busy && styles.pressed,
          ]}>
          <Text style={styles.cancelBtnText}>CANCEL</Text>
        </Pressable>
        <Pressable
          disabled={!canSubmit}
          onPress={() => {
            void handleSubmit();
          }}
          style={({ pressed }) => [
            styles.submitBtn,
            !canSubmit && styles.btnDisabled,
            pressed && canSubmit && styles.pressed,
          ]}>
          {busy ? (
            <ActivityIndicator color={SystemColors.background} />
          ) : (
            <Text style={styles.submitBtnText}>SUBMIT PROOF</Text>
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    marginTop: Spacing.two,
    backgroundColor: SystemColors.panelElevated,
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 12,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  title: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  hint: {
    color: SystemColors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  noteInput: {
    minHeight: 110,
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 10,
    padding: Spacing.three,
    color: SystemColors.text,
    fontSize: 14,
    lineHeight: 20,
    textAlignVertical: 'top',
    backgroundColor: SystemColors.panel,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderColor: SystemColors.glow,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  secondaryBtnText: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
    textAlign: 'center',
  },
  previewBlock: {
    gap: Spacing.two,
  },
  emptyPreview: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 11,
  },
  replaceBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: SystemColors.border,
  },
  replaceBtnText: {
    color: SystemColors.textSecondary,
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
  },
  cancelBtn: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    color: SystemColors.textSecondary,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
  },
  submitBtn: {
    flex: 1.2,
    minHeight: 48,
    backgroundColor: SystemColors.glow,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtnText: {
    color: SystemColors.background,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
  },
  btnDisabled: {
    opacity: 0.45,
  },
  error: {
    color: SystemColors.danger,
    fontFamily: Fonts.mono,
    fontSize: 12,
    lineHeight: 16,
  },
  successTitle: {
    color: SystemColors.gold,
    fontFamily: Fonts.mono,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 1,
  },
  successBody: {
    color: SystemColors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  pressed: {
    opacity: 0.85,
  },
});
