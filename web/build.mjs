import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { LANGUAGES, NATIVE_NAME } from '../backend/src/core/languages.ts';

const SITE = 'https://askjuni.com/';
const strings = JSON.parse(readFileSync('src/strings.json', 'utf8'));

// Every language must have every piece of text, so a missing translation fails the build (and CI) instead of the page.
const keys = Object.keys(strings.en).sort().join();
for (const lang of LANGUAGES) {
  if (!strings[lang]) throw new Error(`src/strings.json has no "${lang}"`);
  if (Object.keys(strings[lang]).sort().join() !== keys) throw new Error(`src/strings.json "${lang}" does not have the same keys as "en"`);
  for (const [k, v] of Object.entries(strings[lang])) if (typeof v !== 'string' || !v.trim()) throw new Error(`src/strings.json "${lang}.${k}" is empty`);
}

mkdirSync('dist', { recursive: true });
await build({ entryPoints: { app: 'src/app.ts' }, bundle: true, format: 'iife', target: 'es2022', outdir: 'dist', logLevel: 'info', minify: true });
cpSync('src/site.css', 'dist/site.css');
cpSync('src/fonts', 'dist/fonts', { recursive: true }); // self-hosted, so no visitor request goes to a font service

const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const template = readFileSync('src/index.html', 'utf8');

/** One page per language at /xx/, plus the home page at /. The server picks the home page's language from the browser. */
function page(lang, base, canonical) {
  const t = strings[lang];
  const values = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, escape(v)]));
  values.lang = lang;
  values.base = base;
  values.openSource = escape(t.openSource).replace('{link}', `<a href="https://github.com/localrun-ai/askjuni">${escape(t.openSourceLink)}</a>`);
  values.languageNav = LANGUAGES.map((l) => `<a href="${base}${l}/" hreflang="${l}" lang="${l}"${l === lang ? ' aria-current="page"' : ''}>${NATIVE_NAME[l]}</a>`).join(' ');
  values.alternates = [
    `<link rel="canonical" href="${canonical}">`,
    ...LANGUAGES.map((l) => `<link rel="alternate" hreflang="${l}" href="${SITE}${l}/">`),
    `<link rel="alternate" hreflang="x-default" href="${SITE}">`,
  ].join('\n  ');
  return template.replace(/\{\{(\w+)\}\}/g, (m, k) => {
    if (!(k in values)) throw new Error(`index.html uses {{${k}}}, which has no text`);
    return values[k];
  });
}

writeFileSync('dist/index.html', page('en', '', SITE));
for (const lang of LANGUAGES) {
  mkdirSync(`dist/${lang}`, { recursive: true });
  writeFileSync(`dist/${lang}/index.html`, page(lang, '../', `${SITE}${lang}/`));
}
console.log(`  pages: / and /${LANGUAGES.join('/, /')}/`);
