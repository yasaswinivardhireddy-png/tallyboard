import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

/** Draws the PNG icon of the phone app from the same SVG that the web app uses. */
const svg = readFileSync('apps/web/public/icon.svg', 'utf8').replace('rx="8"', 'rx="0"');
const browser = await chromium.launch(process.env.CI ? {} : { channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
await page.setContent(`<style>html,body{margin:0}svg{display:block;width:1024px;height:1024px}</style>${svg}`);
await page.screenshot({ path: 'apps/mobile/assets/icon.png' });
await browser.close();
