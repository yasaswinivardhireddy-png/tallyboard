import { mkdirSync, writeFileSync } from 'node:fs';
import { modelFromEnvironment } from '../apps/server/src/chat-model.ts';
import { type Answer, answerQuestion, askLanguageModel, interpret } from '../packages/core/src/ask/index.ts';
import type { QuerySpec } from '../packages/core/src/spec.ts';
import { type Case, DEVELOPMENT, HELD_OUT } from '../packages/core/test/ask-cases.ts';
import { mistakes, TODAY } from '../packages/core/test/ask-score.ts';

/**
 * Measures how often a question becomes exactly the right query, with every part correct.
 * Usage: node scripts/eval-ask.ts [--development]
 * Set ASK_BASE_URL and ASK_MODEL to measure a language model as well, alone and together with the rules.
 */

const isDevelopment = process.argv.includes('--development');
const cases = isDevelopment ? DEVELOPMENT : HELD_OUT;
const complete = modelFromEnvironment(process.env);

const summary = [
  `### Questions answered exactly right (${isDevelopment ? 'development' : 'held-out'} set)`,
  '',
  '| Reader | Correct | Median time |',
  '|---|---:|---:|',
];
const details: string[] = [];
const results: Record<string, { correct: number; total: number }> = {};

type Attempt = { item: Case; spec: QuerySpec | null; ms: number };
function record(name: string, attempts: Attempt[]): void {
  const wrong = attempts.map(({ item, spec }) => ({ item, parts: mistakes(item, spec) })).filter(({ parts }) => parts.length > 0);
  details.push(...wrong.map(({ item, parts }) => `- ${name}: "${item[0]}" (${parts.join(', ')})`));
  const correct = attempts.length - wrong.length;
  const median = attempts.map(({ ms }) => ms).sort((a, b) => a - b)[Math.floor(attempts.length / 2)] as number;
  const time = median < 10 ? `${median.toFixed(2)} ms` : `${(median / 1000).toFixed(1)} s`;
  results[name] = { correct, total: attempts.length };
  summary.push(`| ${name} | ${correct} of ${attempts.length} (${Math.round((100 * correct) / attempts.length)}%) | ${time} |`);
}

async function attempt(item: Case, read: () => Promise<Answer> | Answer): Promise<Attempt> {
  const started = performance.now();
  try {
    const { spec } = await read();
    return { item, spec, ms: performance.now() - started };
  } catch (error) {
    details.push(`- "${item[0]}" failed: ${error instanceof Error ? error.message.slice(0, 120) : 'unknown error'}`);
    return { item, spec: null, ms: performance.now() - started };
  }
}

const byRules: Attempt[] = [];
const byModel: Attempt[] = [];
const byBoth: Attempt[] = [];
let asked = 0;
for (const item of cases) {
  byRules.push(await attempt(item, () => interpret(item[0], TODAY)));
  if (!complete) continue;
  // The reply is kept, so that the model reads every question only once.
  let reply: string | undefined;
  const signal = AbortSignal.timeout(120_000);
  const alone = await attempt(item, () => askLanguageModel(item[0], TODAY, async (...call) => (reply = await complete(...call)), signal));
  byModel.push(alone);
  let isAsked = false;
  const again = async () => {
    isAsked = true;
    if (reply === undefined) throw new Error('no reply');
    return reply;
  };
  const both = await attempt(item, () => answerQuestion(item[0], TODAY, again, signal));
  byBoth.push(isAsked ? { ...both, ms: both.ms + alone.ms } : both);
  if (isAsked) asked++;
}
record('Rules', byRules);
if (complete) {
  const model = String(process.env.ASK_MODEL);
  record(`${model} alone`, byModel);
  record(`Rules, then ${model}`, byBoth);
  summary.push('', `The rules passed ${asked} of ${cases.length} questions on to the model.`);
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
