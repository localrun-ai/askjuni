import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { PageLink } from '../core/discover.ts';
import type { PolicyFetcher } from '../core/ports.ts';

const MAX_BYTES = 2 * 1024 * 1024;

function privateAddress(ip: string): boolean {
  if (ip.includes(':')) return ip === '::1' || /^f[cd]/i.test(ip) || /^fe80/i.test(ip) || ip.startsWith('::ffff:127.');
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ldquo: '"', rdquo: '"', lsquo: "'", rsquo: "'",
  ndash: '-', mdash: '-', hellip: '...', copy: '(c)', reg: '(r)', trade: '(tm)', bull: '*',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<\/(p|div|li|h[1-6]|tr|br)>|<br\s*\/?>/gi, '\n')
      .replace(/<\/?(a|b|i|u|em|strong|span|code|small|sup|sub|mark|font|abbr)\b[^>]*>/gi, '')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

export function extractLinks(html: string): PageLink[] {
  const out: PageLink[] = [];
  for (const m of html.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    out.push({ url: decodeEntities(m[1]), text: decodeEntities(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim() });
  }
  return out;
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
        const raw = new TextDecoder().decode(buf.byteLength > MAX_BYTES ? buf.subarray(0, MAX_BYTES) : buf);
        const type = res.headers.get('content-type') ?? '';
        const isHtml = type.includes('html') || raw.trimStart().startsWith('<');
        return { ok: true as const, text: isHtml ? htmlToText(raw) : raw, finalUrl: current, links: isHtml ? extractLinks(raw) : undefined };
      }
      return { ok: false as const, reason: 'too many redirects' };
    } catch (e) {
      return { ok: false as const, reason: e instanceof Error ? e.message : 'fetch failed' };
    }
  }
}
