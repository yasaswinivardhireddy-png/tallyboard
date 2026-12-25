import { mkdirSync } from 'node:fs';
import { chromium, type Page } from '@playwright/test';

/** Takes the pictures for the README. Usage: node scripts/screenshots.ts [address] */
const base = process.argv[2] ?? 'http://127.0.0.1:8787';
const OUT = 'docs/images';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch(process.env.CI ? {} : { channel: 'msedge' });

async function open(
  path: string,
  options: { width: number; height: number; colorScheme?: 'light' | 'dark'; isMobile?: boolean },
): Promise<Page> {
  const { width, height, colorScheme = 'light', isMobile = false } = options;
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: isMobile ? 2 : 1.5,
    colorScheme,
    isMobile,
    hasTouch: isMobile,
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  await page.goto(base + path, { waitUntil: 'networkidle' });
  if (path !== '/ask') await page.getByRole('figure').first().waitFor();
  // Charts further down load later, when someone scrolls to them.
  await page.waitForFunction(() =>
    [...document.querySelectorAll('[data-slot="skeleton"]')].every((element) => element.getBoundingClientRect().top >= innerHeight),
  );
  await page.waitForTimeout(500);
  return page;
}

const overview = await open('/dashboards/overview', { width: 1280, height: 1130 });
await overview.screenshot({ path: `${OUT}/dashboard.png` });

const storm = await open('/dashboards/overview?state=Texas&range=2026-08-01..2026-08-31&compare=previous_period', {
  width: 1280,
  height: 860,
  colorScheme: 'dark',
});
await storm.screenshot({ path: `${OUT}/dashboard-dark.png` });

const ask = await open('/ask', { width: 1280, height: 860 });
await ask
  .getByRole('textbox', { name: /Your question/ })
  .fill('weekly return rate for fresh produce in California since August compared to last year');
await ask.keyboard.press('Enter');
await ask.getByRole('figure').waitFor();
await ask.waitForTimeout(500);
await ask.screenshot({ path: `${OUT}/ask.png` });

const explore = await open(
  `/explore?q=${encodeURIComponent(JSON.stringify({ measures: ['sales'], dimensions: ['department', 'weekday'], range: 'last_12_months', filters: [] }))}`,
  { width: 1280, height: 860 },
);
await explore.screenshot({ path: `${OUT}/explore.png` });

const phone = await open('/dashboards/online', { width: 390, height: 844, isMobile: true });
await phone.screenshot({ path: `${OUT}/phone-web.png` });

await browser.close();
