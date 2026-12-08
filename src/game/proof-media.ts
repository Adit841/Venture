import { Directory, File, Paths } from 'expo-file-system';

import {
  extensionForProofMedia,
  isUriUnderProofRoot,
  type ProofMediaKind,
  validateProofMediaMeta,
  type ProofValidationError,
} from '@/game/proof-limits';
import type { ProofType } from '@/types/hunter';

/** App-owned root for local proof media (not cache). */
export const PROOF_MEDIA_ROOT_DIR = 'venture-proofs';

export type PersistProofMediaInput = {
  questId: number;
  kind: ProofMediaKind;
  sourceUri: string;
  fileSize?: number | null;
  durationMs?: number | null;
  mimeType?: string | null;
  fileName?: string | null;
  pickerType?: string | null;
};

export type PersistProofMediaSuccess = {
  ok: true;
  uri: string;
  kind: ProofMediaKind;
};

export type PersistProofMediaResult = PersistProofMediaSuccess | ProofValidationError;

function proofsRoot(): Directory {
  return new Directory(Paths.document, PROOF_MEDIA_ROOT_DIR);
}

function questProofDir(questId: number): Directory {
  return new Directory(proofsRoot(), String(questId));
}

function ensureQuestProofDir(questId: number): Directory {
  const root = proofsRoot();
  if (!root.exists) {
    root.create({ intermediates: true, idempotent: true });
  }
  const dir = questProofDir(questId);
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

function uniqueProofFileName(kind: ProofMediaKind, ext: string): string {
  const stamp = Date.now();
  const salt = Math.floor(Math.random() * 1_000_000)
    .toString(36)
    .padStart(4, '0');
  return `${kind}-${stamp}-${salt}.${ext}`;
}

/** True when URI points under our document proofs directory. */
export function isOwnedProofUri(uri: string | null | undefined): boolean {
  if (!uri) return false;
  try {
    return isUriUnderProofRoot(uri, proofsRoot().uri);
  } catch {
    return false;
  }
}

export function proofMediaExists(uri: string | null | undefined): boolean {
  if (!uri) return false;
  const trimmed = uri.trim();
  if (!/^file:\/\//i.test(trimmed) && !trimmed.startsWith('/')) return false;
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}

/**
 * Delete a prior proof file only when:
 * - proof type is photo/video (notes are text — never delete)
 * - URI is inside Venture's owned proof directory
 *
 * Missing / inaccessible / external URIs are ignored (no throw).
 */
export async function deleteOwnedProofMedia(
  uri: string | null | undefined,
  proofType?: ProofType | null
): Promise<void> {
  if (proofType === 'note' || proofType === 'none') {
    return;
  }
  if (!uri || !isOwnedProofUri(uri)) return;
  try {
    const file = new File(uri);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Missing or unreadable — leave DB/UI to show a graceful missing-media state.
  }
}

/**
 * Copy picker/camera media into a persistent document-directory path.
 * Does not write to SQLite — caller stores the returned URI.
 */
export async function persistProofMedia(
  input: PersistProofMediaInput
): Promise<PersistProofMediaResult> {
  const sourceUri = input.sourceUri.trim();
  if (!sourceUri) {
    return {
      ok: false,
      code: 'empty',
      message: 'Choose a photo or video before submitting proof.',
    };
  }

  let source: File;
  try {
    source = new File(sourceUri);
  } catch {
    return {
      ok: false,
      code: 'missing_file',
      message: 'That file could not be opened. Try choosing it again.',
    };
  }

  if (!source.exists) {
    return {
      ok: false,
      code: 'missing_file',
      message: 'That file could not be found. Try choosing it again.',
    };
  }

  const measuredSize = input.fileSize != null && input.fileSize > 0 ? input.fileSize : source.size;
  const validated = validateProofMediaMeta({
    kind: input.kind,
    fileSize: measuredSize,
    durationMs: input.durationMs,
    mimeType: input.mimeType ?? (source.type || null),
    pickerType: input.pickerType,
  });
  if (!validated.ok) {
    return validated;
  }

  const ext = extensionForProofMedia({
    kind: input.kind,
    fileName: input.fileName,
    mimeType: validated.mimeType,
    uri: sourceUri,
  });

  let dest: File | null = null;
  try {
    const dir = ensureQuestProofDir(input.questId);
    dest = new File(dir, uniqueProofFileName(input.kind, ext));
    // Unique name — never overwrite another submission's file.
    await source.copy(dest);
    if (!dest.exists) {
      return {
        ok: false,
        code: 'missing_file',
        message: 'Could not save your proof on this device. Please try again.',
      };
    }
    return { ok: true, uri: dest.uri, kind: input.kind };
  } catch {
    // Best-effort cleanup if copy partially created a dest file.
    if (dest) {
      try {
        if (dest.exists) dest.delete();
      } catch {
        // ignore
      }
    }
    return {
      ok: false,
      code: 'missing_file',
      message: 'Could not save your proof on this device. Please try again.',
    };
  }
}
