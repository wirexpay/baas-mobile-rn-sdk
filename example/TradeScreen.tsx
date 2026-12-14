/**
 * Trade — a stock or coin trade through the SDK's `Trade` surface, signed with the test user's key.
 * The panels, buttons and wording match the iOS, Android and Flutter examples. A full trade runs on
 * production only, and the example refuses one worth more than 10 USD there. With a pasted bearer and
 * no key the screen reads only.
 */
import React, {useCallback, useEffect, useReducer, useRef, useState} from 'react';
import {ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View} from 'react-native';

import type {
  TradeAccount,
  TradeCatalogItem,
  TradeMarket,
  TradeOpenOrder,
  TradeOrder,
  TradeQuote,
  TradeSide,
  TradeStepEvent,
} from '@wirexapp/mobile-sdk';

import {diag} from './diagLog';
import {getSettings, onConfigChange} from './exampleConfig';
import HoldingsChart from './HoldingsChart';
import {loadHistory, loadPrices, marketSymbol, showChange, showPrice, type CatalogPrices, type MarketPrice, type PricePoint} from './marketData';
import {OpenOrdersRefresh} from './openOrdersRefresh';

type ChartState = {symbol: string; points?: PricePoint[]; line?: string};
import PriceChart from './PriceChart';
import {radius, T} from './theme';
import {checkBuyAmount, checkResume, checkTerms, shortId, typedAmount} from './tradeGuards';
import {identitySummary, READ_ONLY} from './tradeIdentity';
import {buildExampleTrade, currentIdentity, marketRequest, tradeKey, type BuiltTrade} from './tradeSdk';
import {errorLine, quoteForResume, showTime, showUnits, stepLogLine} from './tradeView';

type StepRow = {step: string; state: string; status?: string; reason?: string};
type Panel = 'account' | 'catalog' | 'market' | 'quote' | 'trade';

/** `isShown`: the screen is the one on top. The open orders read by themselves only while it is. */
export default function TradeScreen({isShown = true}: {isShown?: boolean}): React.JSX.Element {
  const built = useRef<BuiltTrade>(buildExampleTrade());
  const [, force] = useReducer((n: number) => n + 1, 0);
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Panel, string>>>({});
  const [account, setAccount] = useState<TradeAccount | null>(null);
  const [catalog, setCatalog] = useState<TradeCatalogItem[] | null>(null);
  const [prices, setPrices] = useState<Map<string, MarketPrice> | null>(null);
  const [chart, setChart] = useState<ChartState | null>(null);
  const [catalogMarket, setCatalogMarket] = useState<TradeMarket>('stock');
  const [market, setMarket] = useState<TradeMarket>('stock');
  const [side, setSide] = useState<TradeSide>('buy');
  const [symbol, setSymbol] = useState('');
  const [amount, setAmount] = useState('');
  const [quote, setQuote] = useState<TradeQuote | null>(null);
  const [steps, setSteps] = useState<StepRow[]>([]);
  const [order, setOrder] = useState<TradeOrder | null>(null);
  const [openOrders, setOpenOrders] = useState<TradeOpenOrder[] | null>(null);
  // The open orders' own state: they read while another call runs, one read at a time.
  const [orders] = useState(() => new OpenOrdersRefresh());
  const [ordersLoading, setOrdersLoading] = useState(false);
  // The last read of the open orders: how many and when, or why it failed.
  const [ordersLine, setOrdersLine] = useState<{text: string; failed: boolean} | null>(null);
  // Moves on each new Trade, so a call or a read that started before it shows nothing.
  const epoch = useRef(0);
  // The screen's one call at a time, read at once: the busy state lags a render behind.
  const busyRef = useRef(false);
  // Execute or Resume runs: the list reads on its timer even before it shows the order.
  const trading = useRef(false);

  // One Trade per environment, chain and key address; anything shown for the old one goes with it.
  useEffect(
    () =>
      onConfigChange(() => {
        if (tradeKey() === built.current.key) return;
        built.current = buildExampleTrade();
        diag('sdk', `trade: rebuilt${built.current.error ? ' (not ready)' : ''}`);
        force();
        setErrors({});
        setAccount(null);
        setCatalog(null);
        setPrices(null);
        setChart(null);
        setQuote(null);
        setSteps([]);
        setOrder(null);
        setOpenOrders(null);
        orders.reset();
        epoch.current += 1;
        setOrdersLine(null);
      }),
    [orders],
  );

  // Reads the open orders once, apart from the screen's one call at a time: one read at a time, and one more after
  // it when something asked while it ran. A failed read keeps the list as it was. `manual` is the tap: it logs even
  // a line that did not change, and shows why there is no trade.
  const readOrders = useCallback(
    (manual = false): void => {
      if (manual) diag('tap', 'Load open orders');
      const current = built.current.trade;
      if (!current) {
        // No trade yet: the lines above say which field is missing, so only the tap shows it here.
        if (manual) setOrdersLine({text: built.current.error ?? 'no trade', failed: true});
        return;
      }
      if (!orders.begin()) return;
      const at = epoch.current;
      setOrdersLoading(true);
      const read = async (): Promise<void> => {
        let listed: number | null = null;
        try {
          const open = await current.openOrders();
          if (at === epoch.current) {
            listed = open.length;
            const logged = orders.logLine(
              `trade: ${open.length} open orders${open.map((o) => `; ${shortId(o.orderId)} ${o.side} ${o.status} next ${o.nextStep ?? '-'}`).join('')}`,
              manual,
            );
            if (logged) diag('sdk', logged);
            setOpenOrders(open);
            setOrdersLine({text: OpenOrdersRefresh.readLine(open.length, new Date()), failed: false});
          }
        } catch (e) {
          // The line is made here: Hermes cannot read the catch variable from a state updater that runs later.
          const reason = errorLine(e);
          const logged = orders.logLine(`trade: open orders failed: ${reason}`, manual);
          if (logged) diag('err', logged);
          if (at === epoch.current) setOrdersLine({text: `${reason} · ${OpenOrdersRefresh.clock(new Date())}`, failed: true});
        }
        const again = orders.end(listed);
        setOrdersLoading(false);
        if (again) readOrders();
      };
      void read();
    },
    [orders],
  );

  // The screen on top reads its open orders now, then on a timer while a read is due.
  useEffect(() => {
    if (!isShown) return;
    readOrders();
    const timer = setInterval(() => {
      if (orders.isDue(trading.current)) readOrders();
    }, OpenOrdersRefresh.intervalMs);
    return () => clearInterval(timer);
  }, [isShown, orders, readOrders]);

  const {trade, environment} = built.current;
  // SECURITY: the cap reads the environment and the chain the Trade in use was built for.
  const amountRefusal = checkBuyAmount(environment, side, typedAmount(amount), built.current.chainId);
  const quoteRefusal = quote ? checkTerms(environment, quote, built.current.chainId) : null;

  // One call at a time. `live` turns false when the Config builds another Trade: the call's result, steps and error
  // then go to the log only, so nothing of the old Trade shows under the new identity. The screen stays busy until the
  // call ends, so no other call starts on the new Trade while the old one still runs.
  const run = useCallback(async (panel: Panel, label: string, call: (live: () => boolean) => Promise<void>): Promise<void> => {
    if (busyRef.current) return;
    const at = epoch.current;
    const live = (): boolean => at === epoch.current;
    busyRef.current = true;
    diag('tap', label);
    diag('sdk', `trade: ${label} started`);
    setBusy(label);
    setErrors((prev) => ({...prev, [panel]: undefined}));
    try {
      await call(live);
      diag('sdk', live() ? `trade: ${label} done` : `trade: ${label} done after a Config change, not shown`);
    } catch (e) {
      // The line is made here: Hermes cannot read the catch variable from a state updater that runs later.
      const line = errorLine(e);
      // The whole line, as the panel shows it: reason, step, route and HTTP status. It carries no key and no token.
      diag('err', `trade: ${label} failed: ${line}`);
      if (live()) setErrors((prev) => ({...prev, [panel]: line}));
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }, []);

  const stepsFor = useCallback(
    (live: () => boolean) => (event: TradeStepEvent) => {
      diag('sdk', stepLogLine(event));
      if (!live()) return;
      setSteps((prev) => {
        const row = {step: event.step, state: event.state, status: event.status, reason: event.reason};
        const at = prev.findIndex((r) => r.step === event.step);
        return at < 0 ? [...prev, row] : prev.map((r, i) => (i === at ? row : r));
      });
      // A step of an order moves the order on: the list reads it again.
      if (event.orderId) readOrders();
    },
    [readOrders],
  );

  // Execute or Resume, with the open orders on their timer while it runs, and read once more when it ends.
  const whileTrading = useCallback(
    async (call: () => Promise<void>): Promise<void> => {
      trading.current = true;
      try {
        await call();
      } finally {
        trading.current = false;
        readOrders();
      }
    },
    [readOrders],
  );

  // A pasted bearer with no key reads only: anything that signs is refused before the SDK is asked.
  const refuseReadOnly = (panel: Panel): boolean => {
    if (!currentIdentity().readOnly) return false;
    setErrors((prev) => ({...prev, [panel]: READ_ONLY}));
    return true;
  };

  const readAccount = () =>
    run('account', 'Read account', async (live) => {
      const read = await trade!.account();
      const cash = read.cash ? showUnits(read.cash.units, read.cash.decimals) : 'none';
      diag('sdk', `trade: account chain ${read.chainId}, set up ${read.isSetUp ? 'yes' : 'no'}, ${read.holdings.length} holdings, cash ${cash}`);
      if (live()) setAccount(read);
    });
  const setUp = () =>
    refuseReadOnly('account') ||
    run('account', 'Set up account', async (live) => {
      setSteps([]);
      const made = await trade!.setUpAccount({onStep: stepsFor(live)});
      if (live()) setAccount(made);
    });
  const loadCatalog = () =>
    run('catalog', 'Load catalog', async (live) => {
      // The Trade in use when the call starts: its host and bearer read the prices too.
      const current = built.current;
      setPrices(null);
      setChart(null);
      setErrors((prev) => ({...prev, market: undefined}));
      const items = await trade!.catalog();
      if (!live()) return;
      setCatalog(items);
      setCatalogMarket(items.some((item) => item.market === 'stock') ? 'stock' : 'coin');
      // Prices are not part of the SDK: a failed read, or no BaaS API URL to read from, leaves the catalog as it is
      // and says which read failed.
      diag('sdk', 'market: prices started');
      let found: CatalogPrices;
      try {
        found = await loadPrices(await marketRequest(current), items);
      } catch (e) {
        found = {prices: new Map(), problems: [errorLine(e)]};
      }
      if (!live()) return;
      setPrices(found.prices);
      const priced = [...found.prices.values()].filter((p) => p.price !== null).length;
      diag(found.problems.length ? 'err' : 'sdk', `market: prices for ${priced} of ${items.length}${found.problems.length ? `, ${found.problems.length} read(s) failed` : ''}`);
      if (found.problems.length) setErrors((prev) => ({...prev, market: `prices: ${found.problems.join(' · ')}`}));
    });
  const getQuote = () =>
    run('quote', 'Get quote', async (live) => {
      setQuote(null);
      // A decimal comma reads as a dot: the SDK takes only `0.02`.
      const typed = amount.trim();
      const text = typedAmount(typed);
      if (text !== typed) diag('app', `trade: amount "${typed}" read as ${text}`);
      diag('sdk', `trade: quote ask ${market} ${side} ${symbol.trim()} amount ${text}`);
      const made = await trade!.quote({market, side, symbol: symbol.trim(), amount: text});
      diag(
        'sdk',
        `trade: quote order ${shortId(made.orderId)} in ${made.amountIn}/${made.tokenInDecimals} out ${made.estimatedAmountOut} ` +
          `min ${made.minimumAmountOut}/${made.tokenOutDecimals} fee ${made.feeAmount} transfer ${made.transferFee ?? '-'} ` +
          `${made.executionMethod} until ${made.validUntil}`,
      );
      if (live()) setQuote(made);
    });
  const execute = () =>
    refuseReadOnly('trade') ||
    run('trade', 'Execute', async (live) => {
      // SECURITY: checked again at the moment of sending, whatever the buttons showed, for the environment and chain
      // of the Trade in use, with Circle's largest fee reserved on Arc.
      const refusal = checkTerms(built.current.environment, quote!, built.current.chainId);
      if (refusal) throw new Error(refusal);
      await whileTrading(async () => {
        setSteps([]);
        setOrder(null);
        const made = await trade!.execute(quote!, {onStep: stepsFor(live)});
        if (live()) setOrder(made);
      });
    });
  const resume = (open: TradeOpenOrder) =>
    refuseReadOnly('trade') ||
    run('trade', 'Resume', async (live) => {
      // SECURITY: the cap of Execute, on the terms of the quote that made the order when this run holds it, with
      // Circle's largest fee reserved while an Arc funding is ahead (see checkResume).
      const held = quoteForResume(open, quote);
      const refusal = checkResume(built.current.environment, open, held, built.current.chainId);
      if (refusal) throw new Error(refusal);
      await whileTrading(async () => {
        setSteps([]);
        setOrder(null);
        const made = await trade!.resume(open.orderId, held, {onStep: stepsFor(live)});
        if (live()) setOrder(made);
      });
    });

  const pickSymbol = (item: TradeCatalogItem) => {
    // While a call runs the rows wait: a chart call would end the screen's busy state before that call ends.
    if (busyRef.current) return;
    diag('tap', `catalog ${item.market} symbol`);
    setMarket(item.market);
    setSymbol(item.symbol);
    setQuote(null);
    const price = prices?.get(marketSymbol(item.symbol));
    if (!prices) return setChart(null);
    if (!price || price.id === null) return setChart({symbol: item.symbol, line: `no market data for ${item.symbol}`});
    const {id, scale} = price;
    run('market', `Chart ${item.symbol}`, async (live) => {
      const current = built.current;
      setChart({symbol: item.symbol, line: 'loading the chart…'});
      try {
        const points = await loadHistory(await marketRequest(current), id, scale);
        if (live()) setChart({symbol: item.symbol, points});
      } catch (e) {
        const line = `chart: ${errorLine(e)}`;
        if (live()) setChart({symbol: item.symbol, line});
      }
    });
  };

  const isIdle = busy === null && trade !== null;
  const identity = currentIdentity();
  const identityLines = [`environment ${getSettings().environment} · chain ${identity.chainId || '—'}`, ...identitySummary(identity)];

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets>
      <Text style={styles.title}>Trade</Text>
      <Text style={styles.caption}>
        Stocks and coins through the SDK, signed with the owner key from the Config screen. A full trade runs on
        production only, with small real amounts; the example refuses a trade worth more than 10 USD there. A
        pasted bearer with no key reads only.
      </Text>
      <Text style={[styles.hint, styles.top]}>{identityLines.join('\n')}</Text>
      {built.current.error ? <Text style={[styles.hint, styles.error, styles.top]}>{built.current.error}</Text> : null}
      {busy ? <Text style={[styles.hint, styles.top]}>{busy}…</Text> : null}

      <Text style={styles.section}>Account</Text>
      <View style={styles.group}>
        <Text style={styles.hint}>The main account's chain, both addresses, and whether the investment account is ready.</Text>
        <View style={styles.row}>
          <Action label="Read account" isDisabled={!isIdle} onPress={readAccount} />
          <Action label="Set up account" isDisabled={!isIdle} onPress={setUp} />
        </View>
        <ErrorText text={errors.account} />
        {account ? (
          <View style={styles.list}>
            <Line label="Chain" value={String(account.chainId)} />
            <Line label="Main account" value={account.mainAccount} />
            <Line label="Investment account" value={account.investmentAccount ?? '—'} />
            <Line label="Set up" value={account.isSetUp ? 'yes' : 'no'} />
            <Line label="Cash" value={account.cash ? `${showUnits(account.cash.units, account.cash.decimals)} USDC` : '—'} />
            {account.holdings.map((h) => (
              <Line
                key={h.token}
                label={`${h.symbol} (${h.market})`}
                value={`${h.sharesShown ?? showUnits(h.units, h.decimals)}${h.valueCents ? ` · ${h.valueCents} USD` : ''}`}
              />
            ))}
          </View>
        ) : null}
        {account ? <HoldingsChart account={account} /> : null}
      </View>

      <Text style={styles.section}>Catalog</Text>
      <View style={styles.group}>
        <Text style={styles.hint}>
          Stock and coin symbols, with Wirex's price and the 24-hour change. A company with its own tokens lists no
          coins. Tap one to quote it and to see its 30-day chart. The numbers come from the BaaS API (rates, tokens
          and the markets route), not from the SDK.
        </Text>
        <View style={styles.row}>
          <Action label="Load catalog" isDisabled={!isIdle} onPress={loadCatalog} />
        </View>
        <ErrorText text={errors.catalog} />
        {catalog ? (
          <View style={styles.row}>
            {(['stock', 'coin'] as TradeMarket[]).map((m) => (
              <Chip
                key={m}
                label={`${m === 'stock' ? 'stocks' : 'coins'} · ${catalog.filter((item) => item.market === m).length}`}
                isOn={catalogMarket === m}
                onPress={() => { diag('tap', `catalog filter ${m}`); setCatalogMarket(m); }}
              />
            ))}
          </View>
        ) : null}
        <ErrorText text={errors.market} />
        {catalog ? (
          <View style={styles.list}>
            {catalog.length === 0 ? <Text style={styles.hint}>No symbols.</Text> : null}
            {catalog.filter((item) => item.market === catalogMarket).map((item) => {
              const price = prices?.get(marketSymbol(item.symbol)) ?? null;
              const change = price?.change24h ?? null;
              return (
                <View key={`${item.market}:${item.token}`}>
                  <TouchableOpacity
                    style={[styles.symbolRow, item.symbol === symbol && item.market === market ? styles.symbolRowOn : null]}
                    onPress={() => pickSymbol(item)}
                    disabled={!isIdle}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.symbol} ${item.market}`}>
                    <Text style={styles.symbolName}>{item.symbol}</Text>
                    <Text style={styles.symbolMarket}>{item.market}</Text>
                    <Text style={styles.symbolPrice}>{showPrice(price?.price ?? null)}</Text>
                    <Text style={[styles.symbolChange, change === null ? styles.flat : change < 0 ? styles.error : styles.up]}>{showChange(change)}</Text>
                  </TouchableOpacity>
                  {chart?.symbol === item.symbol && chart.points ? <PriceChart symbol={chart.symbol} points={chart.points} /> : null}
                  {chart?.symbol === item.symbol && chart.line ? <Text style={styles.hint}>{chart.line}</Text> : null}
                </View>
              );
            })}
          </View>
        ) : null}
      </View>

      <Text style={styles.section}>Quote</Text>
      <View style={styles.group}>
        <View style={styles.row}>
          {(['stock', 'coin'] as TradeMarket[]).map((m) => (
            <Chip key={m} label={m} isOn={market === m} onPress={() => { diag('tap', `market chip ${m}`); setMarket(m); }} />
          ))}
        </View>
        <View style={styles.row}>
          {(['buy', 'sell'] as TradeSide[]).map((s) => (
            <Chip key={s} label={s} isOn={side === s} onPress={() => { diag('tap', `side chip ${s}`); setSide(s); }} />
          ))}
        </View>
        <Text style={styles.label}>Symbol</Text>
        <TextInput style={styles.input} value={symbol} onChangeText={setSymbol} autoCapitalize="characters" autoCorrect={false} placeholder="from the catalog" placeholderTextColor={T.textFaint} />
        <Text style={styles.label}>Amount</Text>
        <Text style={styles.hint}>{side === 'buy' ? 'USD to spend' : 'Tokens to sell'}</Text>
        <TextInput style={styles.input} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" autoCorrect={false} placeholderTextColor={T.textFaint} />
        <ErrorText text={amountRefusal ?? undefined} />
        <View style={styles.row}>
          <Action label="Get quote" isDisabled={!isIdle || amountRefusal !== null} onPress={getQuote} />
        </View>
        <ErrorText text={errors.quote} />
        {quote ? (
          <View style={styles.list}>
            <Line label="Order" value={quote.orderId} />
            <Line label="Trade" value={`${quote.side} ${quote.symbol} (${quote.market}, ${quote.executionMethod})`} />
            <Line label="Amount in" value={showUnits(quote.amountIn, quote.tokenInDecimals)} />
            <Line label="Estimated out" value={showUnits(quote.estimatedAmountOut, quote.tokenOutDecimals)} />
            <Line label="Minimum out" value={showUnits(quote.minimumAmountOut, quote.tokenOutDecimals)} />
            {quote.estimatedShares ? <Line label="Estimated shares" value={showUnits(quote.estimatedShares, quote.side === 'buy' ? quote.tokenOutDecimals : quote.tokenInDecimals)} /> : null}
            <Line label="Fee (base units)" value={quote.feeAmount} />
            <Line label="Transfer fee" value={quote.transferFee ? `${showUnits(quote.transferFee, 6)} USDC` : '—'} />
            <Line label="Sign by" value={showTime(quote.signBy)} />
            <Line label="Valid until" value={showTime(quote.validUntil)} />
          </View>
        ) : null}
        <ErrorText text={quoteRefusal ?? undefined} />
      </View>

      <Text style={styles.section}>Trade</Text>
      <View style={styles.group}>
        <Text style={styles.hint}>Every step and its status, until the order ends.</Text>
        <View style={styles.row}>
          <Action label="Execute" isDisabled={!isIdle || !quote || quoteRefusal !== null} onPress={execute} />
        </View>
        {steps.length ? (
          <View style={styles.list}>
            {steps.map((s) => (
              <Line key={s.step} label={s.step} value={[s.state, s.status, s.reason].filter(Boolean).join(' · ')} />
            ))}
          </View>
        ) : null}
        <ErrorText text={errors.trade} />
        {order ? <OrderLines order={order} /> : null}
      </View>

      <Text style={styles.section}>Open orders</Text>
      <View style={styles.group}>
        <Text style={styles.hint}>
          Orders that have not ended, to carry on after the app is killed. An ended order is not listed. The list reads
          by itself: when the screen opens, at each step of Execute or Resume, when they end, and every{' '}
          {OpenOrdersRefresh.intervalMs / 1000} seconds while it shows an order or a trade runs.
        </Text>
        <View style={styles.row}>
          {/* Not held by the screen's one call at a time: it reads while Execute or Resume runs. */}
          <Action label="Load open orders" isDisabled={trade === null || ordersLoading} onPress={() => readOrders(true)} />
        </View>
        {ordersLine ? <Text style={[styles.hint, ordersLine.failed && styles.error]}>{ordersLine.text}</Text> : null}
        {openOrders?.map((open) => {
          const refusal = checkResume(environment, open, quoteForResume(open, quote), built.current.chainId);
          return (
            <View key={open.orderId} style={styles.list}>
              <Line label="Order" value={open.orderId} />
              <Line label="Trade" value={`${open.side} (${open.market}) · ${open.status}`} />
              <Line label="Next step" value={open.nextStep ?? '—'} />
              <Line label="Created" value={showTime(open.createdAt)} />
              <ErrorText text={refusal ?? undefined} />
              <View style={styles.row}>
                <Action label="Resume" isDisabled={!isIdle || refusal !== null || open.nextStep === null} onPress={() => resume(open)} />
              </View>
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

function OrderLines({order}: {order: TradeOrder}): React.JSX.Element {
  return (
    <View style={styles.list}>
      <Line label="Order" value={order.orderId} />
      <Line label="Status" value={`${order.status}${order.statusReason ? ` · ${order.statusReason}` : ''}`} />
      <Line label="Amount in" value={showUnits(order.amountIn, order.tokenInDecimals)} />
      <Line label="Amount out" value={showUnits(order.amountOut, order.tokenOutDecimals)} />
      <Line label="Refunded" value={showUnits(order.refundedAmount, order.tokenInDecimals)} />
      {order.shares ? <Line label="Shares" value={order.shares} /> : null}
      <Line label="Transaction" value={order.transactionHash ?? '—'} />
      <Line label="Created" value={showTime(order.createdAt)} />
      <Line label="Updated" value={showTime(order.updatedAt)} />
    </View>
  );
}

function Line({label, value}: {label: string; value: string}): React.JSX.Element {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue} selectable>{value}</Text>
    </View>
  );
}

function ErrorText({text}: {text?: string}): React.JSX.Element | null {
  return text ? <Text style={[styles.hint, styles.error]}>{text}</Text> : null;
}

function Action({label, isDisabled, onPress}: {label: string; isDisabled: boolean; onPress: () => void}): React.JSX.Element {
  return (
    <TouchableOpacity style={[styles.action, isDisabled && styles.disabled]} disabled={isDisabled} onPress={onPress} activeOpacity={0.85}>
      <Text style={styles.actionText}>{label}</Text>
    </TouchableOpacity>
  );
}

function Chip({label, isOn, onPress}: {label: string; isOn: boolean; onPress: () => void}): React.JSX.Element {
  return (
    <TouchableOpacity style={[styles.chip, isOn && styles.chipOn]} onPress={onPress} activeOpacity={0.85}>
      <Text style={[styles.chipText, isOn && styles.chipTextOn]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: T.bg},
  content: {padding: 16, paddingBottom: 48},
  title: {fontSize: 24, fontWeight: '800', color: T.text},
  caption: {fontSize: 13, color: T.textDim, marginTop: 6, lineHeight: 18},
  section: {fontSize: 12, fontWeight: '800', color: T.textFaint, marginTop: 22, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.8},
  group: {backgroundColor: T.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: T.border, padding: 14, gap: 12},
  row: {flexDirection: 'row', flexWrap: 'wrap', gap: 10},
  list: {gap: 6, borderTopWidth: 1, borderTopColor: T.border, paddingTop: 10},
  line: {flexDirection: 'row', gap: 10},
  lineLabel: {width: 130, fontSize: 12, color: T.textFaint},
  lineValue: {flex: 1, fontSize: 12, color: T.text},
  label: {fontSize: 14, fontWeight: '700', color: T.text},
  hint: {fontSize: 12, color: T.textFaint, marginTop: 1},
  top: {marginTop: 10},
  error: {color: T.pink},
  up: {color: T.green},
  flat: {color: T.textFaint},
  symbolRow: {flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9, paddingHorizontal: 8, borderRadius: radius.sm},
  symbolRowOn: {backgroundColor: T.surfaceAlt},
  symbolName: {width: 72, fontSize: 14, fontWeight: '700', color: T.text},
  symbolMarket: {width: 44, fontSize: 12, color: T.textFaint},
  symbolPrice: {flex: 1, fontSize: 13, color: T.text, textAlign: 'right'},
  symbolChange: {width: 64, fontSize: 12, textAlign: 'right'},
  input: {borderWidth: 1, borderColor: T.border, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 11, fontSize: 15, color: T.text, backgroundColor: T.surfaceAlt},
  chip: {paddingVertical: 10, paddingHorizontal: 20, borderRadius: radius.pill, borderWidth: 1, borderColor: T.border, backgroundColor: T.surface},
  chipOn: {backgroundColor: T.accent, borderColor: T.accent},
  chipText: {color: T.textDim, fontWeight: '700'},
  chipTextOn: {color: T.onAccent},
  action: {paddingVertical: 11, paddingHorizontal: 20, borderRadius: radius.md, backgroundColor: T.accent},
  actionText: {color: T.onAccent, fontWeight: '800'},
  disabled: {opacity: 0.5},
});
