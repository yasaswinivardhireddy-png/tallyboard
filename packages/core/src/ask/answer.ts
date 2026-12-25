import type { Day } from '../dates.ts';
import type { QuerySpec } from '../spec.ts';
import { type Answer, REFUSAL, readWithRules } from './interpret.ts';
import { askLanguageModel, type Complete } from './language-model.ts';

/** Nothing in it comes from the question. A small model gives this answer when it should have said no. */
const isDefault = ({ measures, dimensions, grain, range, filters, compare }: QuerySpec): boolean =>
  measures.join() === 'sales' && range === 'last_90_days' && dimensions.length + filters.length === 0 && !grain && !compare;

/**
 * Rules answer the questions that they understand word for word, which costs nothing. A language model gets the others.
 * If it fails, the answer of the rules is better than none.
 */
export async function answerQuestion(question: string, today: Day, complete: Complete | undefined, signal: AbortSignal): Promise<Answer> {
  const { answer: byRules, isCertain } = readWithRules(question, today);
  if (isCertain || !complete) return byRules;
  try {
    const byModel = await askLanguageModel(question, today, complete, signal);
    if (!byModel.spec || (!byRules.spec && isDefault(byModel.spec))) return { ...byModel, spec: null, notes: [REFUSAL] };
    return { ...byModel, notes: ['A language model read this question.', ...byModel.notes] };
  } catch {
    return { ...byRules, notes: ['The language model gave no usable answer, so rules were used.', ...byRules.notes] };
  }
}
