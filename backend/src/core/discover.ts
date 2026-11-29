export interface PageLink {
  url: string;
  text: string;
}

const WANTED = /(privacy|cookie|data[- ]protection|terms|datenschutz|confidentialit|politique de confidentialit)/i;

/** Usual privacy addresses, tried in order only when a home page shows no policy links (often a JavaScript page). */
export const GUESSED_PRIVACY_PATHS = ['/privacy', '/privacy-policy'];

/**
 * A guessed address must really be a privacy policy: not the home page again (many sites answer every path with it)
 * and talking about personal data. English and German wording for now.
 */
export function looksLikePrivacyPolicy(text: string, homeText: string): boolean {
  return text.trim() !== homeText.trim() && /personal (data|information)|personenbezogene/i.test(text);
}

/** Picks likely policy links from a page, same site only, privacy first. Labelled "general site information" upstream. */
export function pickPolicyLinks(base: string, links: PageLink[], max = 3): string[] {
  let host: string;
  try {
    host = new URL(base).hostname.replace(/^www\./, '');
  } catch {
    return [];
  }
  const seen = new Set<string>();
  const scored: { url: string; score: number }[] = [];
  for (const l of links) {
    let u: URL;
    try {
      u = new URL(l.url, base);
    } catch {
      continue;
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') continue;
    const h = u.hostname.replace(/^www\./, '');
    if (h !== host && !h.endsWith(`.${host}`) && !host.endsWith(`.${h}`)) continue;
    u.hash = '';
    if (u.pathname === '/' || u.search.length > 40) continue; // a homepage or a tracking link is not a policy
    const key = u.toString();
    if (seen.has(key) || !WANTED.test(`${l.text} ${u.pathname}`)) continue;
    seen.add(key);
    const hay = `${l.text} ${u.pathname}`.toLowerCase();
    scored.push({ url: key, score: (hay.includes('privacy') ? 3 : 0) + (hay.includes('cookie') ? 2 : 0) + (hay.includes('terms') ? 1 : 0) });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, max).map((s) => s.url);
}
