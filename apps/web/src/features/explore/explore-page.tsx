import { type Chart, chartsFor, describeSpec } from '@tallyboard/core';
import { useData } from '@tallyboard/core/react';
import { DownloadIcon } from 'lucide-react';
import { useState } from 'react';
import { DataCard } from '@/components/charts/data-card';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { SaveToDashboard } from '@/features/dashboards/save-to-dashboard';
import { QueryBuilder } from '@/features/explore/query-builder';
import { usePageTitle } from '@/hooks/use-page-title';
import { download, resultToCsv } from '@/lib/csv';
import { useSpec } from '@/lib/url-state';

const LABELS: Record<Chart, string> = { kpi: 'Number', line: 'Line', area: 'Area', bars: 'Bars', heatmap: 'Heatmap', table: 'Table' };

export default function ExplorePage() {
  usePageTitle('Explore');
  const [spec, setSpec] = useSpec();
  const [chosen, setChosen] = useState<Chart>();
  const { data, isPlaceholderData } = useData(spec);
  const options = chartsFor(spec);
  // A choice is kept while it still fits the query. Otherwise the best chart for the new query is shown.
  const chart = chosen && options.includes(chosen) ? chosen : options[0];
  const title = describeSpec(spec);

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Explore</h1>
      <p className="mt-1 text-muted-foreground">
        Pick what to measure and how to split it. The address of this page always leads back to the same view.
      </p>
      <div className="mt-5 grid items-start gap-6 lg:grid-cols-[19rem_1fr]">
        <div className="rounded-xl border bg-card p-4">
          <QueryBuilder spec={spec} onChange={setSpec} />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ToggleGroup
              type="single"
              variant="outline"
              aria-label="Chart type"
              value={chart}
              onValueChange={(value) => value && setChosen(value as Chart)}
            >
              {options.map((option) => (
                <ToggleGroupItem key={option} value={option}>
                  {LABELS[option]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                // Until the new numbers are here, the file would hold the last query under the name of this one.
                disabled={!data || isPlaceholderData}
                onClick={() => data && download(`${title}.csv`, resultToCsv(data.spec, data.result))}
              >
                <DownloadIcon />
                Download CSV
              </Button>
              <SaveToDashboard spec={spec} chart={chart} title={title} />
            </div>
          </div>
          <DataCard title={title} spec={spec} chart={chart} />
          {data && (
            <p className="text-sm text-muted-foreground">
              Read {data.result.scanned.toLocaleString('en-US')} rows in {data.result.elapsedMs} ms.
            </p>
          )}
        </div>
      </div>
    </>
  );
}
