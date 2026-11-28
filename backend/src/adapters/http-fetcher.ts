import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { PolicyFetcher } from '../core/ports.ts';

const MAX_BYTES = 512 * 1024;

function privateAddress(ip: string): boolean {
  if (ip.includes(':')) return ip === '::1' || /^f[cd]/i.test(ip) || /^fe80/i.test(ip) || ip.startsWith('::ffff:127.');
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Plain fetcher with a private-address block. A stronger crawler (for example ~/proj/stack, which pins
 * validated IPs and re-checks redirects) can replace it behind the same PolicyFetcher interface.
 */
export class HttpPolicyFetcher implements PolicyFetcher {
  async fetch(url: string, signal?: AbortSignal) {
    let current = url;
    try {
      for (let hop = 0; hop < 4; hop++) {
        const u = new URL(current);
        if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false as const, reason: 'unsupported scheme' };
        const ips = isIP(u.hostname) ? [u.hostname] : (await lookup(u.hostname, { all: true })).map((r) => r.address);
        if (ips.length === 0 || ips.some(privateAddress)) return { ok: false as const, reason: 'address not allowed' };
        const res = await fetch(current, { redirect: 'manual', signal, headers: { 'user-agent': 'AskJuniBot/0.0 (open source policy reader)' } });
        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
          current = new URL(res.headers.get('location')!, current).toString();
          continue;
        }
        if (!res.ok) return { ok: false as const, reason: `HTTP ${res.status}` };
        const buf = new Uint8Array(await res.arrayBuffer());
        if (buf.byteLength > MAX_BYTES) return { ok: false as const, reason: 'document too large' };
        const raw = new TextDecoder().decode(buf);
        const type = res.headers.get('content-type') ?? '';
        return { ok: true as const, text: type.includes('html') || raw.trimStart().startsWith('<') ? htmlToText(raw) : raw, finalUrl: current };
      }
      return { ok: false as const, reason: 'too many redirects' };
    } catch (e) {
      return { ok: false as const, reason: e instanceof Error ? e.message : 'fetch failed' };
    }
  }
}
