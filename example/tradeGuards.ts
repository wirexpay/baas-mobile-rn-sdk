import type {ExampleEnvironment} from './exampleConfig';

/** The most a trade on `production` may be worth in the example, in cents. */
export const PRODUCTION_CAP_CENTS = 1000n;
const USD_DECIMALS = 6;

/** The fields a trade's worth is read from: a quote's, or an open order's, which has no transfer fee. */
export interface TradeTerms {
  side: 'buy' | 'sell';
  amountIn: string;
  tokenInDecimals: number;
  estimatedAmountOut: string;
  tokenOutDecimals: number;
  transferFee?: string | null;
}

const UNITS = /^\d+$/;
const isDecimals = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 36;

// Base units at `decimals` to cents, rounded up, so a fraction of a cent over the cap still counts.
export const ceilCents = (units: bigint, decimals: number): bigint => {
  const scale = 10n ** BigInt(decimals);
  return (units * 100n + scale - 1n) / scale;
};

export const showCents = (cents: bigint): string => `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`;
const CAP = `Refused: on production the example trades at most ${showCents(PRODUCTION_CAP_CENTS)} USD`;
const overCap = (cents: bigint): string | null => (cents > PRODUCTION_CAP_CENTS ? `${CAP}, and this trade is worth ${showCents(cents)} USD.` : null);
const UNREADABLE = `${CAP}, and this trade's worth cannot be read.`;

/**
 * The typed amount as the SDK and the caps read it: trimmed, and with a decimal comma read as a dot. A keyboard on a
 * comma locale (fr, de, uk) types `0,02`; the SDK takes only `0.02`. Text with a dot, or with more than one comma,
 * stays as typed and is refused as before.
 */
export const typedAmount = (text: string): string => {
  const trimmed = text.trim();
  return !trimmed.includes('.') && trimmed.split(',').length === 2 ? trimmed.replace(',', '.') : trimmed;
};

/** An id's first 8 characters, for a log line. */
export const shortId = (id: string): string => (id.length > 8 ? `${id.slice(0, 8)}…` : id);

/** A buy's USD text at 6 decimals, or null when it is not a plain decimal of at most 6 places. */
export const usdTextToUnits = (text: string): bigint | null => {
  const match = /^(\d+)(?:\.(\d{0,6}))?$/.exec(text.trim());
  if (!match) return null;
  const [, whole, frac = ''] = match;
  return BigInt(whole) * 10n ** BigInt(USD_DECIMALS) + BigInt(frac.padEnd(USD_DECIMALS, '0'));
};

/** A trade's worth in cents, rounded up: a buy spends `amountIn` plus the transfer fee, a sale pays `estimatedAmountOut`. */
export const worthCents = (terms: TradeTerms): bigint | null => {
  if (terms.side === 'buy') {
    const fee = terms.transferFee ?? '0';
    if (!UNITS.test(terms.amountIn) || !UNITS.test(fee) || !isDecimals(terms.tokenInDecimals)) return null;
    return ceilCents(BigInt(terms.amountIn) + BigInt(fee), terms.tokenInDecimals);
  }
  if (terms.side === 'sell') {
    if (!UNITS.test(terms.estimatedAmountOut) || !isDecimals(terms.tokenOutDecimals)) return null;
    return ceilCents(BigInt(terms.estimatedAmountOut), terms.tokenOutDecimals);
  }
  return null;
};

// SECURITY: the cap keeps a production run to a small real amount. It is checked on the typed buy
// amount, on the quote, again at Execute, and on an open order's terms before Resume.

/**
 * The largest fee the SDK lets an Arc buy's funding pay: it refuses a burn whose Circle fee is over 5 USDC. The SDK
 * reads that fee again when it funds the buy, so the quote's `transferFee` is an estimate and bounds nothing.
 */
export const MAX_FUNDING_FEE_UNITS = 5_000_000n;
/** Base, where a buy's funding is a plain transfer with no fee. */
const BASE_CHAIN_ID = 8453;
/** The steps of an open buy before its funding: the funding still takes `amountIn` and, on Arc, Circle's fee. */
const BEFORE_FUNDING = new Set(['store', 'submit', 'fundRequest', 'fundExecute']);

// The SDK reads the chain as a number, so `08453` is Base to it: the cap reads it the same way. A chain that is not a
// number counts as Arc, which reserves the fee.
const onArc = (chainId: string): boolean => Number(chainId.trim()) !== BASE_CHAIN_ID;
const FEE_RESERVE_CENTS = ceilCents(MAX_FUNDING_FEE_UNITS, USD_DECIMALS);
const overCapWithFee = (cents: bigint): string | null =>
  cents > PRODUCTION_CAP_CENTS ? `${CAP}, and this buy can spend ${showCents(cents)} USD with Circle's largest fee on Arc.` : null;

/**
 * The most a trade can spend, in cents: a sale's estimate; a buy's amount, plus, while its funding on Arc is still
 * ahead, the largest fee the SDK accepts instead of the quote's estimate. Null when it cannot be read.
 */
export const ceilingCents = (terms: TradeTerms, chainId: string, fundingAhead: boolean): bigint | null => {
  if (terms.side !== 'buy' || !fundingAhead || !onArc(chainId)) return worthCents(terms);
  if (!UNITS.test(terms.amountIn) || !isDecimals(terms.tokenInDecimals)) return null;
  return ceilCents(BigInt(terms.amountIn), terms.tokenInDecimals) + FEE_RESERVE_CENTS;
};

const checkCeiling = (terms: TradeTerms, chainId: string, fundingAhead: boolean): string | null => {
  const cents = ceilingCents(terms, chainId, fundingAhead);
  if (cents === null) return UNREADABLE;
  const reserved = terms.side === 'buy' && fundingAhead && onArc(chainId);
  return reserved ? overCapWithFee(cents) : overCap(cents);
};

/**
 * Before the quote: a production buy's typed amount, with Circle's largest fee reserved on Arc. A sale's amount is in
 * tokens, so its check waits for the quote.
 */
export const checkBuyAmount = (
  environment: ExampleEnvironment,
  side: 'buy' | 'sell',
  amountText: string,
  chainId: string,
): string | null => {
  if (environment !== 'production' || side !== 'buy' || !amountText.trim()) return null;
  const units = usdTextToUnits(amountText);
  if (units === null) return UNREADABLE;
  const cents = ceilCents(units, USD_DECIMALS);
  return onArc(chainId) ? overCapWithFee(cents + FEE_RESERVE_CENTS) : overCap(cents);
};

/** On a quote, and again at Execute: the funding of a new order is always ahead. */
export const checkTerms = (environment: ExampleEnvironment, terms: TradeTerms, chainId: string): string | null =>
  environment === 'production' ? checkCeiling(terms, chainId, true) : null;

/**
 * Before Resume. An open order carries no transfer fee, so the quote that made the order, when this run holds it,
 * gives the terms. A buy whose funding is still ahead on Arc reserves Circle's largest fee either way; one past its
 * funding paid the fee already.
 */
export const checkResume = (
  environment: ExampleEnvironment,
  order: TradeTerms & {orderId: string; nextStep?: string | null},
  heldQuote: (TradeTerms & {orderId: string}) | null,
  chainId: string,
): string | null => {
  if (environment !== 'production') return null;
  const terms = heldQuote && heldQuote.orderId === order.orderId ? heldQuote : order;
  const fundingAhead = order.side === 'buy' && order.nextStep != null && BEFORE_FUNDING.has(order.nextStep);
  return checkCeiling(terms, chainId, fundingAhead);
};
