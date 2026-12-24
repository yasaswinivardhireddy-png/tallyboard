import { formatValue, type Point, type QueryResult, type QuerySpec, toSeries } from '@tallyboard/core';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { type AccessibilityActionEvent, type GestureResponderEvent, type LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { AppText } from '@/components/ui';
import { tick } from '@/lib/haptics';
import { useColors } from '@/lib/theme';

const HEIGHT = 170;
const EDGE = 8;

type Scale = { x: (index: number) => number; y: (value: number) => number };

function createScale(points: readonly Point[], keys: readonly string[], width: number, startsAtZero: boolean): Scale {
  const values = points.flatMap((point) => keys.map((key) => point.values[key] ?? null)).filter((value) => value !== null);
  const low = startsAtZero ? 0 : Math.min(...values);
  const span = Math.max(...values) - low || 1;
  return {
    x: (index) => EDGE + (index / Math.max(points.length - 1, 1)) * (width - 2 * EDGE),
    y: (value) => HEIGHT - EDGE - ((value - low) / span) * (HEIGHT - 2 * EDGE),
  };
}

function pathOf(points: readonly Point[], key: string, { x, y }: Scale): string {
  let isDrawing = false;
  return points
    .map((point, i) => {
      const value = point.values[key];
      if (value === null || value === undefined) {
        isDrawing = false;
        return '';
      }
      const command = isDrawing ? 'L' : 'M';
      isDrawing = true;
      return `${command}${x(i).toFixed(1)} ${y(value).toFixed(1)}`;
    })
    .join('');
}

type Props = { spec: QuerySpec; result: QueryResult; description: string };

/**
 * A line that can be read by dragging a finger over it. A screen reader sees one adjustable control: swiping up and
 * down moves from point to point and reads each value.
 */
export const LineChart = memo(function LineChart({ spec, result, description }: Props) {
  const colors = useColors();
  const [width, setWidth] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const last = useRef<number | null>(null);
  const view = useMemo(() => toSeries(spec, result), [spec, result]);
  const { points, series, format } = view;
  const scale = useMemo(
    () =>
      createScale(
        points,
        series.map((s) => s.key),
        width,
        format !== 'percent',
      ),
    [points, series, width, format],
  );

  const select = useCallback((index: number) => {
    if (index === last.current) return;
    last.current = index;
    setSelected(index);
    tick();
  }, []);

  const read = (event: GestureResponderEvent) => {
    const share = (event.nativeEvent.locationX - EDGE) / Math.max(width - 2 * EDGE, 1);
    select(Math.round(Math.max(0, Math.min(share, 1)) * (points.length - 1)));
  };

  const step = ({ nativeEvent }: AccessibilityActionEvent) => {
    const from = selected ?? points.length - 1;
    select(Math.max(0, Math.min(from + (nativeEvent.actionName === 'increment' ? 1 : -1), points.length - 1)));
  };

  const shown = selected === null ? undefined : points[selected];
  const main = series[0];
  if (!main) return null;
  const reading = (point: Point) =>
    `${point.label}: ${series.map((s) => (series.length > 1 ? `${s.name} ` : '') + formatValue(point.values[s.key], format, true)).join(', ')}`;
  const palette = [colors.primary, colors.bad, colors.good, colors.muted, colors.text];

  return (
    <View>
      <AppText
        kind="small"
        tone={shown ? 'text' : 'muted'}
        style={styles.reading}
        importantForAccessibility="no"
        accessibilityElementsHidden
      >
        {shown ? reading(shown) : 'Drag over the chart to read a value'}
      </AppText>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={description}
        accessibilityValue={{ text: reading(shown ?? (points.at(-1) as Point)) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={step}
        onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        // Lets the page scroll when the finger moves up or down.
        onResponderTerminationRequest={() => true}
        onResponderGrant={read}
        onResponderMove={read}
        style={styles.plot}
      >
        {width > 0 && (
          <Svg width={width} height={HEIGHT} pointerEvents="none">
            {[0.25, 0.5, 0.75].map((share) => (
              <Line
                key={share}
                x1={EDGE}
                x2={width - EDGE}
                y1={HEIGHT * share}
                y2={HEIGHT * share}
                stroke={colors.border}
                strokeWidth={1}
              />
            ))}
            {series.map((s, i) => (
              <Path
                key={s.key}
                d={pathOf(points, s.key, scale)}
                fill="none"
                stroke={s.isPrevious ? colors.muted : (palette[i % palette.length] as string)}
                strokeWidth={s.isPrevious ? 1.5 : 2.5}
                {...(s.isPrevious && { strokeDasharray: '5 5' })}
              />
            ))}
            {shown && selected !== null && (
              <>
                <Line x1={scale.x(selected)} x2={scale.x(selected)} y1={0} y2={HEIGHT} stroke={colors.control} strokeWidth={1} />
                {typeof shown.values[main.key] === 'number' && (
                  <Circle cx={scale.x(selected)} cy={scale.y(shown.values[main.key] as number)} r={5} fill={colors.primary} />
                )}
              </>
            )}
          </Svg>
        )}
      </View>
      <View style={styles.axis} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <AppText kind="small" tone="muted">
          {points[0]?.label}
        </AppText>
        <AppText kind="small" tone="muted">
          {points.at(-1)?.label}
        </AppText>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  reading: { minHeight: 40 },
  plot: { height: HEIGHT },
  axis: { flexDirection: 'row', justifyContent: 'space-between' },
});
