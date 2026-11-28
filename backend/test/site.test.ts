import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ExplainError } from '../src/core/explain.ts';
import { requestFromUrl } from '../src/core/site.ts';

test('a bare site becomes a discovery request', () => {
  const r = requestFromUrl('outlier.ai', 'en');
  assert.equal(r.notice.pageUrl, 'https://outlier.ai/');
  assert.deepEqual(r.notice.policyLinks, []);
});

test('a policy address is read directly', () => {
  const r = requestFromUrl('https://app.dataannotation.tech/da-privacy-policy#top', 'de');
  assert.deepEqual(r.notice.policyLinks, ['https://app.dataannotation.tech/da-privacy-policy']);
  assert.equal(r.language, 'de');
});

test('bad input is refused with a plain message', () => {
  for (const bad of ['', '   ', 'ftp://x.com', 'javascript:alert(1)', 'http://user:pw@x.com', 'localhost', 'http://printer.local/', 'not a url']) {
    assert.throws(() => requestFromUrl(bad, 'en'), (e: ExplainError) => e.code === 'invalid-request', bad);
  }
});

import { buildUserPrompt } from '../src/core/prompt.ts';

test('a site request tells the model there is no consent prompt', () => {
  const doc = { id: 'notice', url: 'n', kind: 'notice' as const, text: 'x', fetchedAt: '' };
  assert.equal(requestFromUrl('example.com', 'en').notice.kind, 'site');
  assert.match(buildUserPrompt('en', [], [doc], 1000, true).prompt, /no consent prompt in this request/);
  assert.match(buildUserPrompt('en', ['Accept'], [doc], 1000, false).prompt, /Choices the page offers: \["Accept"\]/);
});
