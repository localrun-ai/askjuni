// The languages AskJuni answers in. The website and the extension import this list too, so all three agree.
// Order: English first, then the others as shown in the language switcher.

export const LANGUAGES = ['en', 'zh', 'es', 'de', 'fr', 'ja', 'hi', 'pt'] as const;
export type Language = (typeof LANGUAGES)[number];

/** How the model is told which language to write in, with the same form of address as the fixed text uses. */
export const LANGUAGE_NAME: Record<Language, string> = {
  en: 'English',
  zh: 'Simplified Chinese',
  es: 'Spanish, speaking to the reader as "tú"',
  de: 'German, speaking to the reader as "du"',
  fr: 'French, speaking to the reader as "vous"',
  ja: 'Japanese, in the polite です/ます form',
  hi: 'Hindi, speaking to the reader as "आप"',
  pt: 'Brazilian Portuguese, speaking to the reader as "você"',
};

/** Each language's own name, for the language switcher. */
export const NATIVE_NAME: Record<Language, string> = {
  en: 'English',
  zh: '中文',
  es: 'Español',
  de: 'Deutsch',
  fr: 'Français',
  ja: '日本語',
  hi: 'हिन्दी',
  pt: 'Português',
};

/** Turns a browser or request language ("pt-BR", "zh-Hans-CN", "DE") into a supported one, or English. */
export function resolveLanguage(input: unknown): Language {
  const base = String(input ?? '')
    .trim()
    .toLowerCase()
    .split(/[-_]/)[0];
  return (LANGUAGES as readonly string[]).includes(base) ? (base as Language) : 'en';
}

/**
 * Picks the best supported language from an Accept-Language header, in the visitor's order of preference.
 * Returns English when none is supported.
 */
export function languageFromAcceptHeader(header: string | undefined): Language {
  const ranked = String(header ?? '')
    .split(',')
    .map((part, i) => {
      const [tag, ...params] = part.trim().split(';');
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
      return { tag, q: q ? Number(q.slice(2)) || 0 : 1, i };
    })
    .filter((x) => x.tag && x.q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i);
  for (const { tag } of ranked) {
    const base = tag.toLowerCase().split(/[-_]/)[0];
    if ((LANGUAGES as readonly string[]).includes(base)) return base as Language;
  }
  return 'en';
}
