import { type Dashboard, type DateRange, type QuerySpec, scopedQuery, type Widget } from '@tallyboard/core';
import { useDashboard, usePersonKey } from '@tallyboard/core/react';
import { useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { ChartCard } from '@/components/chart-card';
import { RangePicker } from '@/components/range-picker';
import { AppText, Loading, Problem } from '@/components/ui';
import { layout, useColors } from '@/lib/theme';

type Item = { widget: Widget; spec: QuerySpec };
/** Small number cards share a line. Every other chart has a line of its own. */
type Line = { key: string; items: Item[] };

export function toLines(widgets: readonly Widget[], scope: Pick<QuerySpec, 'range' | 'compare'>): Line[] {
  const lines: Line[] = [];
  for (const widget of widgets) {
    const item = { widget, spec: scopedQuery(widget, { ...scope, filters: [] }) };
    const last = lines.at(-1);
    if (widget.chart === 'kpi' && last?.items[0]?.widget.chart === 'kpi' && last.items.length < 2) last.items.push(item);
    else lines.push({ key: widget.id, items: [item] });
  }
  return lines;
}

function DashboardView({ dashboard }: { dashboard: Dashboard }) {
  const colors = useColors();
  const client = useQueryClient();
  const [range, setRange] = useState<DateRange>(dashboard.range);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const { compare, widgets } = dashboard;
  const lines = useMemo(() => toLines(widgets, { range, compare }), [widgets, range, compare]);

  const refresh = async () => {
    setIsRefreshing(true);
    await client.invalidateQueries({ queryKey: ['query'] });
    setIsRefreshing(false);
  };

  const renderItem = useCallback(
    ({ item: { items } }: { item: Line }) => (
      <View style={layout.wrap}>
        {items.map(({ widget, spec }) =>
          widget.chart === 'kpi' ? (
            <ChartCard key={widget.id} title={widget.title} spec={spec} chart={widget.chart} isSmall />
          ) : (
            <View key={widget.id} style={{ width: '100%' }}>
              <ChartCard title={widget.title} spec={spec} chart={widget.chart} />
            </View>
          ),
        )}
      </View>
    ),
    [],
  );

  return (
    // Charts below the screen are not drawn, and their data is not asked for, until they are close.
    <FlatList
      testID="dashboard"
      style={layout.screen}
      contentContainerStyle={layout.content}
      data={lines}
      keyExtractor={(line) => line.key}
      renderItem={renderItem}
      initialNumToRender={3}
      maxToRenderPerBatch={2}
      windowSize={5}
      refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={refresh} tintColor={colors.primary} colors={[colors.primary]} />}
      ListHeaderComponent={
        <View style={{ gap: 12 }}>
          <AppText tone="muted">{dashboard.description}</AppText>
          <RangePicker value={range} onChange={setRange} />
        </View>
      }
    />
  );
}

export default function DashboardScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: dashboard, error, refetch } = useDashboard(id);
  const personKey = usePersonKey();
  return (
    <>
      <Stack.Screen options={{ title: dashboard?.name ?? '' }} />
      {dashboard ? (
        <DashboardView key={`${personKey}-${dashboard.id}`} dashboard={dashboard} />
      ) : error ? (
        <View style={layout.content}>
          <Problem error={error} onRetry={() => void refetch()} />
        </View>
      ) : (
        <Loading label="Loading the dashboard" />
      )}
    </>
  );
}
