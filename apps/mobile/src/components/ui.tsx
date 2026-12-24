import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, type PressableProps, StyleSheet, Text, type TextProps, View, type ViewProps } from 'react-native';
import { cardShadow, useColors } from '@/lib/theme';

const TEXT = {
  title: { fontSize: 26, fontWeight: '700', letterSpacing: -0.4 },
  heading: { fontSize: 17, fontWeight: '600' },
  number: { fontSize: 24, fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: -0.4 },
  body: { fontSize: 16, lineHeight: 22 },
  small: { fontSize: 14, lineHeight: 20 },
} as const;

type AppTextProps = TextProps & { kind?: keyof typeof TEXT; tone?: 'text' | 'muted' | 'good' | 'bad' | 'primary' };

export function AppText({ kind = 'body', tone = 'text', style, ...props }: AppTextProps) {
  const colors = useColors();
  const isHeading = kind === 'title' || kind === 'heading';
  return <Text accessibilityRole={isHeading ? 'header' : undefined} style={[TEXT[kind], { color: colors[tone] }, style]} {...props} />;
}

export function Card({ style, ...props }: ViewProps) {
  const colors = useColors();
  return <View style={[styles.card, cardShadow, { backgroundColor: colors.card, borderColor: colors.border }, style]} {...props} />;
}

type ButtonProps = Omit<PressableProps, 'children' | 'style'> & { label: string; isPrimary?: boolean; icon?: ReactNode };

/** At least 48 points high, which is what both platforms recommend for a finger. */
export function Button({ label, isPrimary = false, icon, disabled, ...props }: ButtonProps) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      android_ripple={{ color: colors.selected }}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: isPrimary ? colors.primary : colors.card, borderColor: isPrimary ? colors.primary : colors.control },
        (pressed || disabled) && styles.pressed,
      ]}
      {...props}
    >
      {icon}
      <Text style={[styles.buttonText, { color: isPrimary ? colors.onPrimary : colors.text }]}>{label}</Text>
    </Pressable>
  );
}

export function Loading({ label }: { label: string }) {
  const colors = useColors();
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} style={styles.center}>
      <ActivityIndicator color={colors.primary} />
    </View>
  );
}

export function Problem({ error, onRetry }: { error: Error; onRetry: () => void }) {
  return (
    <Card accessibilityRole="alert">
      <AppText kind="heading">This could not be loaded</AppText>
      <AppText tone="muted">{error.message}</AppText>
      <Button label="Try again" onPress={onRetry} />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 8 },
  button: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    overflow: 'hidden',
  },
  buttonText: { fontSize: 16, fontWeight: '600' },
  pressed: { opacity: 0.65 },
  center: { minHeight: 96, alignItems: 'center', justifyContent: 'center' },
});
