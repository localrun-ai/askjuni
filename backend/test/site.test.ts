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
