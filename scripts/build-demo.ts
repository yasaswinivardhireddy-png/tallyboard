import { execSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { SEED_DASHBOARDS } from '../packages/core/src/service/seeds.ts';

/** Builds the live demo: the same app, with the API in a Web Worker. */
const OUT = 'dist-demo';
execSync('npm run build -w @tallyboard/web', {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEMO: '1', BASE_PATH: process.env.BASE_PATH ?? '/tallyboard/', OUT_DIR: OUT },
});

// GitHub Pages only serves files. Every known address gets a copy of the page, and any other address gets 404.html.
const root = `apps/web/${OUT}`;
const pages = ['explore', 'ask', 'rows', 'speed', ...SEED_DASHBOARDS.map(({ id }) => `dashboards/${id}`)];
for (const page of pages) {
  mkdirSync(`${root}/${page}`, { recursive: true });
  copyFileSync(`${root}/index.html`, `${root}/${page}/index.html`);
}
copyFileSync(`${root}/index.html`, `${root}/404.html`);
