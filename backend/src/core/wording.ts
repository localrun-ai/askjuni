import type { Scope } from './types.ts';

// Fixed phrases. The model never decides how reassuring to sound, and nothing here says "safe".

export const CLEAN_RESULT = 'We found no inconsistencies or open questions in what we read.';

export const EXCERPT_NOTE = 'Some documents were long, so we read the parts that match these questions.';

export function scopeLabel(scope: Scope): string {
  return scope === 'notice-only' ? 'From this notice only' : 'From this notice and the linked policies';
}

export const BANNED_REASSURANCE = /\b(safe|harmless|nothing to worry|no risk|trustworthy|fine to accept)\b/i;
