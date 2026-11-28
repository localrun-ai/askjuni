import { lookup as dnsLookup } from 'node:dns';
import { isIP } from 'node:net';
import { Agent, fetch as undiciFetch } from 'undici';
import type { PageLink } from '../core/discover.ts';
import type { PolicyFetcher } from '../core/ports.ts';

const MAX_BYTES = 2 * 1024 * 1024;

export function privateAddress(ip: string): boolean {
  if (ip.includes(':')) return ip === '::1' || ip === '::' || /^f[cd]/i.test(ip) || /^fe80/i.test(ip) || /^::ffff:/i.test(ip);
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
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
 * Connects only to addresses that passed the check. The check runs inside the connection's own DNS lookup, so a
 * hostile DNS answer cannot swap in a private address between "checked" and "connected".
 */
const safeAgent = new Agent({
  connect: {
    lookup: (hostname, options, callback) => {
      dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
        if (err) return (callback as any)(err);
        const list = Array.isArray(addresses) ? addresses : [{ address: addresses as unknown as string, family: 4 }];
        if (list.length === 0 || list.some((a) => privateAddress(a.address))) return (callback as any)(new Error('address not allowed'));
        if ((options as any)?.all) return (callback as any)(null, list);
        (callback as any)(null, list[0].address, list[0].family);
      });
    },
  },
});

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
        if (isIP(u.hostname.replace(/^\[|\]$/g, '')) && privateAddress(u.hostname.replace(/^\[|\]$/g, ''))) return { ok: false as const, reason: 'address not allowed' };
        const res = await undiciFetch(current, { dispatcher: safeAgent, redirect: 'manual', signal, headers: { 'user-agent': 'AskJuniBot/0.0 (open source policy reader)' } });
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
