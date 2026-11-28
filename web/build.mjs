import { build } from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';

mkdirSync('dist', { recursive: true });
await build({ entryPoints: { app: 'src/app.ts' }, bundle: true, format: 'iife', target: 'es2022', outdir: 'dist', logLevel: 'info', minify: true });
cpSync('src/index.html', 'dist/index.html');
cpSync('src/site.css', 'dist/site.css');
