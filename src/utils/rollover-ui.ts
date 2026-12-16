/**
 * Human-readable copy for rollover freeze / resolve UI.
 * Maps engine result codes — do not surface raw codes to parents.
 */

export function rolloverFreezeTitle(
  reason: 'clock_rollback' | 'gap_hold' | null | undefined
): string {
  if (reason === 'clock_rollback') return 'CHECK YOUR DEVICE DATE';
  if (reason === 'gap_hold') return 'MISSED DAYS NEED A PARENT';
  return 'SYSTEM PAUSED';
}

export function rolloverFreezeBody(
  reason: 'clock_rollback' | 'gap_hold' | null | undefined,
  message: string | null | undefined
): string {
  if (message && message.trim()) return message.trim();
  if (reason === 'clock_rollback') {
    return 'Venture is frozen until the calendar matches your last session. Open Admin to recover after fixing the date.';
  }
  if (reason === 'gap_hold') {
    return 'Several days were skipped. Daily quests, bosses, and specials stay locked until a parent reviews them in Admin.';
  }
  return 'Play is paused.';
}

export function rolloverActionErrorMessage(
  code: string | undefined,
  fallbackMessage?: string
): string {
  switch (code) {
    case 'pin_required':
      return 'Enter your Admin PIN to continue.';
    case 'confirm_required':
      return 'Confirm the device date and days affected before continuing.';
    case 'no_hold':
      return 'There is no date gap waiting for review.';
    case 'date_not_plausible':
      return 'The device date is still too far ahead of the last session. Fix the clock, then try “Date was wrong” again.';
    case 'not_rollback':
      return 'Rollback recovery is only available when the device date is earlier than the last session.';
    case 'invalid_decision':
      return 'That review option is not available.';
    case 'hunter_not_found':
      return 'Hunter data is missing. Restart the app and try again.';
    default:
      if (fallbackMessage && fallbackMessage.trim()) return fallbackMessage.trim();
      return 'Something went wrong. Check the device date and try again.';
  }
}
