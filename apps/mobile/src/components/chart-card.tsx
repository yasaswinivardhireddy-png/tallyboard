import {
  type Chart,
  changeOf,
  chartsFor,
  describeResult,
  formatValue,
  type MeasureId,
  measure,
  periodName,
  type QueryResult,
  type QuerySpec,
} from '@tallyboard/core';
import { useData } from '@tallyboard/core/react';
import { memo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { LineChart } from '@/components/line-chart';
import { AppText, Button, Card, Loading, Problem } from '@/components/ui';
import { useColors } from '@/lib/theme';

const BARS_SHOWN = 6;

function Change({ spec, result }: { spec: QuerySpec; result: QueryResult }) {
  const change = changeOf(result.totals.values[0], result.totals.previous?.[0], measure(spec.measures[0] as MeasureId));
  if (spec.compare && !result.previousRange) {
    return (
      <AppText kind="small" tone="muted">
        No earlier data
      </AppText>
    );
  }
  if (!change) return null;
  const arrow = change.tone === 'neutral' ? '' : change.ratio > 0 ? '\u2191 ' : '\u2193 ';
  return (
    <AppText kind="small" tone={change.tone === 'neutral' ? 'muted' : change.tone} style={styles.change}>
      {arrow}
      {change.text}
    </AppText>
  );
}

/** Rows with a bar behind the numbers. It also shows splits by two dimensions, where a heatmap would be too small to read. */
function Bars({ spec, result }: { spec: QuerySpec; result: QueryResult }) {
  const colors = useColors();
  const [showsAll, setShowsAll] = useState(false);
  const { format } = measure(spec.measures[0] as MeasureId);
  const rows = showsAll ? result.rows : result.rows.slice(0, BARS_SHOWN);
  const highest = Math.max(...result.rows.map((row) => row.values[0] ?? 0), Number.MIN_VALUE);
  return (
    <View style={styles.bars}>
      {rows.map((row) => {
        const name = [row.time && periodName(row.time, spec, result), ...row.keys].filter(Boolean).join(', ');
        const value = formatValue(row.values[0], format, true);
        return (
          <View key={name} accessible accessibilityLabel={`${name}, ${value}`} style={styles.bar}>
            <View style={styles.barText}>
              <AppText kind="small">{name}</AppText>
              <AppText kind="small" style={styles.value}>
                {value}
              </AppText>
            </View>
            <View style={[styles.track, { backgroundColor: colors.selected }]}>
              <View style={[styles.fill, { backgroundColor: colors.primary, width: `${((row.values[0] ?? 0) / highest) * 100}%` }]} />
            </View>
          </View>
        );
      })}
      {result.rows.length > BARS_SHOWN && (
        <Button label={showsAll ? 'Show fewer' : `Show all ${result.rows.length}`} onPress={() => setShowsAll(!showsAll)} />
      )}
    </View>
  );
}

type Props = { title: string; spec: QuerySpec; chart?: Chart; isSmall?: boolean };

/** One chart of a dashboard. The query, the choice of chart and the words that describe it are shared with the web app. */
export const ChartCard = memo(function ChartCard({ title, spec, chart, isSmall = false }: Props) {
  const { data, error, refetch } = useData(spec);
  if (error && !data) return <Problem error={error} onRetry={() => void refetch()} />;
  if (!data) {
    return (
      <Card style={isSmall && styles.small}>
        <AppText kind={isSmall ? 'small' : 'heading'} tone={isSmall ? 'muted' : 'text'}>
          {title}
        </AppText>
        <Loading label={`Loading ${title}`} />
      </Card>
    );
  }
  const { spec: drawn, result } = data;
  const description = describeResult(drawn, result);
  const kind = chart && chartsFor(drawn).includes(chart) ? chart : chartsFor(drawn)[0];

  if (kind === 'kpi') {
    const { format } = measure(drawn.measures[0] as MeasureId);
    return (
      <Card accessible accessibilityLabel={`${title}. ${description}`} style={isSmall && styles.small}>
        <AppText kind="small" tone="muted">
          {title}
        </AppText>
        <AppText kind="number">{formatValue(result.totals.values[0], format, true)}</AppText>
        <Change spec={drawn} result={result} />
      </Card>
    );
  }
  return (
    <Card>
      <AppText kind="heading">{title}</AppText>
      {result.rows.length === 0 ? null : kind === 'line' || kind === 'area' ? (
        <LineChart spec={drawn} result={result} description={`${title}. ${description}`} />
      ) : (
        <Bars spec={drawn} result={result} />
      )}
      <AppText kind="small" tone="muted">
        {description}
      </AppText>
    </Card>
  );
});

const styles = StyleSheet.create({
  small: { flexGrow: 1, flexBasis: '46%' },
  change: { fontWeight: '600' },
  bars: { gap: 10 },
  bar: { gap: 4 },
  barText: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  value: { fontWeight: '600', fontVariant: ['tabular-nums'] },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
});
