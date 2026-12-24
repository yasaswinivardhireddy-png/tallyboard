import type { DashboardSummary } from '@tallyboard/core';
import { useDashboards } from '@tallyboard/core/react';
import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl } from 'react-native';
import { AppText, Card, Loading, Problem } from '@/components/ui';
import { layout, useColors } from '@/lib/theme';

export default function DashboardsScreen() {
  const colors = useColors();
  const router = useRouter();
  const { data, error, refetch } = useDashboards();
  const [isRefreshing, setIsRefreshing] = useState(false);

  const refresh = async () => {
    setIsRefreshing(true);
    await refetch();
    setIsRefreshing(false);
  };

  const renderItem = useCallback(
    ({ item }: { item: DashboardSummary }) => (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${item.name}. ${item.description} ${item.widgets} charts.`}
        android_ripple={{ color: colors.selected }}
        onPress={() => router.push({ pathname: '/dashboards/[id]', params: { id: item.id } })}
      >
        <Card>
          <AppText kind="heading">{item.name}</AppText>
          <AppText tone="muted">{item.description}</AppText>
          <AppText kind="small" tone="muted">
            {item.widgets} charts
          </AppText>
        </Card>
      </Pressable>
    ),
    [colors, router],
  );

  return (
    <FlatList
      style={layout.screen}
      contentContainerStyle={layout.content}
      data={data ?? []}
      keyExtractor={(dashboard) => dashboard.id}
      renderItem={renderItem}
      refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={refresh} tintColor={colors.primary} colors={[colors.primary]} />}
      ListEmptyComponent={
        error ? (
          <Problem error={error} onRetry={() => void refetch()} />
        ) : data ? (
          <AppText tone="muted">You have no dashboards yet. Create one on the web.</AppText>
        ) : (
          <Loading label="Loading dashboards" />
        )
      }
    />
  );
}
