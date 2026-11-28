import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { candidateFromPaste, findNotices } from '../src/detect.ts';
import { SseParser } from '../src/sse.ts';

const page = (html: string) => new JSDOM(`<!doctype html><body>${html}</body>`, { url: 'https://example.com/signup' }).window.document;
const always = () => true;

const BANNER = `
<div id="cookie-banner" role="dialog">
  <p>We use cookies to run the site and, with your consent, to personalise ads. See our <a href="/legal/privacy">Privacy Policy</a> and <a href="/blog">our blog</a>.</p>
  <label for="ads"><input id="ads" type="checkbox" value="secret-should-not-leak"> Personalised advertising</label>
  <button>Accept all</button><button>Reject all</button><button aria-label="Settings"></button>
</div>`;

test('finds a cookie banner with its choices and policy links', () => {
  const [c] = findNotices(page(BANNER), always);
  assert.match(c.text, /We use cookies/);
  assert.ok(c.choices.includes('Accept all') && c.choices.includes('Reject all') && c.choices.includes('Personalised advertising'));
  assert.deepEqual(c.policyLinks, ['https://example.com/legal/privacy']);
});

test('input values never appear in the notice', () => {
  const [c] = findNotices(page(BANNER + '<input id="cookie-x" value="alice@example.com">'), always);
  assert.ok(!c.text.includes('secret-should-not-leak') && !c.text.includes('alice@example.com'));
  assert.ok(!JSON.stringify(c).includes('alice@example.com'));
});

test('hidden containers and unrelated dialogs are ignored', () => {
  assert.equal(findNotices(page(BANNER), () => false).length, 0);
  assert.equal(findNotices(page('<div role="dialog"><p>Subscribe to our newsletter for weekly deals and updates today</p><button>Sign up</button></div>'), always).length, 0);
});

test('a wrapper around the same banner is not reported twice', () => {
  const cands = findNotices(page(`<div id="consent-modal">${BANNER}</div>`), always);
  assert.equal(cands.length, 1);
});

test('pasted wording becomes a candidate', () => {
  const c = candidateFromPaste('  We collect   your photo ID.  ', 'https://x.test');
  assert.equal(c.text, 'We collect your photo ID.');
});

test('SSE parser handles split chunks', () => {
  const p = new SseParser();
  assert.deepEqual(p.push('event: a\ndata: {"x":1}\n'), []);
  assert.deepEqual(p.push('\nevent: b\ndata: {"y":2}\n\nda'), [{ x: 1 }, { y: 2 }]);
  assert.deepEqual(p.push('ta: {"z":3}\n\n'), [{ z: 3 }]);
});

test('a button group inside a banner is not a second prompt (outlier.ai layout)', () => {
  const html = `
  <div class="cookie-consent-banner">
    <p>This website uses cookies and similar technologies to ensure functionality, evaluate website usage, and to serve marketing content. Visit our <a class="link" href="/legal/cookies-policy">Cookie Policy</a> and <a href="/legal/privacy-policy">Privacy Policy</a> for more information.</p>
    <div class="cookie-buttons"><button>Cookie Preferences</button><button>Reject Cookies</button><button>Accept Cookies</button></div>
  </div>`;
  const found = findNotices(page(html), always);
  assert.equal(found.length, 1);
  assert.match(found[0].text, /This website uses cookies/);
  assert.deepEqual(found[0].choices, ['Cookie Preferences', 'Reject Cookies', 'Accept Cookies']);
  assert.equal(found[0].policyLinks.length, 2);
});
