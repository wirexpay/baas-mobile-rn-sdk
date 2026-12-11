/**
 * Wirex Mobile SDK — React Native example.
 *
 * One binary that exercises every surface (Reveal, Collect, 3DS step-up, Wallet top-up) against any
 * partner's data: type the parameters and credentials on the Config screen and each screen reads them live.
 * Nothing is hard-coded and nothing is persisted — see PARTNER-CONFIG.md.
 */
import React, {useEffect, useReducer, useState} from 'react';
import {AppState, BackHandler, Keyboard, Linking, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {SafeAreaProvider, SafeAreaView} from 'react-native-safe-area-context';

import AppearanceScreen from './AppearanceScreen';
import CollectScreen from './CollectScreen';
import CryptoScreen from './CryptoScreen';
import ConfigScreen from './ConfigScreen';
import {describeError, diag, diagHeader} from './diagLog';
import {applySeedLink, getSettings, onAppearanceChange, onConfigChange} from './exampleConfig';
import RevealScreen from './RevealScreen';
import {radius, T} from './theme';
import ThreeDSScreen from './ThreeDSScreen';
import TradeScreen from './TradeScreen';
import WalletScreen from './WalletScreen';

/**
 * The first screen lists every screen in three groups, with a line on what each one shows. A list, not a tab
 * bar: eight tabs do not fit across a phone.
 */
const GROUPS = [
  {title: 'Setup', screens: [{name: 'Config', detail: 'Environment, bearer, owner key, seed link'}]},
  {
    title: 'Cards',
    screens: [
      {name: 'Reveal', detail: 'Card details in protected rows'},
      {name: 'Collect', detail: "A card typed into the SDK's form"},
      {name: '3DS', detail: 'A 3-D Secure step-up'},
      {name: 'Wallet', detail: 'Top-up through the hosted checkout'},
      {name: 'Appearance', detail: 'Colors and fonts of Reveal and Collect'},
    ],
  },
  {
    title: 'Trade and Crypto',
    screens: [
      {name: 'Trade', detail: 'Account, catalog, quote, trade, orders'},
      {name: 'Crypto', detail: 'Balances, sends, deposit addresses'},
    ],
  },
] as const;
type Screen = (typeof GROUPS)[number]['screens'][number]['name'];

export default function App(): React.JSX.Element {
  // Null shows the list.
  const [screen, setScreen] = useState<Screen | null>(null);
  const [, force] = useReducer((n: number) => n + 1, 0);
  // Re-render the whole tree on either channel: a config change so the panes re-read their inputs, an
  // appearance change so the Reveal / Collect field views re-read the token map they draw with.
  useEffect(() => {
    const offConfig = onConfigChange(force);
    const offAppearance = onAppearanceChange(force);
    return () => {
      offConfig();
      offAppearance();
    };
  }, []);

  // A `wirexqa://seed?d=<base64url(JSON)>` deep link prefills the Config, so a test device is set up
  // without typing — any parameter but the owner key, the bearer included (see `applySeedLink`).
  // The Config screen has a field for the same link, for a device where opening it is awkward.
  useEffect(() => {
    Linking.getInitialURL().then(
      (url) => (url ? applySeedLink(url, 'url') : diag('link', 'initial url: none')),
      (e) => diag('err', `getInitialURL failed: ${describeError(e)}`),
    );
    const sub = Linking.addEventListener('url', (e) => applySeedLink(e.url, 'url'));
    return () => sub.remove();
  }, []);

  // The diagnostic log (Config screen, bottom): what this process is, then every foreground/background
  // change and every keyboard show/hide, so a report reads like the run it describes.
  useEffect(() => {
    diagHeader().then((header) => diag('app', `launch\n${header}`), (e) => diag('err', `header failed: ${describeError(e)}`));
    const state = AppState.addEventListener('change', (next) => diag('app', `state → ${next}`));
    const shown = Keyboard.addListener('keyboardDidShow', (e) => diag('kbd', `shown height=${Math.round(e.endCoordinates.height)}`));
    const hidden = Keyboard.addListener('keyboardDidHide', () => diag('kbd', 'hidden'));
    return () => {
      state.remove();
      shown.remove();
      hidden.remove();
    };
  }, []);
  // Android's back button returns from a screen to the list. On the list it leaves the app as usual.
  useEffect(() => {
    if (screen === null) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      diag('tap', `back from ${screen}`);
      setScreen(null);
      return true;
    });
    return () => sub.remove();
  }, [screen]);

  const open = (name: Screen | null): void => {
    diag('tap', name === null ? 'back to the list' : `screen ${name}`);
    Keyboard.dismiss();
    setScreen(name);
  };
  const env = getSettings().environment;

  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" backgroundColor={T.bg} />
      <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
        <View style={styles.header}>
          {screen === null ? (
            <View style={styles.brandRow}>
              <View style={styles.logoDot} />
              <Text style={styles.brand}>
                Wirex <Text style={styles.brandThin}>Mobile SDK</Text>
              </Text>
            </View>
          ) : (
            <TouchableOpacity style={styles.brandRow} onPress={() => open(null)} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Back">
              <Text style={styles.back}>‹</Text>
              <Text style={styles.brand}>{screen}</Text>
            </TouchableOpacity>
          )}
          <View style={[styles.envBadge, env === 'production' ? styles.envProd : styles.envTest]}>
            <Text style={styles.envText}>{env}</Text>
          </View>
        </View>

        {/* Each screen stays mounted, so a session or a typed value survives a return to the list — except
            3DS: its challenge view keeps the WINDOW capture-protected while attached, which would blank every
            other screen's screenshots after a step-up, so that pane unmounts (and destroys its session) when
            it is not the one shown. A hidden pane is `display: 'none'`: on Android that makes a hidden card
            form GONE in the view tree, and the SDK drops FLAG_SECURE. With `opacity: 0` the form stayed
            visible to Android, so the whole app recorded black once Collect was configured. */}
        <View style={styles.body}>
          <Pane show={screen === 'Config'}><ConfigScreen isShown={screen === 'Config'} /></Pane>
          <Pane show={screen === 'Reveal'}><RevealScreen /></Pane>
          <Pane show={screen === 'Collect'}><CollectScreen /></Pane>
          <Pane show={screen === '3DS'}>{screen === '3DS' ? <ThreeDSScreen /> : null}</Pane>
          <Pane show={screen === 'Wallet'}><WalletScreen /></Pane>
          <Pane show={screen === 'Trade'}><TradeScreen isShown={screen === 'Trade'} /></Pane>
          <Pane show={screen === 'Crypto'}><CryptoScreen /></Pane>
          <Pane show={screen === 'Appearance'}><AppearanceScreen /></Pane>
          <Pane show={screen === null}>
            <ScrollView contentContainerStyle={styles.list}>
              {GROUPS.map((group) => (
                <View key={group.title}>
                  <Text style={styles.groupTitle}>{group.title}</Text>
                  <View style={styles.group}>
                    {group.screens.map((item, index) => (
                      <TouchableOpacity
                        key={item.name}
                        style={[styles.row, index > 0 && styles.rowDivider]}
                        onPress={() => open(item.name)}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityLabel={item.name}>
                        <View style={styles.rowText}>
                          <Text style={styles.rowTitle}>{item.name}</Text>
                          <Text style={styles.rowDetail}>{item.detail}</Text>
                        </View>
                        <Text style={styles.chevron}>›</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              ))}
            </ScrollView>
          </Pane>
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

/** A hidden pane stays mounted, under the shown one, and leaves the accessibility tree. */
function Pane({show, children}: {show: boolean; children: React.ReactNode}): React.JSX.Element {
  return (
    <View
      style={show ? styles.pane : styles.paneHidden}
      accessibilityElementsHidden={!show}
      importantForAccessibility={show ? 'auto' : 'no-hide-descendants'}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: T.bg},
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 14,
  },
  brandRow: {flexDirection: 'row', alignItems: 'center', gap: 10},
  logoDot: {width: 26, height: 26, borderRadius: 8, backgroundColor: T.accent},
  brand: {color: T.text, fontSize: 20, fontWeight: '800', letterSpacing: 0.2},
  brandThin: {color: T.textDim, fontWeight: '600'},
  envBadge: {paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999},
  envTest: {backgroundColor: '#5753EA22', borderWidth: 1, borderColor: T.accent},
  envProd: {backgroundColor: '#3CC65E22', borderWidth: 1, borderColor: T.green},
  envText: {color: T.text, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5},
  back: {color: T.text, fontSize: 30, lineHeight: 30, fontWeight: '400', marginRight: -2},
  body: {flex: 1},
  pane: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0},
  paneHidden: {display: 'none'},
  list: {paddingHorizontal: 16, paddingBottom: 24},
  groupTitle: {color: T.textDim, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 14, marginBottom: 8, marginLeft: 4},
  group: {backgroundColor: T.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: T.border, overflow: 'hidden'},
  row: {flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 16},
  rowDivider: {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: T.border},
  rowText: {flex: 1},
  rowTitle: {color: T.text, fontSize: 16, fontWeight: '700'},
  rowDetail: {color: T.textDim, fontSize: 13, marginTop: 2},
  chevron: {color: T.textFaint, fontSize: 24, marginLeft: 8},
});
