import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HttpPolicyFetcher, privateAddress } from '../src/adapters/http-fetcher.ts';
import { clientAddress } from '../src/transports/rest.ts';

test('private, loopback, link-local and mapped addresses are refused', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.5', '172.20.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1']) {
    assert.equal(privateAddress(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '1.1.1.1', '93.184.216.34', '2606:4700:4700::1111']) assert.equal(privateAddress(ip), false, ip);
});

test('the fetcher refuses private targets without connecting', async () => {
  const f = new HttpPolicyFetcher();
  for (const url of ['http://127.0.0.1:1/', 'http://localhost/', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data/', 'ftp://example.com/']) {
    const r = await f.fetch(url);
    assert.equal(r.ok, false, url);
  }
});

test('the client address comes from CF-Connecting-IP only when the request is local', () => {
  const mk = (peer: string, cf?: string) => ({ socket: { remoteAddress: peer }, headers: cf ? { 'cf-connecting-ip': cf } : {} }) as any;
  assert.equal(clientAddress(mk('127.0.0.1', '203.0.113.9')), '203.0.113.9');
  assert.equal(clientAddress(mk('::ffff:127.0.0.1', '203.0.113.9')), '203.0.113.9');
  assert.equal(clientAddress(mk('198.51.100.7', '203.0.113.9')), '198.51.100.7'); // spoofed from outside
  assert.equal(clientAddress(mk('127.0.0.1')), '127.0.0.1');
});
