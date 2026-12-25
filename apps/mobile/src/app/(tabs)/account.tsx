import { formatDate } from '@tallyboard/core';
import { useInfo, useSession, useSwitchUser } from '@tallyboard/core/react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText, Card, Loading, Problem } from '@/components/ui';
import { layout, useColors } from '@/lib/theme';

export default function AccountScreen() {
  const colors = useColors();
  const { data: session, error, refetch } = useSession();
  const { data: info } = useInfo();
  const switchUser = useSwitchUser();
  if (error) return <Problem error={error} onRetry={() => void refetch()} />;
  if (!session) return <Loading label="Loading your account" />;

  return (
    <ScrollView contentContainerStyle={layout.content}>
      <Card>
        <AppText kind="heading">Demo account</AppText>
        <AppText kind="small" tone="muted">
          A regional manager sees only their own region.
        </AppText>
        <View accessibilityRole="radiogroup">
          {session.users.map((user) => {
            const isCurrent = user.id === session.user.id;
            return (
              <Pressable
                key={user.id}
                accessibilityRole="radio"
                accessibilityState={{ checked: isCurrent }}
                accessibilityLabel={`${user.name}, ${user.role}`}
                android_ripple={{ color: colors.selected }}
                onPress={() => switchUser.mutate(user.id)}
                style={[styles.option, isCurrent && { backgroundColor: colors.selected }]}
              >
                <AppText>{user.name}</AppText>
                <AppText kind="small" tone="muted">
                  {user.role}
                </AppText>
              </Pressable>
            );
          })}
        </View>
        {switchUser.error && (
          <AppText kind="small" tone="bad" accessibilityRole="alert">
            The account was not changed. {switchUser.error.message}
          </AppText>
        )}
      </Card>
      {info && (
        <AppText kind="small" tone="muted">
          Synthetic data: {info.rows.toLocaleString('en-US')} rows from {formatDate(info.firstDate)} to {formatDate(info.lastDate)}.
        </AppText>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  option: { minHeight: 56, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, justifyContent: 'center' },
});
