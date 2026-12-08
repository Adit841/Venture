/**
 * Proof submission limits for Venture (local-first MVP).
 *
 * Documented policy:
 * - Photo: max 10 MB; image MIME / picker image type only
 * - Video: max 50 MB and max 60 seconds duration
 * - Note: 1–2000 characters after trim (stored as text in SQLite, not a file)
 */

export const PROOF_LIMITS = {
  photoMaxBytes: 10 * 1024 * 1024,
  videoMaxBytes: 50 * 1024 * 1024,
  videoMaxDurationMs: 60_000,
  noteMaxChars: 2000,
  noteMinChars: 1,
} as const;

export type ProofMediaKind = 'photo' | 'video';

export type ProofValidationErrorCode =
  | 'empty'
  | 'too_large'
  | 'too_long_duration'
  | 'invalid_type'
  | 'note_too_long'
  | 'missing_file';

export type ProofValidationError = {
  ok: false;
  code: ProofValidationErrorCode;
  /** Kid-friendly message for UI. */
  message: string;
};

export type ProofNoteOk = { ok: true; kind: 'note'; text: string };
export type ProofMediaMetaOk = {
  ok: true;
  kind: ProofMediaKind;
  fileSize: number;
  durationMs: number | null;
  mimeType: string | null;
};

export function validateProofNote(raw: string): ProofNoteOk | ProofValidationError {
  const text = raw.trim();
  if (text.length < PROOF_LIMITS.noteMinChars) {
    return {
      ok: false,
      code: 'empty',
      message: 'Write a short note before submitting proof.',
    };
  }
  if (text.length > PROOF_LIMITS.noteMaxChars) {
    return {
      ok: false,
      code: 'note_too_long',
      message: `Keep your note under ${PROOF_LIMITS.noteMaxChars} characters.`,
    };
  }
  return { ok: true, kind: 'note', text };
}

export function validateProofMediaMeta(input: {
  kind: ProofMediaKind;
  fileSize: number | null | undefined;
  durationMs?: number | null;
  mimeType?: string | null;
  pickerType?: string | null;
}): ProofMediaMetaOk | ProofValidationError {
  const size = input.fileSize ?? 0;
  if (size <= 0) {
    return {
      ok: false,
      code: 'missing_file',
      message: 'That file could not be read. Try choosing it again.',
    };
  }

  if (input.kind === 'photo') {
    const looksLikeImage =
      (input.mimeType?.startsWith('image/') ?? false) ||
      input.pickerType === 'image' ||
      input.pickerType === 'photo';
    if (input.mimeType && !input.mimeType.startsWith('image/') && !looksLikeImage) {
      return {
        ok: false,
        code: 'invalid_type',
        message: 'Please choose a photo for this quest.',
      };
    }
    if (size > PROOF_LIMITS.photoMaxBytes) {
      return {
        ok: false,
        code: 'too_large',
        message: 'That photo is too large. Choose one under 10 MB.',
      };
    }
    return {
      ok: true,
      kind: 'photo',
      fileSize: size,
      durationMs: null,
      mimeType: input.mimeType ?? null,
    };
  }

  const looksLikeVideo =
    (input.mimeType?.startsWith('video/') ?? false) || input.pickerType === 'video';
  if (input.mimeType && !input.mimeType.startsWith('video/') && !looksLikeVideo) {
    return {
      ok: false,
      code: 'invalid_type',
      message: 'Please choose a video for this quest.',
    };
  }
  if (size > PROOF_LIMITS.videoMaxBytes) {
    return {
      ok: false,
      code: 'too_large',
      message: 'That video is too large. Choose one under 50 MB.',
    };
  }
  const durationMs = input.durationMs ?? null;
  if (durationMs != null && durationMs > PROOF_LIMITS.videoMaxDurationMs) {
    return {
      ok: false,
      code: 'too_long_duration',
      message: 'Keep your video under 60 seconds.',
    };
  }
  return {
    ok: true,
    kind: 'video',
    fileSize: size,
    durationMs,
    mimeType: input.mimeType ?? null,
  };
}

export function extensionForProofMedia(input: {
  kind: ProofMediaKind;
  fileName?: string | null;
  mimeType?: string | null;
  uri?: string | null;
}): string {
  const fromName = input.fileName?.match(/\.([a-zA-Z0-9]+)$/)?.[1];
  if (fromName) return fromName.toLowerCase();

  const fromUri = input.uri?.match(/\.([a-zA-Z0-9]+)(?:\?|$)/)?.[1];
  if (fromUri) return fromUri.toLowerCase();

  if (input.mimeType === 'image/png') return 'png';
  if (input.mimeType === 'image/webp') return 'webp';
  if (input.mimeType === 'image/heic') return 'heic';
  if (input.mimeType === 'video/quicktime') return 'mov';
  if (input.mimeType === 'video/webm') return 'webm';

  return input.kind === 'video' ? 'mp4' : 'jpg';
}

function looksLikeFileUri(uri: string): boolean {
  return /^file:\/\//i.test(uri) || uri.startsWith('/');
}

/**
 * Pure ownership check (no native FileSystem).
 * Rejects note text, http URLs, path traversal, and anything outside root.
 */
export function isUriUnderProofRoot(uri: string, rootUri: string): boolean {
  const candidate = uri.trim();
  const root = rootUri.trim();
  if (!candidate || !root) return false;
  if (!looksLikeFileUri(candidate)) return false;
  // Block traversal / escape attempts in the raw URI.
  if (candidate.includes('..')) return false;

  let normalizedCandidate: string;
  let normalizedRoot: string;
  try {
    normalizedCandidate = decodeURI(candidate);
    normalizedRoot = decodeURI(root).replace(/\/?$/, '/');
  } catch {
    return false;
  }

  if (normalizedCandidate.includes('..')) return false;
  if (!normalizedCandidate.startsWith(normalizedRoot)) return false;
  // Must be a file under the root, not the root directory itself.
  return normalizedCandidate.length > normalizedRoot.length;
}
