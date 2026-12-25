import {
  type Answer,
  chartsFor,
  describeFilter,
  describeRange,
  describeSpec,
  dimension,
  joinWords,
  measure,
  type QuerySpec,
} from '@tallyboard/core';
import { useAsk, useInfo } from '@tallyboard/core/react';
import { ArrowRightIcon, SparklesIcon } from 'lucide-react';
import { type FormEvent, useRef, useState } from 'react';
import { Link } from 'react-router';
import { DataCard } from '@/components/charts/data-card';
import { ErrorMessage } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SaveToDashboard } from '@/features/dashboards/save-to-dashboard';
import { usePageTitle } from '@/hooks/use-page-title';
import { specLink } from '@/lib/url-state';

const EXAMPLES = [
  'Top 5 stores by revenue last quarter',
  'How did online sales in California change over the last 6 months?',
  'Why did sales drop in Texas in August?',
  'Black Friday sales by department compared to last year',
];

const GRAINS = { day: 'day', week: 'week', month: 'month', quarter: 'quarter' };

/** Shows how a question was read, part by part. An answer that can't be checked can't be trusted. */
function Reading({ spec }: { spec: QuerySpec }) {
  const parts: [string, string][] = [
    ['Measure', joinWords(spec.measures.map((id) => measure(id).label))],
    ...(spec.dimensions.length > 0
      ? [['Split by', joinWords(spec.dimensions.map((id) => dimension(id).label.toLowerCase()))] as [string, string]]
      : []),
    ...(spec.grain ? [['Over time', `by ${GRAINS[spec.grain]}`] as [string, string]] : []),
    ['Dates', describeRange(spec.range)],
    ...spec.filters.map((filter): [string, string] => [dimension(filter.dimension).label, describeFilter(filter)]),
    ...(spec.compare
      ? [['Compared with', spec.compare === 'previous_year' ? 'the year before' : 'the period before'] as [string, string]]
      : []),
    ...(spec.limit ? [['Show', `${spec.sort?.direction === 'asc' ? 'lowest' : 'top'} ${spec.limit}`] as [string, string]] : []),
  ];
  return (
    <dl className="flex flex-wrap gap-2 text-sm">
      {parts.map(([name, value]) => (
        <div key={name} className="flex gap-1.5 rounded-lg bg-secondary px-2.5 py-1">
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function AnswerCard({ question, answer }: { question: string; answer: Answer }) {
  const { spec, notes } = answer;
  return (
    <article className="flex flex-col gap-3" aria-label={`Answer to: ${question}`}>
      <h2 className="text-lg font-medium">{question}</h2>
      {spec && <Reading spec={spec} />}
      {notes.length > 0 && (
        <ul className="text-sm text-muted-foreground">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      {spec && (
        <>
          <DataCard title={describeSpec(spec)} spec={spec} chart={chartsFor(spec)[0]} level="h3" />
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link to={specLink(spec)}>Change it in Explore</Link>
            </Button>
            <SaveToDashboard spec={spec} chart={chartsFor(spec)[0]} title={question} />
          </div>
        </>
      )}
    </article>
  );
}

export default function AskPage() {
  usePageTitle('Ask');
  const { data: info } = useInfo();
  const ask = useAsk();
  const [answers, setAnswers] = useState<{ id: number; question: string; answer: Answer }[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const nextId = useRef(1);

  const send = (question: string) => {
    const text = question.trim();
    if (!text) return input.current?.focus();
    ask.mutate(text, {
      onSuccess: (answer) => {
        setAnswers((before) => [{ id: nextId.current++, question: text, answer }, ...before].slice(0, 10));
        if (input.current) input.current.value = '';
      },
    });
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    send(input.current?.value ?? '');
  };

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="text-2xl font-semibold tracking-tight">Ask a question</h1>
      <p className="mt-1 text-muted-foreground">
        Rules turn your words into a query form{info?.askSource === 'model' && ', and a language model helps when they are not enough'}. You
        always see how the question was read, and you can change it.
      </p>
      <form onSubmit={submit} className="mt-5 flex gap-2">
        <Input
          ref={input}
          name="question"
          aria-label="Your question about sales, margin, returns or orders"
          placeholder="For example: weekly returns in Texas since June"
          maxLength={300}
          autoComplete="off"
          className="h-11 bg-card text-base"
        />
        <Button type="submit" className="h-11 px-4" disabled={ask.isPending}>
          {ask.isPending ? <SparklesIcon className="animate-pulse" /> : <ArrowRightIcon />}
          {ask.isPending ? 'Reading…' : 'Ask'}
        </Button>
      </form>
      <ul aria-label="Examples" className="mt-3 flex flex-wrap gap-2">
        {EXAMPLES.map((example) => (
          <li key={example}>
            <Button
              variant="outline"
              size="sm"
              className="h-auto min-h-7 py-1 text-left whitespace-normal"
              disabled={ask.isPending}
              onClick={() => send(example)}
            >
              {example}
            </Button>
          </li>
        ))}
      </ul>
      <div className="mt-8 flex flex-col gap-10" aria-live="polite">
        {ask.error && <ErrorMessage error={ask.error} />}
        {answers.map(({ id, question, answer }) => (
          <AnswerCard key={id} question={question} answer={answer} />
        ))}
      </div>
    </div>
  );
}
