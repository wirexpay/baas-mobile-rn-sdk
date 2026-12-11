/**
 * Prices, the 24-hour change and a 30-day chart for the catalog, from the Wirex BaaS API, with the same bearer as
 * the Trade screen. This is NOT part of the SDK: the SDK gives symbols, not prices.
 *
 * - `GET /api/v1/rates`: Wirex's own price of each token, the one a trade uses. A stock's row also carries its
 *   multiplier, the shares one token stands for.
 * - `GET /api/v1/config/tokens` on Base, the chain the SDK's catalog reads: each token's `default_symbol`, the
 *   asset it follows (ABTC follows BTC), and its type.
 * - `GET /api/v1/markets/...`: market data in CoinMarketCap's format.
 *   `v3/cryptocurrency/quotes/latest` gives the 24-hour change, by symbol; `v2/cryptocurrency/ohlcv/historical` the
 *   daily closes, by CoinMarketCap id. The route refuses more than 100 symbols in one request.
 */

export const QUOTES_PATH = '/api/v1/markets/v3/cryptocurrency/quotes/latest';
export const HISTORY_PATH = '/api/v1/markets/v2/cryptocurrency/ohlcv/historical';
export const RATES_PATH = '/api/v1/rates';
export const TOKENS_PATH = '/api/v1/config/tokens';
/** The SDK's catalog reads Base's tokens, whatever the chain of the account. */
export const CATALOG_CHAIN = '8453';
/** Symbols per request: the markets route refuses more than 100, and a short URL keeps the rates read safe. */
export const CHUNK = 50;
export const CHART_DAYS = 30;

/** One catalog row's market numbers. */
export interface MarketPrice {
  /** USD for one token, from `/api/v1/rates`; null when Wirex has no rate. */
  price: number | null;
  /** The 24-hour change in percent, from CoinMarketCap; null with no listing. */
  change24h: number | null;
  /** CoinMarketCap's id for the chart; null with no listing. */
  id: number | null;
  /** What the chart's closes are multiplied by: a stock's shares per token, as CoinMarketCap prices a share. */
  scale: number;
}

/** What `/api/v1/config/tokens` says of a token. */
export interface TokenInfo {
  type: string;
  defaultSymbol: string;
}

export interface Rate {
  ask: number | null;
  multiplier: number | null;
}

export interface Quote {
  id: number;
  price: number | null;
  change24h: number | null;
}

export interface PricePoint {
  /** Unix milliseconds. */
  time: number;
  close: number;
}

/** Keys are upper case: CoinMarketCap and the rates read compare symbols without case. */
export const marketSymbol = (symbol: string): string => symbol.trim().toUpperCase();

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const numberOrNull = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const chunks = <T>(list: T[], size: number): T[][] => Array.from({length: Math.ceil(list.length / size)}, (_, i) => list.slice(i * size, i * size + size));
/** The rates route checks each ticker against `^[A-Za-z0-9]{2,10}/[A-Za-z0-9]{2,10}$`; one bad ticker fails the read. */
const rateable = (symbol: string): boolean => /^[A-Za-z0-9]{2,10}$/.test(symbol);
/** CoinMarketCap fails a whole request on a symbol with other characters. */
const listable = (symbol: string): boolean => /^[A-Za-z0-9]{1,20}$/.test(symbol);

/** `data` from CoinMarketCap's envelope. A `status.error_code` other than 0 is an error; it comes as a number or text. */
export const openEnvelope = (body: unknown): unknown => {
  if (!isRecord(body)) throw new Error('market data: the answer is not an object');
  const status = isRecord(body.status) ? body.status : {};
  const code = Number(status.error_code ?? 0);
  if (code !== 0) {
    const message = typeof status.error_message === 'string' ? status.error_message : 'no message';
    throw new Error(`market data: ${code} ${message}`);
  }
  return body.data;
};

/** The USD values of an entry. v3 lists the conversions; v1 and v2 key them by currency. */
const usdValues = (quote: unknown): Record<string, unknown> | null => {
  if (Array.isArray(quote)) return quote.find((c) => isRecord(c) && c.symbol === 'USD') ?? null;
  return isRecord(quote) && isRecord(quote.USD) ? quote.USD : null;
};

/** Entries of `data`: v3 sends a list; v1 and v2 key it by symbol, each key with one listing or a list of them. */
const entriesOf = (data: unknown): Record<string, unknown>[] => {
  if (Array.isArray(data)) return data.filter(isRecord);
  if (!isRecord(data)) return [];
  return Object.values(data).flatMap((value) => (Array.isArray(value) ? value : [value])).filter(isRecord);
};

/**
 * CoinMarketCap's quote of each symbol, by upper-case symbol. When a symbol names several listings, the one with
 * the best rank wins; a listing with no rank comes last.
 */
export const readQuotes = (body: unknown): Map<string, Quote> => {
  const best = new Map<string, {rank: number; quote: Quote}>();
  for (const entry of entriesOf(openEnvelope(body))) {
    const id = numberOrNull(entry.id);
    if (id === null || typeof entry.symbol !== 'string') continue;
    const symbol = marketSymbol(entry.symbol);
    const rank = numberOrNull(entry.cmc_rank) ?? Number.MAX_SAFE_INTEGER;
    const usd = usdValues(entry.quote);
    const quote = {id, price: numberOrNull(usd?.price), change24h: numberOrNull(usd?.percent_change_24h)};
    const held = best.get(symbol);
    if (!held || rank < held.rank) best.set(symbol, {rank, quote});
  }
  return new Map([...best].map(([symbol, {quote}]) => [symbol, quote]));
};

/** `/api/v1/rates`: each ticker's USD ask and, for a stock, its multiplier, by upper-case symbol. */
export const readRates = (body: unknown): Map<string, Rate> => {
  const rows = isRecord(body) && Array.isArray(body.data) ? body.data : Array.isArray(body) ? body : [];
  const rates = new Map<string, Rate>();
  for (const row of rows) {
    if (!isRecord(row) || typeof row.ticker !== 'string') continue;
    const [base, quote] = row.ticker.split('/');
    if (!base || quote !== 'USD') continue;
    let ask = numberOrNull(row.ask);
    const decimals = numberOrNull(row.decimals);
    if (ask === null && typeof row.ask_precise === 'string' && /^\d+$/.test(row.ask_precise) && decimals !== null) {
      ask = Number(row.ask_precise) / 10 ** decimals;
    }
    rates.set(marketSymbol(base), {ask, multiplier: numberOrNull(row.multiplier)});
  }
  return rates;
};

/** `/api/v1/config/tokens`: each token's type and the asset it follows, by upper-case symbol. */
export const readTokens = (body: unknown): Map<string, TokenInfo> => {
  const rows = isRecord(body) && Array.isArray(body.data) ? body.data : Array.isArray(body) ? body : [];
  const tokens = new Map<string, TokenInfo>();
  for (const row of rows) {
    if (!isRecord(row) || typeof row.symbol !== 'string') continue;
    const defaultSymbol = typeof row.default_symbol === 'string' && row.default_symbol ? row.default_symbol : row.symbol;
    tokens.set(marketSymbol(row.symbol), {type: typeof row.token_type === 'string' ? row.token_type : '', defaultSymbol});
  }
  return tokens;
};

/**
 * The symbol to ask CoinMarketCap for, or null for none. A stock is listed under its own symbol (AMZNc). A
 * derivative follows its `default_symbol` (ABTC is BTC). A stable derivative follows a fiat currency (ANZD is
 * NZD), which CoinMarketCap would match to an unrelated coin, so it gets none. With no token config, only a
 * stock is asked for: a coin's own symbol (ABTC) names another coin there.
 */
export const cmcSymbolFor = (symbol: string, info: TokenInfo | undefined, market: string): string | null => {
  if (!info) return market === 'stock' ? marketSymbol(symbol) : null;
  if (info.type === 'DerivativeStable') return null;
  if (info.type === 'Stock') return marketSymbol(symbol);
  return marketSymbol(info.defaultSymbol);
};

/** The daily closes, oldest first. `data` is the series itself, or the series keyed by the id. */
export const readHistory = (body: unknown, id: number): PricePoint[] => {
  const data = openEnvelope(body);
  let series: unknown = data;
  if (isRecord(data) && String(id) in data) {
    const keyed = data[String(id)];
    series = Array.isArray(keyed) ? keyed[0] : keyed;
  }
  const quotes = isRecord(series) && Array.isArray(series.quotes) ? series.quotes : [];
  const points: PricePoint[] = [];
  for (const row of quotes) {
    if (!isRecord(row)) continue;
    const time = Date.parse(typeof row.time_close === 'string' ? row.time_close : String(row.time_open ?? ''));
    const close = numberOrNull(usdValues(row.quote)?.close);
    if (Number.isFinite(time) && close !== null) points.push({time, close});
  }
  return points.sort((a, b) => a.time - b.time);
};

export interface ChartSummary {
  low: number;
  high: number;
  first: number;
  last: number;
  /** The change from the first close to the last, in percent; null when the first close is 0. */
  changePct: number | null;
}

export const chartSummary = (points: PricePoint[]): ChartSummary | null => {
  if (points.length < 2) return null;
  const closes = points.map((p) => p.close);
  const first = closes[0];
  const last = closes[closes.length - 1];
  return {
    low: Math.min(...closes),
    high: Math.max(...closes),
    first,
    last,
    changePct: first === 0 ? null : ((last - first) / first) * 100,
  };
};

/** Display only: a price in USD with 4 decimals, and 9 below 0.001. */
export const showPrice = (price: number | null): string => {
  if (price === null) return '—';
  const digits = Math.abs(price) < 0.001 ? 9 : 4;
  return `${price.toLocaleString('en-US', {minimumFractionDigits: digits, maximumFractionDigits: digits})} USD`;
};

/** Display only: "+1.23%" or "-0.40%". */
export const showChange = (pct: number | null): string => (pct === null ? '—' : `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`);

type FetchLike = (url: string, init: {headers: Record<string, string>; signal?: AbortSignal}) => Promise<{ok: boolean; status: number; json: () => Promise<unknown>}>;

/** How long one market read may take before it counts as failed. */
export const MARKET_TIMEOUT_MS = 20_000;

export interface MarketRequest {
  /** The BaaS API host, https, with no path. */
  baseUrl: string;
  bearer: string;
  chainId: string;
}

/** A GET with the bearer. `query` is a list, so a key can repeat: the rates read takes one `tickers` per ticker. */
async function getJson(
  request: MarketRequest,
  path: string,
  query: [string, string][],
  fetchImpl: FetchLike,
  chainId: string = request.chainId,
): Promise<unknown> {
  const base = request.baseUrl.trim().replace(/\/+$/, '');
  // SECURITY: https only, because the bearer goes to whatever host is typed on the Config screen.
  if (!/^https:\/\//.test(base)) throw new Error('Set an https BaaS API URL on the Config screen');
  const search = query.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  const headers: Record<string, string> = {Authorization: `Bearer ${request.bearer}`};
  if (chainId) headers['X-Chain-Id'] = chainId;
  // A read that never ends would hold Load catalog and the chart: it fails after MARKET_TIMEOUT_MS instead.
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), MARKET_TIMEOUT_MS);
  let res: Awaited<ReturnType<FetchLike>>;
  let body: unknown;
  try {
    res = await fetchImpl(`${base}${path}${search ? `?${search}` : ''}`, {headers, signal: abort.signal});
    body = await res.json().catch(() => null);
  } catch (e) {
    if (abort.signal.aborted) throw new Error(`GET ${path.replace('/api/v1', '')}: no answer in ${MARKET_TIMEOUT_MS / 1000} s`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
  if (abort.signal.aborted) throw new Error(`GET ${path.replace('/api/v1', '')}: no answer in ${MARKET_TIMEOUT_MS / 1000} s`);
  if (!res.ok) {
    const reason = isRecord(body) && typeof body.error_reason === 'string' ? ` (${body.error_reason})` : '';
    throw new Error(`GET ${path.replace('/api/v1', '')} → HTTP ${res.status}${reason}`);
  }
  return body;
}

export interface CatalogPrices {
  prices: Map<string, MarketPrice>;
  /** One line per read that failed. The other reads still count. */
  problems: string[];
}

const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * The market numbers of the catalog's symbols, by upper-case symbol. Three reads, each on its own: a failed one
 * leaves its numbers out and adds a line to `problems`. Every symbol gets a row, with nulls for what is unknown.
 */
export async function loadPrices(
  request: MarketRequest,
  items: {symbol: string; market: string}[],
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<CatalogPrices> {
  const problems: string[] = [];
  const symbols = [...new Set(items.map((item) => item.symbol.trim()).filter(Boolean))];
  if (symbols.length === 0) return {prices: new Map(), problems};

  let tokens = new Map<string, TokenInfo>();
  try {
    tokens = readTokens(await getJson(request, TOKENS_PATH, [], fetchImpl, CATALOG_CHAIN));
  } catch (e) {
    problems.push(`tokens: ${describe(e)}`);
  }

  const rates = new Map<string, Rate>();
  for (const part of chunks(symbols.filter(rateable), CHUNK)) {
    try {
      const read = readRates(await getJson(request, RATES_PATH, part.map((s) => ['tickers', `${s}/USD`]), fetchImpl));
      read.forEach((rate, symbol) => rates.set(symbol, rate));
    } catch (e) {
      problems.push(`rates: ${describe(e)}`);
    }
  }

  const marketOf = new Map(items.map((item) => [marketSymbol(item.symbol), item.market]));
  const cmcSymbols = new Map<string, string>();
  for (const symbol of symbols) {
    const cmc = cmcSymbolFor(symbol, tokens.get(marketSymbol(symbol)), marketOf.get(marketSymbol(symbol)) ?? 'coin');
    if (cmc && listable(cmc)) cmcSymbols.set(marketSymbol(symbol), cmc);
  }
  const quotes = new Map<string, Quote>();
  for (const part of chunks([...new Set(cmcSymbols.values())], CHUNK)) {
    try {
      const read = readQuotes(await getJson(request, QUOTES_PATH, [['symbol', part.join(',')], ['convert', 'USD'], ['skip_invalid', 'true']], fetchImpl));
      read.forEach((quote, symbol) => quotes.set(symbol, quote));
    } catch (e) {
      problems.push(`market data: ${describe(e)}`);
    }
  }

  const prices = new Map<string, MarketPrice>();
  for (const symbol of symbols) {
    const key = marketSymbol(symbol);
    const rate = rates.get(key);
    const cmc = cmcSymbols.get(key);
    const quote = cmc ? quotes.get(cmc) : undefined;
    prices.set(key, {
      price: rate?.ask ?? null,
      change24h: quote?.change24h ?? null,
      id: quote?.id ?? null,
      scale: marketOf.get(key) === 'stock' && rate?.multiplier ? rate.multiplier : 1,
    });
  }
  return {prices, problems: [...new Set(problems)]};
}

/** The last 30 daily closes of one listing, times `scale`. */
export async function loadHistory(
  request: MarketRequest,
  id: number,
  scale = 1,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<PricePoint[]> {
  const body = await getJson(
    request,
    HISTORY_PATH,
    [['id', String(id)], ['convert', 'USD'], ['time_period', 'daily'], ['interval', 'daily'], ['count', String(CHART_DAYS)]],
    fetchImpl,
  );
  return readHistory(body, id).map((point) => ({...point, close: point.close * scale}));
}
