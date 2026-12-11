/**
 * A line through the daily closes of one symbol, with the low, the high and the change over the period. The
 * line is made of short rotated views, so the example needs no drawing library.
 */
import React, {useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';

import {CHART_DAYS, chartSummary, showChange, showPrice, type PricePoint} from './marketData';
import {T} from './theme';

const HEIGHT = 120;
const LINE = 2;

export default function PriceChart({symbol, points}: {symbol: string; points: PricePoint[]}): React.JSX.Element {
  const [width, setWidth] = useState(0);
  const summary = chartSummary(points);
  if (!summary) return <Text style={styles.hint}>{`No price history for ${symbol}.`}</Text>;
  const color = summary.changePct !== null && summary.changePct < 0 ? T.pink : T.green;
  const span = summary.high - summary.low || 1;
  const at = (index: number) => ({
    x: (index / (points.length - 1)) * width,
    y: HEIGHT - ((points[index].close - summary.low) / span) * HEIGHT,
  });
  return (
    <View style={styles.chart} accessible accessibilityLabel={`${symbol} ${CHART_DAYS} days ${showChange(summary.changePct)}`}>
      <Text style={styles.title}>{`${symbol} · ${CHART_DAYS} days · ${showChange(summary.changePct)}`}</Text>
      <View style={styles.plot} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {width > 0
          ? points.slice(1).map((_, i) => {
              const a = at(i);
              const b = at(i + 1);
              const length = Math.hypot(b.x - a.x, b.y - a.y);
              const angle = Math.atan2(b.y - a.y, b.x - a.x);
              return (
                <View
                  key={i}
                  style={[
                    styles.segment,
                    {
                      backgroundColor: color,
                      width: length,
                      left: (a.x + b.x) / 2 - length / 2,
                      top: (a.y + b.y) / 2 - LINE / 2,
                      transform: [{rotate: `${angle}rad`}],
                    },
                  ]}
                />
              );
            })
          : null}
      </View>
      <View style={styles.legend}>
        <Text style={styles.hint}>{`low ${showPrice(summary.low)}`}</Text>
        <Text style={styles.hint}>{`high ${showPrice(summary.high)}`}</Text>
        <Text style={styles.hint}>{`last ${showPrice(summary.last)}`}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chart: {gap: 8, borderTopWidth: 1, borderTopColor: T.border, paddingTop: 10},
  title: {fontSize: 13, fontWeight: '700', color: T.text},
  plot: {height: HEIGHT, marginVertical: 4},
  segment: {position: 'absolute', height: LINE, borderRadius: LINE / 2},
  legend: {flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6},
  hint: {fontSize: 12, color: T.textFaint},
});
