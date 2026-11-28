import { ExplainError } from './explain.ts';
import type { ExplainRequest } from './types.ts';

const POLICY_PATH = /(privacy|cookie|terms|data[- ]protection|datenschutz|confidentialit)/i;

/**
 * Turns an address a person pasted into a request. A policy page (the path says privacy, cookies, terms) is read
 * directly. Any other address is treated as a site: its policy pages are found and read as general site information.
 */
export function requestFromUrl(input: string, language: string): ExplainRequest {
  let raw = String(input ?? '').trim();
  if (!raw) throw new ExplainError('invalid-request', 'Paste a website address.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = `https://${raw}`;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new ExplainError('invalid-request', 'That does not look like a website address.');
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new ExplainError('invalid-request', 'Only web addresses (http or https) work.');
  if (u.username || u.password) throw new ExplainError('invalid-request', 'Leave out any user name or password.');
  if (!u.hostname.includes('.') || u.hostname.endsWith('.local') || u.hostname.endsWith('.internal')) throw new ExplainError('invalid-request', 'That does not look like a public website address.');
  u.hash = '';
  const url = u.toString();
  if (POLICY_PATH.test(u.pathname)) return { notice: { text: `Policy page ${url}`, choices: [], policyLinks: [url], kind: 'site' }, language };
  return { notice: { text: `Privacy and cookie pages of ${u.hostname}`, choices: [], policyLinks: [], pageUrl: url, kind: 'site' }, language };
}
