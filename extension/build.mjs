import { build } from 'esbuild';
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';

// Test builds add one host permission so a browser test can run the content script without a toolbar click.
const testHost = process.argv.includes('--test-host') ? process.argv[process.argv.indexOf('--test-host') + 1] : undefined;
const out = testHost ? 'dist-test' : 'dist';
mkdirSync(out, { recursive: true });
await build({ entryPoints: { background: 'src/background.ts', content: 'src/content.ts' }, bundle: true, format: 'iife', target: 'chrome120', outdir: out, logLevel: 'info' });
writeFileSync(
  `${out}/manifest.json`,
  JSON.stringify(
    {
      manifest_version: 3,
      name: 'AskJuni',
      version: '0.0.0',
      description: 'Explain the consent notice in front of you, with quotes from the documents.',
      action: { default_title: 'Explain this' },
      background: { service_worker: 'background.js' },
      permissions: ['activeTab', 'scripting', 'storage'],
      host_permissions: ['http://127.0.0.1:4322/*', ...(testHost ? [testHost] : [])],
    },
    null,
    2,
  ),
);

if (process.argv.includes('--preview')) {
  await build({ entryPoints: { preview: 'preview/preview.ts' }, bundle: true, format: 'iife', outdir: 'dist-preview', logLevel: 'info' });
  cpSync('preview/index.html', 'dist-preview/index.html');
}
