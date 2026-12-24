import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

/**
 * Measures how much script the first page needs, fails when that grows past the budget, and compares it with a build
 * that has no code splitting. Usage: node scripts/bundle.ts
 */
const BUDGET_KB = 125;

type Chunk = { file: string; imports?: string[]; css?: string[]; isEntry?: boolean; src?: string };
type Manifest = Record<string, Chunk>;

function build(outDir: string, env: NodeJS.ProcessEnv = {}): Manifest {
  execSync('npm run build -w @tallyboard/web', { stdio: 'pipe', env: { ...process.env, ...env, OUT_DIR: outDir } });
  return JSON.parse(readFileSync(`apps/web/${outDir}/manifest.json`, 'utf8')) as Manifest;
}

/** The files that a chunk can't run without: itself and everything that it imports at the top. */
function filesOf(manifest: Manifest, key: string, seen = new Set<string>()): Set<string> {
  const chunk = manifest[key];
  if (!chunk || seen.has(chunk.file)) return seen;
  seen.add(chunk.file);
  for (const next of chunk.imports ?? []) filesOf(manifest, next, seen);
  return seen;
}

const size = (outDir: string, files: Iterable<string>) =>
  [...files].reduce((sum, file) => sum + gzipSync(readFileSync(`apps/web/${outDir}/${file}`), { level: 9 }).length, 0) / 1024;

const split = build('dist');
const whole = build('dist-whole', { NO_SPLIT: '1' });
const entry = filesOf(split, 'index.html');
const first = size('dist', entry);
const dashboard = size('dist', filesOf(split, 'src/features/dashboards/dashboard-page.tsx', new Set(entry)));
const unsplit = size('dist-whole', filesOf(whole, 'index.html'));
const css = size('dist', split['index.html']?.css ?? []);
const saved = Math.round((1 - first / unsplit) * 100);

const kb = (value: number) => `${value.toFixed(1)} KB`;
const report = [
  '### JavaScript to download (gzip)',
  '',
  '| What | Size |',
  '|---|---:|',
  `| First page | ${kb(first)} (budget ${BUDGET_KB} KB) |`,
  `| First page, without code splitting | ${kb(unsplit)} |`,
  `| Saved by code splitting | ${saved}% |`,
  `| A dashboard, before its charts | ${kb(dashboard)} |`,
  `| Styles | ${kb(css)} |`,
  '',
].join('\n');
console.log(report);
mkdirSync('reports', { recursive: true });
writeFileSync('reports/bundle.md', report);
writeFileSync('reports/bundle.json', JSON.stringify({ first, unsplit, dashboard, css, saved }, null, 2));
if (first > BUDGET_KB) {
  console.error(`The first page needs ${kb(first)} of script, which is over the budget of ${BUDGET_KB} KB.`);
  process.exit(1);
}
