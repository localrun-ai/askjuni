import { build } from 'esbuild';
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { COPIES } from './src/copy.ts';

// Test builds add one host permission so a browser test can run the content script without a toolbar click.
const testHost = process.argv.includes('--test-host') ? process.argv[process.argv.indexOf('--test-host') + 1] : undefined;
const out = testHost ? 'dist-test' : 'dist';
mkdirSync(out, { recursive: true });
await build({ entryPoints: { background: 'src/background.ts', content: 'src/content.ts' }, bundle: true, format: 'iife', target: 'chrome120', outdir: out, logLevel: 'info', loader: { '.woff2': 'dataurl' } });
writeFileSync(
  `${out}/manifest.json`,
  JSON.stringify(
    {
      manifest_version: 3,
      name: '__MSG_name__',
      version: '0.0.0',
      description: '__MSG_description__',
      default_locale: 'en',
      action: { default_title: '__MSG_actionTitle__' },
      background: { service_worker: 'background.js' },
      permissions: ['activeTab', 'scripting', 'storage'],
      host_permissions: ['http://127.0.0.1:4322/*', ...(testHost ? [testHost] : [])],
    },
    null,
    2,
  ),
);

// The browser shows the name, description and button tooltip in its own language. Chrome's folder names for our languages:
const CHROME_LOCALES = { en: ['en'], zh: ['zh_CN'], es: ['es'], de: ['de'], fr: ['fr'], ja: ['ja'], hi: ['hi'], pt: ['pt_BR', 'pt_PT'] };
for (const [lang, folders] of Object.entries(CHROME_LOCALES)) {
  const c = COPIES[lang];
  const messages = { name: { message: c.name }, description: { message: c.description }, actionTitle: { message: c.actionTitle } };
  for (const folder of folders) {
    mkdirSync(`${out}/_locales/${folder}`, { recursive: true });
    writeFileSync(`${out}/_locales/${folder}/messages.json`, JSON.stringify(messages, null, 2));
  }
}

if (process.argv.includes('--preview')) {
  await build({ entryPoints: { preview: 'preview/preview.ts' }, bundle: true, format: 'iife', outdir: 'dist-preview', logLevel: 'info', loader: { '.woff2': 'dataurl' } });
  cpSync('preview/index.html', 'dist-preview/index.html');
}
