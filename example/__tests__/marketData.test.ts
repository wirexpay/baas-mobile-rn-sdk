import {chartSummary, cmcSymbolFor, loadHistory, loadPrices, readHistory, readQuotes, readRates, readTokens, showChange, showPrice} from '../marketData';

// The shapes the BaaS API answered in the test environment: CoinMarketCap's own through the markets route, with `error_code` as
// text, and Wirex's rates and token config.
const ok = (data: unknown) => ({status: {error_code: '0', error_message: ''}, data});
const listing = (id: number, symbol: string, rank: number | null, price: number | null, change: number) => ({
  id,
  symbol,
  cmc_rank: rank,
  quote: [{symbol: 'USD', price, percent_change_24h: change}],
});
const day = (date: string, close: number) => ({time_close: `${date}T23:59:59.999Z`, quote: {USD: {close}}});
const token = (symbol: string, type: string, def: string) => ({symbol, token_type: type, default_symbol: def});
const rate = (ticker: string, ask: number, multiplier?: number) => ({ticker, ask, ask_precise: '0', decimals: 18, ...(multiplier ? {multiplier} : {})});

type Call = {url: string; headers: Record<string, string>};
const server = (answers: (url: string) => {status: number; body: unknown}) => {
  const calls: Call[] = [];
  const fetchImpl = async (url: string, init: {headers: Record<string, string>}) => {
    calls.push({url, headers: init.headers});
    const {status, body} = answers(url);
    return {ok: status < 300, status, json: async () => body};
  };
  return {calls, fetchImpl};
};
const request = {baseUrl: 'https://api.example.test/', bearer: 'b', chainId: '5042'};

describe('the readers', () => {
  it('keeps the listing with the best rank for each symbol', () => {
    const quotes = readQuotes(ok([listing(7894, 'AAPLX', null, null, 0), listing(36994, 'AAPLX', 713, 346.74, 0.17), listing(1, 'BTC', 1, 48404.93, 10.02)]));
    expect(quotes.get('AAPLX')).toEqual({id: 36994, price: 346.74, change24h: 0.17});
    expect(quotes.get('BTC')).toEqual({id: 1, price: 48404.93, change24h: 10.02});
  });

  it('reads the v2 shape, keyed by symbol, and fails on a provider error', () => {
    const quotes = readQuotes(ok({ETH: [{id: 1027, symbol: 'ETH', cmc_rank: 2, quote: {USD: {price: 1513.6, percent_change_24h: -1.5}}}]}));
    expect(quotes.get('ETH')).toEqual({id: 1027, price: 1513.6, change24h: -1.5});
    expect(() => readQuotes({status: {error_code: 400, error_message: 'bad symbol'}})).toThrow('market data: 400 bad symbol');
  });

  it('reads the rates, with a stock multiplier, by upper-case symbol', () => {
    const rates = readRates({data: [rate('AMZNc/USD', 255.33845, 1), rate('ABTC/USD', 47061.27), {ticker: 'ETH/EUR', ask: 1}]});
    expect(rates.get('AMZNC')).toEqual({ask: 255.33845, multiplier: 1});
    expect(rates.get('ABTC')).toEqual({ask: 47061.27, multiplier: null});
    expect(rates.has('ETH')).toBe(false);
  });

  it('reads the token config, and picks the symbol to ask CoinMarketCap for', () => {
    const tokens = readTokens({data: [token('ABTC', 'DerivativeVolatile', 'BTC'), token('ANZD', 'DerivativeStable', 'NZD'), token('AMZNc', 'Stock', 'AMZNC')]});
    expect(cmcSymbolFor('ABTC', tokens.get('ABTC'), 'coin')).toBe('BTC');
    expect(cmcSymbolFor('ANZD', tokens.get('ANZD'), 'coin')).toBeNull();
    expect(cmcSymbolFor('AMZNc', tokens.get('AMZNC'), 'stock')).toBe('AMZNC');
    // With no token config, a stock keeps its own symbol and a coin gets none: ABTC names another coin.
    expect(cmcSymbolFor('AMZNc', undefined, 'stock')).toBe('AMZNC');
    expect(cmcSymbolFor('ABTC', undefined, 'coin')).toBeNull();
  });

  it('reads the daily closes, oldest first, flat or keyed by the id', () => {
    expect(readHistory(ok({id: 1, quotes: [day('2026-12-05', 2), day('2026-12-04', 1)]}), 1).map((p) => p.close)).toEqual([1, 2]);
    expect(readHistory(ok({'1': [{id: 1, quotes: [day('2026-12-04', 1)]}]}), 1)).toHaveLength(1);
  });
});

describe('loadPrices', () => {
  const items = [
    {symbol: 'AMZNc', market: 'stock'},
    {symbol: 'ABTC', market: 'coin'},
    {symbol: 'ANZD', market: 'coin'},
  ];

  it('takes the price from the rates, the change and the id from CoinMarketCap, and a stock scale', async () => {
    const {calls, fetchImpl} = server((url) => {
      if (url.includes('/config/tokens')) return {status: 200, body: {data: [token('AMZNc', 'Stock', 'AMZNC'), token('ABTC', 'DerivativeVolatile', 'BTC'), token('ANZD', 'DerivativeStable', 'NZD')]}};
      if (url.includes('/rates')) return {status: 200, body: {data: [rate('AMZNc/USD', 255.34, 2), rate('ABTC/USD', 47061.27), rate('ANZD/USD', 0.54)]}};
      return {status: 200, body: ok([listing(42425, 'AMZNc', 900, 253.58, -0.65), listing(1, 'BTC', 1, 47000, 3.1)])};
    });
    const {prices, problems} = await loadPrices(request, items, fetchImpl);
    expect(problems).toEqual([]);
    expect(prices.get('AMZNC')).toEqual({price: 255.34, change24h: -0.65, id: 42425, scale: 2});
    expect(prices.get('ABTC')).toEqual({price: 47061.27, change24h: 3.1, id: 1, scale: 1});
    expect(prices.get('ANZD')).toEqual({price: 0.54, change24h: null, id: null, scale: 1});
    // The token config is read on Base, the chain of the SDK's catalog; the rest on the account's chain.
    expect(calls[0]).toEqual({url: 'https://api.example.test/api/v1/config/tokens', headers: {Authorization: 'Bearer b', 'X-Chain-Id': '8453'}});
    expect(calls[1].url).toBe('https://api.example.test/api/v1/rates?tickers=AMZNc%2FUSD&tickers=ABTC%2FUSD&tickers=ANZD%2FUSD');
    expect(calls[1].headers['X-Chain-Id']).toBe('5042');
    expect(calls[2].url).toBe('https://api.example.test/api/v1/markets/v3/cryptocurrency/quotes/latest?symbol=AMZNC%2CBTC&convert=USD&skip_invalid=true');
  });

  it('asks CoinMarketCap for at most 50 symbols at a time: the route refuses more than 100', async () => {
    const many = Array.from({length: 110}, (_, i) => ({symbol: `S${i}`, market: 'stock'}));
    const {calls, fetchImpl} = server((url) => (url.includes('/markets/') ? {status: 200, body: ok([])} : {status: 200, body: {data: []}}));
    await loadPrices(request, many, fetchImpl);
    const market = calls.filter((c) => c.url.includes('/markets/'));
    expect(market).toHaveLength(3);
    expect(market.map((c) => decodeURIComponent(c.url).split('symbol=')[1].split('&')[0].split(',').length)).toEqual([50, 50, 10]);
    expect(calls.filter((c) => c.url.includes('/rates?'))).toHaveLength(3);
  });

  it('keeps going when a read fails, and says which one', async () => {
    const {fetchImpl} = server((url) =>
      url.includes('/rates') ? {status: 400, body: {error_reason: 'ErrorInvalidField'}} : url.includes('/config/tokens') ? {status: 200, body: {data: []}} : {status: 200, body: ok([listing(1, 'AMZNc', 5, 1, 1)])},
    );
    const {prices, problems} = await loadPrices(request, [{symbol: 'AMZNc', market: 'stock'}], fetchImpl);
    expect(problems).toEqual(['rates: GET /rates → HTTP 400 (ErrorInvalidField)']);
    expect(prices.get('AMZNC')).toEqual({price: null, change24h: 1, id: 1, scale: 1});
  });

  it('leaves out of the reads a symbol the routes would refuse', async () => {
    const {calls, fetchImpl} = server(() => ({status: 200, body: {data: []}}));
    await loadPrices(request, [{symbol: 'USD₮0', market: 'stock'}], fetchImpl);
    expect(calls.map((c) => c.url)).toEqual(['https://api.example.test/api/v1/config/tokens']);
  });

  it('refuses http', async () => {
    const {fetchImpl} = server(() => ({status: 200, body: {data: []}}));
    const {problems} = await loadPrices({...request, baseUrl: 'http://api.example.test'}, items, fetchImpl);
    expect(problems.every((line) => line.includes('https'))).toBe(true);
  });
});

describe('the chart', () => {
  it('asks for 30 daily closes of the listing, times the scale', async () => {
    const {calls, fetchImpl} = server(() => ({status: 200, body: ok({id: 42425, quotes: [day('2026-12-04', 10), day('2026-12-05', 11)]})}));
    const points = await loadHistory(request, 42425, 2, fetchImpl);
    expect(points.map((p) => p.close)).toEqual([20, 22]);
    expect(calls[0].url).toBe('https://api.example.test/api/v1/markets/v2/cryptocurrency/ohlcv/historical?id=42425&convert=USD&time_period=daily&interval=daily&count=30');
  });

  it('gives the low, the high and the change from the first close to the last', () => {
    expect(chartSummary([10, 8, 12, 11].map((close, i) => ({time: i, close})))).toEqual({low: 8, high: 12, first: 10, last: 11, changePct: 10});
    expect(chartSummary([{time: 0, close: 1}])).toBeNull();
  });

  it('shows prices and changes', () => {
    expect(showPrice(48404.933)).toBe('48,404.9330 USD');
    expect(showPrice(133.0865)).toBe('133.0865 USD');
    expect(showPrice(0.000676473)).toBe('0.000676473 USD');
    expect(showPrice(null)).toBe('—');
    expect(showChange(1.234)).toBe('+1.23%');
    expect(showChange(-0.4)).toBe('-0.40%');
  });
});
