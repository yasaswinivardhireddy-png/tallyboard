import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

/**
 * Runs Lighthouse against the built app and reports the median of several runs, because one run varies too much.
 * Usage: node scripts/lighthouse.ts [runs]
 */
const RUNS = Number(process.argv[2] ?? 5);
const PORT = 8942;
const LIGHTHOUSE = 'lighthouse@13.9.0';

const PAGES = [
  { name: 'Dashboards, desktop', path: '/', preset: 'desktop', minimum: 95 },
  { name: 'Trading overview, desktop', path: '/dashboards/overview', preset: 'desktop', minimum: 90 },
  { name: 'Dashboards, slow phone', path: '/', preset: 'mobile', minimum: 80 },
];

const median = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] as number;

const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'apps/server/src/main.ts'], {
  env: { ...process.env, PORT: String(PORT), DATABASE: ':memory:' },
  stdio: 'inherit',
});
for (let i = 0; i < 100; i++) {
  const isUp = await fetch(`http://127.0.0.1:${PORT}/healthz`).then(
    (r) => r.ok,
    () => false,
  );
  if (isUp) break;
  await new Promise((done) => setTimeout(done, 200));
}

type Report = {
  runtimeError?: { code: string };
  categories: Record<string, { score: number }>;
  audits: Record<string, { numericValue?: number }>;
};
const rows: string[] = [];
const results: Record<string, Record<string, number>> = {};
let isBelowMinimum = false;
mkdirSync('reports', { recursive: true });

try {
  for (const { name, path, preset, minimum } of PAGES) {
    const reports: Report[] = [];
    // Tracing sometimes misses the start of a page. Such a run says nothing about the page, so it is repeated.
    for (let run = 0, attempts = 0; run < RUNS && attempts < RUNS + 3; attempts++) {
      const file = `reports/lighthouse-${run}.json`;
      rmSync(file, { force: true });
      spawnSync(
        'npx',
        [
          '--yes',
          LIGHTHOUSE,
          `http://127.0.0.1:${PORT}${path}`,
          ...(preset === 'desktop' ? ['--preset=desktop'] : []),
          '--only-categories=performance,accessibility,best-practices',
          '--output=json',
          `--output-path=${file}`,
          '--quiet',
          '--chrome-flags=--headless=new --no-sandbox',
        ].map((argument) => (process.platform === 'win32' ? `"${argument}"` : argument)),
        {
          stdio: 'inherit',
          shell: process.platform === 'win32',
          env: { ...process.env, CHROME_PATH: process.env.CHROME_PATH ?? chromium.executablePath() },
        },
      );
      if (!existsSync(file)) continue;
      const result = JSON.parse(readFileSync(file, 'utf8')) as Report;
      if (result.runtimeError) continue;
      reports.push(result);
      run++;
    }
    if (reports.length === 0) throw new Error(`Lighthouse could not measure ${name}.`);
    const score = (category: string) => Math.round(median(reports.map((r) => (r.categories[category]?.score ?? 0) * 100)));
    const metric = (audit: string) => median(reports.map((r) => r.audits[audit]?.numericValue ?? 0));
    const result = {
      performance: score('performance'),
      accessibility: score('accessibility'),
      bestPractices: score('best-practices'),
      lcp: metric('largest-contentful-paint'),
      cls: metric('cumulative-layout-shift'),
      tbt: metric('total-blocking-time'),
    };
    results[name] = result;
    rows.push(
      `| ${name} | ${result.performance} | ${result.accessibility} | ${result.bestPractices} | ${(result.lcp / 1000).toFixed(2)} s | ${result.cls.toFixed(3)} | ${Math.round(result.tbt)} ms |`,
    );
    if (result.performance < minimum || result.accessibility < 100 || result.bestPractices < 100) {
      console.error(`${name} is below its minimum (performance ${minimum}, accessibility 100, best practices 100).`);
      isBelowMinimum = true;
    }
  }
} finally {
  server.kill();
}

const report = [
  `### Lighthouse (median of ${RUNS} runs)`,
  '',
  '| Page | Performance | Accessibility | Best practices | Largest paint | Layout shift | Blocking time |',
  '|---|---:|---:|---:|---:|---:|---:|',
  ...rows,
  '',
].join('\n');
console.log(report);
writeFileSync('reports/lighthouse.md', report);
writeFileSync('reports/lighthouse.json', JSON.stringify(results, null, 2));
if (isBelowMinimum) process.exitCode = 1;
