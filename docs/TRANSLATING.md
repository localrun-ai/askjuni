# Languages and translations

AskJuni answers in eight languages: English, Simplified Chinese, Spanish, German, French, Japanese, Hindi and Portuguese. Any other browser language gets English, so a page is never half translated.

## Where the words live

| What | File |
| --- | --- |
| The list of languages, and how the model is told to write | `backend/src/core/languages.ts` |
| Sentences the backend writes itself (the clean result, "not found in the parts we read", ...) and the reassuring words that are not allowed | `backend/src/core/wording.ts` |
| The overlay, used by the extension and the website, and the extension's store description | `extension/src/copy.ts` |
| The website page | `web/src/strings.json` |

Each language has its own page on the website (`/de/`, `/ja/`, ...). The home page `/` comes in the browser's language when it is one of the eight. The explanation itself is written by the model in the page's language. Quotes stay in the language of the document they come from, because they are checked word for word.

## Status

English is the original. The other languages are drafts written with machine help and are **not yet checked by a native speaker**. Please check, in this order:

1. The trust sentences: `cleanResult`, `notFoundInParts` and the other "not found" lines in `wording.ts`, and `never` in `strings.json`. They must never sound like "this site is safe" or like advice to accept.
2. The reassuring words in `wording.ts` (`reassurance`). A summary that uses one is replaced by a neutral sentence, so the list should catch every common way of saying "safe", "harmless", "nothing to worry about" or "you can accept".
3. Everything else, for plain words a 12 year old understands.

Form of address, kept the same in the fixed text and in what the model is told: German "du", Spanish "tú", French "vous", Brazilian Portuguese "você", Hindi "आप", Japanese polite です/ます.

## Adding a language

1. Add it to `LANGUAGES`, `LANGUAGE_NAME` and `NATIVE_NAME` in `languages.ts`.
2. Add its sentences to `WORDS` (`wording.ts`), `COPIES` (`copy.ts`) and `strings.json`, and its Chrome locale folder name to `CHROME_LOCALES` in `extension/build.mjs`.
3. Run the tests and the website build. They fail when a language misses a sentence, when a fixed sentence sounds reassuring, or when the store description is too long.
4. Check a few real sites in the new language (see `docs/TESTING.md`): the model must write in it, and the quotes must still be found.
