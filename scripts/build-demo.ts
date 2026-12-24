import { execSync } from 'node:child_process';
import { copyFileSync } from 'node:fs';

/** Builds the live demo: the same app, with the API in a Web Worker. */
const OUT = 'dist-demo';
execSync('npm run build -w @tallyboard/web', {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEMO: '1', BASE_PATH: process.env.BASE_PATH ?? '/tallyboard/', OUT_DIR: OUT },
});
// GitHub Pages shows this file for every address it doesn't know, which lets links to a dashboard work.
copyFileSync(`apps/web/${OUT}/index.html`, `apps/web/${OUT}/404.html`);
