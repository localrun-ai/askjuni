import type { Scope } from './types.ts';

// Fixed phrases. The model never decides how reassuring to sound, and nothing here says "safe".

export const CLEAN_RESULT = 'We did not find anything odd, anything that contradicts itself, or any question left unanswered in what we read.';

/** Plain names for the five questions, used in sentences the code writes itself. */
export const QUESTION_PLAIN: Record<string, string> = {
  collected: 'what they take',
  use: 'what they do with it',
  shared: 'who else gets it',
  retention: 'how long they keep it',
  choices: 'what you can choose',
};

export const EXCERPT_NOTE = 'Some pages were long, so we read the parts that matter most.';

export function scopeLabel(scope: Scope): string {
  return scope === 'notice-only' ? 'From this notice only' : 'From this notice and the linked policies';
}

export const BANNED_REASSURANCE = /\b(safe|harmless|nothing to worry|no risk|trustworthy|fine to accept)\b/i;
