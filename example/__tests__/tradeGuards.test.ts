import {checkBuyAmount, checkResume, checkTerms, usdTextToUnits, worthCents, shortId, typedAmount} from '../tradeGuards';

const buy = (amountIn: string, transferFee: string | null = null, tokenInDecimals = 6) => ({
  side: 'buy' as const,
  amountIn,
  tokenInDecimals,
  estimatedAmountOut: '1',
  tokenOutDecimals: 18,
  transferFee,
});

const sell = (estimatedAmountOut: string, tokenOutDecimals = 6) => ({
  side: 'sell' as const,
  amountIn: '5000000000000000000',
  tokenInDecimals: 18,
  estimatedAmountOut,
  tokenOutDecimals,
});

describe('tradeGuards', () => {
  it('reads USD text at 6 decimals', () => {
    expect(usdTextToUnits('10')).toBe(10_000_000n);
    expect(usdTextToUnits('9.99')).toBe(9_990_000n);
    expect(usdTextToUnits('1.2345678')).toBeNull();
    expect(usdTextToUnits('abc')).toBeNull();
  });

  it('refuses a typed production buy over 10 USD, and one it cannot read', () => {
    expect(checkBuyAmount('production', 'buy', '10')).toBeNull();
    expect(checkBuyAmount('production', 'buy', '10.000001')).toContain('worth 10.01 USD');
    expect(checkBuyAmount('production', 'buy', '1,5')).toContain('cannot be read');
    expect(checkBuyAmount('production', 'buy', '')).toBeNull();
    expect(checkBuyAmount('test', 'buy', '500')).toBeNull();
    expect(checkBuyAmount('production', 'sell', '500')).toBeNull();
  });

  it('rounds a worth up to the cent', () => {
    expect(worthCents(buy('10000001'))).toBe(1001n);
    expect(worthCents(buy('10000000'))).toBe(1000n);
    expect(worthCents(sell('9999999999999999999', 18))).toBe(1000n);
  });

  it('counts the transfer fee into a buy, and reads an order with no fee', () => {
    expect(checkTerms('production', buy('9990000'))).toBeNull();
    expect(checkTerms('production', buy('9990000', '20000'))).toContain('worth 10.01 USD');
    const order = {side: 'buy' as const, amountIn: '10000000', tokenInDecimals: 6, estimatedAmountOut: '1', tokenOutDecimals: 18};
    expect(checkTerms('production', order)).toBeNull();
  });

  it('values a sale by the USDC it pays', () => {
    expect(checkTerms('production', sell('10000000'))).toBeNull();
    expect(checkTerms('production', sell('10000001'))).toContain('at most 10.00 USD');
  });

  it('refuses an unreadable worth on production only', () => {
    expect(checkTerms('production', buy('12.5'))).toContain('cannot be read');
    expect(checkTerms('production', {...sell('1'), tokenOutDecimals: -1})).toContain('cannot be read');
    expect(checkTerms('test', buy('12.5'))).toBeNull();
    expect(checkTerms('test', sell('999000000'))).toBeNull();
  });
});

describe('typedAmount', () => {
  it('reads a decimal comma as a dot and leaves anything else as typed', () => {
    expect(typedAmount(' 0,02 ')).toBe('0.02');
    expect(typedAmount('1,5')).toBe('1.5');
    expect(typedAmount('0.02')).toBe('0.02');
    expect(typedAmount('1,000.5')).toBe('1,000.5');
    expect(typedAmount('1,0,0')).toBe('1,0,0');
    expect(usdTextToUnits(typedAmount('0,02'))).toBe(20000n);
    expect(usdTextToUnits('0,02')).toBeNull();
    expect(shortId('12345678-90ab-cdef-1234-567890abcdef')).toBe('12345678…');
  });
});

describe('checkResume', () => {
  const ARC = '5042002';
  const order = (amountIn: string, nextStep: string | null) => ({...buy(amountIn), orderId: 'order-1', nextStep});
  const quote = (amountIn: string, transferFee: string | null, orderId = 'order-1') => ({...buy(amountIn, transferFee), orderId});

  it('checks the held quote of the same order, transfer fee included', () => {
    expect(checkResume('production', order('9990000', 'fundRequest'), quote('9990000', '20000'), ARC)).toContain('worth 10.01 USD');
    expect(checkResume('production', order('9000000', 'fundRequest'), quote('9000000', '20000'), ARC)).toBeNull();
  });

  it('refuses an Arc buy with its funding ahead and no quote, as its transfer fee is not known', () => {
    expect(checkResume('production', order('9990000', 'fundRequest'), null, ARC)).toContain('transfer fee is not known');
    expect(checkResume('production', order('9990000', 'fundExecute'), quote('9990000', '0', 'order-2'), ARC)).toContain('transfer fee is not known');
  });

  it('lets a Base buy, or a buy past its funding, resume on its own terms', () => {
    expect(checkResume('production', order('9990000', 'fundRequest'), null, '8453')).toBeNull();
    expect(checkResume('production', order('9990000', 'awaitOrder'), null, ARC)).toBeNull();
    expect(checkResume('production', order('10010000', 'awaitOrder'), null, ARC)).toContain('worth 10.01 USD');
  });

  it('applies no cap off production', () => {
    expect(checkResume('test', order('99990000', 'fundRequest'), null, ARC)).toBeNull();
  });
});
