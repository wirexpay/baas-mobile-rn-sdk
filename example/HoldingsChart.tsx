/**
 * The investment account as bars of USD value: each holding, largest first, then the cash. It draws `account()`
 * and nothing else, as a partner's app can.
 */
import React from 'react';
import {StyleSheet, Text, View} from 'react-native';

import type {TradeAccount} from '@wirexapp/mobile-sdk';

import {T} from './theme';
import {holdingsBars, holdingsNote, showUsd} from './tradeIdentity';

export default function HoldingsChart({account}: {account: TradeAccount}): React.JSX.Element {
  const bars = holdingsBars(account.holdings, account.cash);
  const largest = bars.reduce<bigint>((max, bar) => (bar.cents !== null && bar.cents > max ? bar.cents : max), 0n);
  const note = holdingsNote(bars);
  if (note !== null || largest === 0n) return <Text style={styles.hint}>{note ?? 'no holdings and no cash yet'}</Text>;
  return (
    <View style={styles.chart}>
      {bars.map((bar) => {
        // Display only: a share of the widest bar, in whole per mille.
        const share = bar.cents === null ? 0 : Number((bar.cents * 1000n) / largest) / 10;
        const value = showUsd(bar.cents);
        return (
          <View key={bar.name} style={styles.row} accessible accessibilityLabel={`${bar.name} ${value}`}>
            <Text style={styles.name}>{bar.name}</Text>
            <View style={styles.track}>
              <View style={[styles.fill, {width: `${share}%`}]} />
            </View>
            <Text style={styles.value}>{value}</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  chart: {gap: 6, borderTopWidth: 1, borderTopColor: T.border, paddingTop: 10},
  row: {flexDirection: 'row', alignItems: 'center', gap: 8},
  name: {width: 64, fontSize: 12, color: T.textDim},
  track: {flex: 1, height: 10, borderRadius: 5, backgroundColor: T.border, overflow: 'hidden'},
  fill: {height: 10, borderRadius: 5, backgroundColor: T.accent},
  value: {width: 96, fontSize: 12, color: T.textDim, textAlign: 'right'},
  hint: {fontSize: 12, color: T.textFaint, marginTop: 1},
});
