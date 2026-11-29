# Contributing to AskJuni

Thank you for helping. A few plain rules keep the project honest and easy to trust.

## What matters most

- **Never say a site is safe.** A result may say what the pages say, what is unclear, and what is left out. It may not reassure or advise accepting or declining.
- **Every claim needs a quote** that appears in the page it names. Quotes that cannot be found are dropped, never shown.
- **Write for a 12 year old.** Short sentences, everyday words. The words people see live in `extension/src/copy.ts`.
- **A score shows its working.** Points come from fixed rules in `backend/src/core/score.ts`, never from the model's opinion, and the rules are shown under every score. Change the rules there, in the wording in `extension/src/copy.ts` (all eight languages), and bump the rules version together.
- **Collect as little as possible.** The extension sends only the notice text, the button names and the policy links. Never form values, account details or the rest of the page.

## Before you send a change

```
cd backend && npm install && npm run typecheck && npm test
cd ../extension && npm install && npm run typecheck && npm test && npm run build
cd ../web && npm install && npm run typecheck && npm run build
```

The storage tests need a Postgres database named `askjuni_test` (or set `ASKJUNI_TEST_DATABASE_URL`). Without one they are skipped on your machine. CI runs all of these on every pull request with a real database, where a missing database counts as a failure.

If you change how explanations are made, add a case to `docs/TESTING.md` with the real site you tried and what went wrong or right. Fixes tied to real pages are easier to review than general ones.

## Licence

AskJuni is under the GNU Affero General Public License v3.0. By sending a change you agree that it is released under the same licence. You keep the copyright on what you wrote.

## Name

The code is open. The name "AskJuni" and its logo are not part of the licence. You can fork and run your own version, but please give it a different name.

## Reporting a security problem

See `SECURITY.md`. Please do not use a public issue for that.
