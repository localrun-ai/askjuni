import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeEntities, extractLinks, htmlToText } from '../src/adapters/http-fetcher.ts';
import { pickPolicyLinks } from '../src/core/discover.ts';
import { selectPassages } from '../src/core/passages.ts';

test('long documents keep the passages that answer each question, wherever they sit', () => {
  const filler = 'This paragraph talks about our company history and office locations. '.repeat(40);
  const doc = `Intro text. ${filler}\n${filler}\n${filler}\nWe retain your selfie for 30 days and then delete it.\n${filler}\n${filler}\nYou may opt out by emailing us.\n${filler}`;
  const picked = selectPassages(doc, 6000).map((p) => p.text).join(' ');
  assert.match(picked, /retain your selfie for 30 days/);
  assert.match(picked, /opt out/);
  assert.ok(picked.length <= 7000);
});

test('short documents pass through whole', () => {
  assert.equal(selectPassages('short text', 1000)[0].text, 'short text');
});

test('HTML becomes readable text with entities decoded', () => {
  assert.equal(decodeEntities('&ldquo;Hi&rdquo; &amp; &#8217;ok&#x27;'), '"Hi" & ’ok\'');
  assert.equal(htmlToText('<head><title>x</title></head><p>Hello&nbsp;<b>world</b></p><script>bad()</script><p>Next</p>'), 'Hello world\nNext');
});

test('links are extracted and policy links are picked, same site only, privacy first', () => {
  const html = '<a href="/terms">Terms of Use</a><a href="https://other.test/privacy">Privacy</a><a href="/legal/privacy-policy">Privacy Policy</a><a href="/blog">Blog</a><a href="/cookies#top">Cookie settings</a>';
  const links = extractLinks(html);
  assert.equal(links.length, 5);
  assert.deepEqual(pickPolicyLinks('https://www.example.com/', links, 3), [
    'https://www.example.com/legal/privacy-policy',
    'https://www.example.com/cookies',
    'https://www.example.com/terms',
  ]);
});

import { citationHolds } from '../src/core/citations.ts';
import type { SourceDocument } from '../src/core/types.ts';

const doc = (text: string) => new Map<string, SourceDocument>([['d', { id: 'd', url: 'u', kind: 'policy', text, fetchedAt: '' }]]);

test('quotes shortened with an ellipsis hold when each piece appears in order', () => {
  const d = doc('We collect Identifiers, including your real name and email. We may receive information about you from ad networks and analytics providers.');
  assert.ok(citationHolds({ documentId: 'd', quote: 'Identifiers , including your real name...' }, d));
  assert.ok(citationHolds({ documentId: 'd', quote: 'Identifiers, including your real name ... information about you from ad networks' }, d));
  assert.ok(!citationHolds({ documentId: 'd', quote: 'information about you from ad networks ... Identifiers, including your real name' }, d));
  assert.ok(!citationHolds({ documentId: 'd', quote: 'We never sell anything to anyone at all' }, d));
  assert.ok(!citationHolds({ documentId: 'd', quote: '...' }, d));
  assert.ok(!citationHolds({ documentId: 'x', quote: 'Identifiers, including your real name' }, d));
});

test('inline tags do not add spaces before punctuation', () => {
  assert.equal(htmlToText('<p><b>Identifiers</b>, including <a href="/x">your name</a>.</p>'), 'Identifiers, including your name.');
});

test('homepages, tracking links and unrelated legal words are not picked', () => {
  const links = [
    { url: '/', text: 'Privacy and security home' },
    { url: '/newsletters?utm_source=homepage&utm_medium=onsite&utm_campaign=very-long-campaign-name', text: 'Terms of our newsletter' },
    { url: '/security', text: 'Security' },
    { url: '/legal/privacy-notice', text: 'Privacy notice' },
  ];
  assert.deepEqual(pickPolicyLinks('https://toloka.ai/', links, 3), ['https://toloka.ai/legal/privacy-notice']);
});
