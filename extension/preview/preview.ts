// Design preview: renders every overlay state with sample data. Built to dist-preview, never shipped.
import { Overlay } from '../src/overlay.ts';
import { installFont } from '../src/font.ts';

installFont();
import type { Explanation } from '../../backend/src/core/types.ts';

const params = new URLSearchParams(location.search);
const state = params.get('state') ?? 'result';
const lang = params.get('lang') ?? 'en';
const noop = { onPick() {}, onPaste() {}, onClose() {} };
const o = new Overlay(noop, { open: true, language: lang });
const cand = { id: 'n0', label: 'We use cookies and similar tools to run the site.', text: 'x', choices: ['Cookie Preferences', 'Reject Cookies', 'Accept Cookies'], policyLinks: ['https://example.com/privacy', 'https://example.com/cookies'] };

const result: Explanation = {
  summary: 'This site takes your name, email and photos, and keeps your ID check for up to two years. It shares some of it with a company called Persona.',
  findings: [
    { question: 'collected', status: 'stated', answer: 'They take your name, email, a photo of your ID and a selfie.', citations: [{ documentId: 'p', quote: 'we collect your name, email address, government ID and a selfie' }] },
    { question: 'use', status: 'stated', answer: 'They use it to check who you are and to pay you for work.', citations: [{ documentId: 'p', quote: 'to verify your identity and to pay you' }] },
    { question: 'shared', status: 'unclear', answer: 'They share it with Persona and other companies that help them. They do not list all of them.', citations: [] },
    { question: 'retention', status: 'stated', answer: 'They keep your ID check for up to two years, or longer if the law says so.', citations: [{ documentId: 'p', quote: 'Your Verification Data will be retained for up to two years... as required by law' }] },
    { question: 'choices', status: 'not-addressed', answer: '', citations: [] },
  ],
  openQuestions: ['They do not say: what you can choose.', 'We did not find this in the parts we read: who else gets it.'],
  sources: [{ id: 'notice', url: 'https://www.example.com/', kind: 'notice' }, { id: 'p1', url: 'https://example.com/legal/privacy-policy', kind: 'policy', excerpted: true }, { id: 'p2', url: 'https://example.com/legal/cookies-policy', kind: 'policy' }],
  unreadLinks: [],
  scope: 'notice-and-policies',
  language: 'en',
  score: { rules: '0.1', value: 7.5, band: 'fairly-good', points: { collected: 2, use: 2, shared: null, retention: 2, choices: 0 }, checked: 4, coverage: 'full' },
};
// ?score=capped shows the cap, ?score=none the "could not check enough" state.
if (params.get('score') === 'capped') result.score = { rules: '0.1', value: 4, band: 'not-great', points: { collected: 2, use: 0, shared: 0, retention: 2, choices: 1 }, checked: 5, coverage: 'full', cap: { value: 4, reason: 'ads-without-choice' } };
if (params.get('score') === 'none') result.score = { rules: '0.1', value: null, band: null, points: { collected: 2, use: null, shared: null, retention: null, choices: 1 }, checked: 2, coverage: 'low' };

if (state === 'loading') { o.showSending(cand); }
else if (state === 'picker') { o.showPicker([cand, { ...cand, label: 'Sign up for our newsletter to get weekly tips and offers sent to your inbox.' }]); }
else if (state === 'paste') { o.showPaste(); }
else if (state === 'error') { o.showError(); }
else { o.showSending(cand); o.update({ type: 'completed', explanation: result }, lang); }
