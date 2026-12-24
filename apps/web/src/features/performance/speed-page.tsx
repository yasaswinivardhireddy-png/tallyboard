import type { VitalName, VitalSummary } from '@tallyboard/core';
import { useVitals } from '@tallyboard/core/react';
import { CircleAlertIcon, CircleCheckIcon, RefreshCwIcon, TriangleAlertIcon } from 'lucide-react';
import { ErrorMessage, Loading } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { usePageTitle } from '@/hooks/use-page-title';
import { reportVitals } from '@/lib/vitals';

const ms = (value: number) => (value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${Math.round(value)} ms`);

const VITALS: Record<VitalName, { label: string; meaning: string; show: (value: number) => string }> = {
  LCP: { label: 'Main content visible', meaning: 'Largest Contentful Paint. Good is 2.5 s or less.', show: ms },
  INP: { label: 'Reaction to a click or key', meaning: 'Interaction to Next Paint. Good is 200 ms or less.', show: ms },
  CLS: { label: 'Content that jumps', meaning: 'Cumulative Layout Shift. Good is 0.1 or less.', show: (value) => value.toFixed(3) },
  FCP: { label: 'First thing visible', meaning: 'First Contentful Paint. Good is 1.8 s or less.', show: ms },
  TTFB: { label: 'Server answers', meaning: 'Time to First Byte. Good is 800 ms or less.', show: ms },
  ERROR: { label: 'Script errors', meaning: 'Errors in the browsers of visitors.', show: (value) => String(value) },
};

const RATINGS = {
  good: { icon: CircleCheckIcon, className: 'text-good', label: 'Good' },
  'needs improvement': { icon: TriangleAlertIcon, className: 'text-foreground', label: 'Needs improvement' },
  poor: { icon: CircleAlertIcon, className: 'text-bad', label: 'Poor' },
};

function VitalCard({ vital }: { vital: VitalSummary }) {
  const { label, meaning, show } = VITALS[vital.name];
  const { icon: Icon, className, label: rating } = RATINGS[vital.rating];
  return (
    <li className="flex flex-col gap-1 rounded-xl border bg-card p-4">
      <h2 className="font-medium">{label}</h2>
      <p className="text-3xl font-semibold tracking-tight tabular-nums">{show(vital.p75)}</p>
      <p className={`flex items-center gap-1.5 text-sm font-medium ${className}`}>
        <Icon className="size-4" aria-hidden="true" />
        {rating}
      </p>
      <p className="mt-auto pt-2 text-sm text-muted-foreground">
        {meaning} {vital.name !== 'ERROR' && `${vital.samples} ${vital.samples === 1 ? 'visit' : 'visits'}.`}
      </p>
    </li>
  );
}

/** What visitors really experience, measured in their browsers and not in a lab. */
export default function SpeedPage() {
  usePageTitle('Speed');
  const { data: vitals, error, isFetching, refetch } = useVitals();
  const refresh = () => {
    reportVitals.flush();
    void refetch();
  };
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Speed</h1>
          <p className="mt-1 max-w-prose text-muted-foreground">
            Measured during real visits to this site. Each number is what 3 of 4 visits had, or better.
          </p>
        </div>
        <Button variant="outline" size="lg" onClick={refresh} disabled={isFetching}>
          <RefreshCwIcon />
          Refresh
        </Button>
      </div>
      <div className="mt-5">
        {error && <ErrorMessage error={error} onRetry={refresh} />}
        {!vitals && !error && <Loading label="Loading measurements" />}
        {vitals && (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {vitals.map((vital) => (
              <VitalCard key={vital.name} vital={vital} />
            ))}
          </ul>
        )}
        {vitals?.length === 1 && (
          <p className="mt-4 text-muted-foreground">
            Page timings arrive when a visit ends or a tab is hidden. Use the site for a moment, then press Refresh.
          </p>
        )}
      </div>
    </>
  );
}
