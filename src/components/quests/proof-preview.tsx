import { useVideoPlayer, VideoView } from 'expo-video';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import { proofMediaExists } from '@/game/proof-media';
import type { ProofType } from '@/types/hunter';

type ProofPreviewProps = {
  proofType: ProofType;
  proofUri: string | null;
  /** Compact preview for admin list cards. */
  compact?: boolean;
  /**
   * When true, skip filesystem existence checks (draft picker/cache URIs).
   * Persisted Admin/review previews should leave this false.
   */
  skipExistsCheck?: boolean;
};

function MissingProof({ label }: { label: string }) {
  return (
    <View style={styles.missingBox}>
      <Text style={styles.missingLabel}>{label}</Text>
      <Text style={styles.missingHint}>
        The file is missing on this device. You can still approve or reject.
      </Text>
    </View>
  );
}

class VideoErrorBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Swallow — Admin must stay usable when video playback is unsupported.
  }

  render(): ReactNode {
    if (this.state.failed) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

function VideoPreviewInner({ uri, compact }: { uri: string; compact?: boolean }) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = true;
  });

  return (
    <VideoView
      player={player}
      style={[styles.media, compact && styles.mediaCompact]}
      contentFit="contain"
      nativeControls
    />
  );
}

function VideoPreview({ uri, compact }: { uri: string; compact?: boolean }) {
  return (
    <VideoErrorBoundary key={uri} fallback={<MissingProof label="VIDEO UNAVAILABLE" />}>
      <VideoPreviewInner uri={uri} compact={compact} />
    </VideoErrorBoundary>
  );
}

/**
 * Displays note text, photo, or video proof for hunter preview / parent review.
 * Missing media does not crash — shows a clear placeholder.
 * Notes are never treated as filesystem paths.
 */
export function ProofPreview({
  proofType,
  proofUri,
  compact,
  skipExistsCheck,
}: ProofPreviewProps) {
  if (proofType === 'note') {
    const note = proofUri?.trim() ?? '';
    if (!note) {
      return <MissingProof label="NOTE MISSING" />;
    }
    return (
      <View style={[styles.noteBox, compact && styles.noteBoxCompact]}>
        <Text style={styles.previewLabel}>NOTE</Text>
        <Text style={styles.noteText}>{note}</Text>
      </View>
    );
  }

  if (proofType === 'photo') {
    if (!proofUri || (!skipExistsCheck && !proofMediaExists(proofUri))) {
      return <MissingProof label="PHOTO MISSING" />;
    }
    return (
      <View style={styles.mediaWrap}>
        <Text style={styles.previewLabel}>PHOTO</Text>
        <Image
          source={{ uri: proofUri }}
          style={[styles.media, compact && styles.mediaCompact]}
          resizeMode="cover"
        />
      </View>
    );
  }

  if (proofType === 'video') {
    if (!proofUri || (!skipExistsCheck && !proofMediaExists(proofUri))) {
      return <MissingProof label="VIDEO MISSING" />;
    }
    return (
      <View style={styles.mediaWrap}>
        <Text style={styles.previewLabel}>VIDEO</Text>
        <VideoPreview uri={proofUri} compact={compact} />
      </View>
    );
  }

  return null;
}

const styles = StyleSheet.create({
  previewLabel: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 10,
    letterSpacing: 1.5,
    marginBottom: 6,
  },
  noteBox: {
    backgroundColor: SystemColors.panelElevated,
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 10,
    padding: Spacing.three,
    gap: 6,
  },
  noteBoxCompact: {
    padding: Spacing.two,
  },
  noteText: {
    color: SystemColors.text,
    fontSize: 14,
    lineHeight: 20,
  },
  mediaWrap: {
    gap: 2,
  },
  media: {
    width: '100%',
    height: 220,
    borderRadius: 12,
    backgroundColor: SystemColors.panelElevated,
    borderWidth: 1,
    borderColor: SystemColors.border,
  },
  mediaCompact: {
    height: 160,
  },
  missingBox: {
    backgroundColor: SystemColors.panelElevated,
    borderWidth: 1,
    borderColor: SystemColors.danger,
    borderRadius: 10,
    padding: Spacing.three,
    gap: 6,
  },
  missingLabel: {
    color: SystemColors.danger,
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
  },
  missingHint: {
    color: SystemColors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
});
