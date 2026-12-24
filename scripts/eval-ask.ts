import { mkdirSync, writeFileSync } from 'node:fs';
import { modelFromEnvironment } from '../apps/server/src/chat-model.ts';
import { type Answer, askLanguageModel, interpret } from '../packages/core/src/ask/index.ts';
import { type Case, DEVELOPMENT, HELD_OUT } from '../packages/core/test/ask-cases.ts';
import { mistakes, TODAY } from '../packages/core/test/ask-score.ts';

/**
 * Measures how often a question becomes exactly the right query, with every part correct.
 * Usage: node scripts/eval-ask.ts [--development]
 * Set ASK_BASE_URL and ASK_MODEL to measure a language model as well.
 */

const isDevelopment = process.argv.includes('--development');
const cases = isDevelopment ? DEVELOPMENT : HELD_OUT;
const complete = modelFromEnvironment(process.env);

type Reader = { name: string; read: (question: string) => Promise<Answer> };
const readers: Reader[] = [{ name: 'Rules', read: async (question) => interpret(question, TODAY) }];
if (complete) {
  readers.push({
    name: String(process.env.ASK_MODEL),
    read: (question) => askLanguageModel(question, TODAY, complete, AbortSignal.timeout(120_000)),
  });
}

const summary = [
  `### Questions answered exactly right (${isDevelopment ? 'development' : 'held-out'} set)`,
  '',
  '| Reader | Correct | Median time |',
  '|---|---:|---:|',
];
const details: string[] = [];
const results: Record<string, { correct: number; total: number }> = {};

for (const { name, read } of readers) {
  let correct = 0;
  const times: number[] = [];
  for (const item of cases as readonly Case[]) {
    const started = performance.now();
    let wrong: string[];
    try {
      wrong = mistakes(item, (await read(item[0])).spec);
    } catch (error) {
      wrong = [error instanceof Error ? error.message.slice(0, 120) : 'failed'];
    }
    times.push(performance.now() - started);
    if (wrong.length === 0) correct++;
    else details.push(`- ${name}: "${item[0]}" (${wrong.join(', ')})`);
  }
  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)] as number;
  results[name] = { correct, total: cases.length };
  summary.push(
    `| ${name} | ${correct} of ${cases.length} (${Math.round((100 * correct) / cases.length)}%) | ${median < 10 ? `${median.toFixed(2)} ms` : `${(median / 1000).toFixed(1)} s`} |`,
  );
}

const report = [
  ...summary,
  '',
  '<details><summary>Mistakes</summary>',
  '',
  ...(details.length > 0 ? details : ['None.']),
  '',
  '</details>',
  '',
].join('\n');
console.log(report);
mkdirSync('reports', { recursive: true });
writeFileSync('reports/ask.md', report);
writeFileSync('reports/ask.json', JSON.stringify(results, null, 2));
