import { type Answer, chartsFor, describeFilter, describeRange, describeSpec } from '@tallyboard/core';
import { useAsk, usePersonKey } from '@tallyboard/core/react';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { ChartCard } from '@/components/chart-card';
import { AppText, Button, Problem } from '@/components/ui';
import { layout, useColors } from '@/lib/theme';

const EXAMPLES = ['Top 5 stores by revenue last quarter', 'Why did sales drop in Texas in August?', 'Black Friday sales by department'];

/** Says how the question was read, so a wrong reading is noticed before the number is used. */
function reading({ spec }: Answer): string {
  if (!spec) return '';
  return [describeSpec(spec), describeRange(spec.range), ...spec.filters.map(describeFilter)].join(' \u00b7 ');
}

/** The key clears the question of the last person when the account changes. */
export default function AskScreen() {
  return <Ask key={usePersonKey()} />;
}

function Ask() {
  const colors = useColors();
  const ask = useAsk();
  const [text, setText] = useState('');
  const send = (question: string) => {
    const trimmed = question.trim();
    if (trimmed) ask.mutate(trimmed);
  };

  return (
    <KeyboardAvoidingView style={layout.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={layout.content} keyboardShouldPersistTaps="handled">
        <AppText tone="muted">Ask about sales, margin, returns or orders.</AppText>
        <TextInput
          accessibilityLabel="Your question"
          placeholder="For example: weekly returns in Texas"
          placeholderTextColor={colors.muted}
          value={text}
          onChangeText={setText}
          onSubmitEditing={() => send(text)}
          returnKeyType="search"
          maxLength={300}
          autoCorrect={false}
          style={[styles.input, { color: colors.text, backgroundColor: colors.card, borderColor: colors.control }]}
        />
        <Button label={ask.isPending ? 'Reading\u2026' : 'Ask'} isPrimary disabled={ask.isPending} onPress={() => send(text)} />
        {!ask.data && (
          <View style={styles.examples}>
            {EXAMPLES.map((example) => (
              <Button
                key={example}
                label={example}
                onPress={() => {
                  setText(example);
                  send(example);
                }}
              />
            ))}
          </View>
        )}
        {ask.error && <Problem error={ask.error} onRetry={() => send(text)} />}
        {ask.data && (
          <View style={styles.examples} accessibilityLiveRegion="polite">
            <AppText kind="heading">{ask.variables}</AppText>
            {ask.data.spec && <AppText tone="muted">{reading(ask.data)}</AppText>}
            {ask.data.notes.map((note) => (
              <AppText key={note} kind="small" tone="muted">
                {note}
              </AppText>
            ))}
            {ask.data.spec && <ChartCard title={describeSpec(ask.data.spec)} spec={ask.data.spec} chart={chartsFor(ask.data.spec)[0]} />}
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 52, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, fontSize: 16 },
  examples: { gap: 10 },
});
